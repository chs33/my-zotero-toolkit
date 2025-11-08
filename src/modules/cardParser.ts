// src/modules/cardParser.ts

const CODE_BLOCK_REGEX = /<pre><code>[\s\S]*?<\/code><\/pre>/gi;
const ANSWER_MARKER_REGEX =
    /^[\u2022\u2023\u25E6\u2043\u2219\u00B7\u2212\u2010-\u2015\-*+]\s*/;
const ZERO_WIDTH_REGEX = /^[\u200B\u200C\u200D\uFEFF]+/;
const LIST_ITEM_TOKEN = "__ZOTERO_LIST_ITEM__";
const INLINE_CODE_TOKEN = (idx: number) => `\uFFF0IC${idx}\uFFF0`;
const FENCED_CODE_TOKEN = (idx: number) => `\uFFF0FC${idx}\uFFF0`;
const ALLOWED_URL_PROTOCOLS = ["http:", "https:", "mailto:", "zotero:", "zotero-select:", "zotero-open-pdf:"];

export class CardParser {
    /**
     * Extract question and answer from content (no --- separators)
     */
    extractQuestionAnswer(content: string): {
        question: string;
        answer: string;
    } {
        if (!content) {
            return { question: "", answer: "" };
        }

        const codeBlocks: string[] = [];

        let tokenizedContent = content;
        tokenizedContent = tokenizedContent.replace(
            /```[\s\S]*?```/g,
            (match) => {
                const token = `__CODE_BLOCK_${codeBlocks.length}__`;
                codeBlocks.push(match);
                return token;
            },
        );

        tokenizedContent = tokenizedContent.replace(
            CODE_BLOCK_REGEX,
            (match) => {
                const token = `__CODE_BLOCK_${codeBlocks.length}__`;
                codeBlocks.push(match);
                return token;
            },
        );

        const lines = tokenizedContent.split("\n");
        const questionLines: string[] = [];
        const answerLines: string[] = [];
        let inAnswer = false;

        for (const line of lines) {
            let trimmed = line.trim();
            if (!trimmed) {
                if (!inAnswer && questionLines.length && questionLines[questionLines.length - 1] !== "") {
                    questionLines.push("");
                }
                continue;
            }

            trimmed = trimmed.replace(ZERO_WIDTH_REGEX, "");

            const isListToken = trimmed.startsWith(LIST_ITEM_TOKEN);
            const isAnswerLine =
                isListToken ||
                ANSWER_MARKER_REGEX.test(trimmed);

            if (isAnswerLine) {
                inAnswer = true;
                let content = trimmed;

                if (isListToken) {
                    content = trimmed.substring(LIST_ITEM_TOKEN.length).trim();
                } else {
                    content = trimmed.replace(ANSWER_MARKER_REGEX, "").trim();
                }

                answerLines.push(content);
                continue;
            }

            if (inAnswer) {
                if (answerLines.length > 0) {
                    answerLines[answerLines.length - 1] += " " + trimmed;
                }
                continue;
            }

            questionLines.push(trimmed);
        }

        const restoreCodeBlocks = (text: string) => {
            let restored = text;
            codeBlocks.forEach((block, index) => {
                const token = `__CODE_BLOCK_${index}__`;
                restored = restored.split(token).join(block);
            });
            return restored;
        };

        return {
            question: restoreCodeBlocks(questionLines.join("\n")).trim(),
            answer: restoreCodeBlocks(answerLines.join("\n")).trim(),
        };
    }
    /**
     * Strip HTML tags from content while preserving basic formatting tags
     */
    stripHTML(html: string): string {
        if (!html) {
            return "";
        }

        let text = html;

        // Remove scripts/styles entirely
        text = text.replace(/<script[\s\S]*?<\/script>/gi, "");
        text = text.replace(/<style[\s\S]*?<\/style>/gi, "");

        // Normalize strong/em to b/i
        text = text.replace(/<strong[^>]*>/gi, "<b>");
        text = text.replace(/<\/strong>/gi, "</b>");
        text = text.replace(/<em[^>]*>/gi, "<i>");
        text = text.replace(/<\/em>/gi, "</i>");

        // Normalize code/pre tags (strip attributes)
        text = text.replace(/<pre[^>]*>/gi, "<pre>");
        text = text.replace(/<code[^>]*>/gi, "<code>");
        // Ensure <code> wraps content inside <pre> if missing
        text = text.replace(
            /<pre>(?!\s*<code>)([\s\S]*?)<\/pre>/gi,
            (_, inner) => `<pre><code>${inner}</code></pre>`,
        );
        text = text.replace(/<\/pre>\s*<\/code>/gi, "</code></pre>");

        // Convert list and paragraph structures to plain text markers
        text = text.replace(/<li[^>]*>/gi, `\n${LIST_ITEM_TOKEN} `);
        text = text.replace(/<\/li>/gi, "");
        text = text.replace(/<br\s*\/?>/gi, "\n");
        text = text.replace(/<\/p>/gi, "\n\n");
        text = text.replace(/<p[^>]*>/gi, "");
        text = text.replace(/<\/?(?:div|section|article|blockquote|h[1-6]|ul|ol|table|tr|td|th)>/gi, "\n");
        text = text.replace(/<hr[^>]*>/gi, "\n\n");

        // Remove attributes from allowed tags
        text = text.replace(
            /<(b|i|code|pre|a)(\s[^>]*)?>/gi,
            (match, tag: string, attrs: string = "") => {
                const normalized = tag.toLowerCase();
                if (normalized === "a") {
                    const hrefMatch = attrs.match(/href\s*=\s*("([^"]+)"|'([^']+)'|([^\s>]+))/i);
                    if (!hrefMatch) {
                        return "<a>";
                    }
                    const href =
                        hrefMatch[2] ?? hrefMatch[3] ?? hrefMatch[4] ?? "";
                    if (!CardParser.isAllowedHref(href)) {
                        return "";
                    }
                    const safeHref = CardParser.escapeHtmlAttribute(href.trim());
                    return `<a href="${safeHref}">`;
                }
                return `<${normalized}>`;
            },
        );

        // Remove any remaining tags except the allowed set
        text = text.replace(/<(?!\/?(?:b|i|code|pre|a)\b)[^>]+>/gi, "");

        // Decode basic entities
        text = text
            .replace(/&nbsp;/gi, " ")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&amp;/gi, "&")
            .replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'");

        return text
            .replace(/\r\n/g, "\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
    }

    /**
     * Convert lightweight markdown (bold/italic/code) into HTML tags
     */
    applyMarkdownFormatting(content: string): string {
        if (!content) {
            return "";
        }

        let text = content;
        const blockPlaceholders: string[] = [];
        const inlinePlaceholders: string[] = [];

        // Fenced code blocks ```lang ... ```
        text = text.replace(
            /```[ \t]*([\w+-]+)?[ \t]*\n?([\s\S]*?)```/g,
            (_, _lang, code) => {
                const token = FENCED_CODE_TOKEN(blockPlaceholders.length);
                blockPlaceholders.push(
                    `<pre><code>${CardParser.escapeHtml(code.trimEnd())}</code></pre>`,
                );
                return token;
            },
        );

        // Inline code `code`
        text = text.replace(/`([^`]+)`/g, (_, code) => {
            const token = INLINE_CODE_TOKEN(inlinePlaceholders.length);
            inlinePlaceholders.push(`<code>${CardParser.escapeHtml(code)}</code>`);
            return token;
        });

        // Bold **text** or __text__
        text = text.replace(/\*\*(.+?)\*\*/g, (_, inner) => `<b>${inner}</b>`);
        text = text.replace(/__(.+?)__/g, (_, inner) => `<b>${inner}</b>`);

        // Italic *text* or _text_
        text = text.replace(/\*(?!\*)([^*\n]+)\*/g, (_, inner) => `<i>${inner}</i>`);
        text = text.replace(/_(?!_)([^_\n]+)_/g, (_, inner) => `<i>${inner}</i>`);

        // Restore placeholders
        inlinePlaceholders.forEach((value, idx) => {
            const token = INLINE_CODE_TOKEN(idx);
            text = text.split(token).join(value);
        });

        blockPlaceholders.forEach((value, idx) => {
            const token = FENCED_CODE_TOKEN(idx);
            text = text.split(token).join(value);
        });

        return text.replace(/\r\n/g, "\n");
    }

    private static escapeHtml(text: string): string {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    private static escapeHtmlAttribute(text: string): string {
        return text
            .replace(/&/g, "&amp;")
            .replace(/"/g, "&quot;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }

    private static isAllowedHref(href: string): boolean {
        if (!href) {
            return false;
        }

        try {
            const lower = href.trim().toLowerCase();
            return ALLOWED_URL_PROTOCOLS.some((protocol) =>
                lower.startsWith(protocol),
            );
        } catch {
            return false;
        }
    }
}
