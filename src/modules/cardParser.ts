// src/modules/cardParser.ts

const CODE_BLOCK_REGEX = /<pre><code>[\s\S]*?<\/code><\/pre>/gi;
const ANSWER_MARKER_REGEX = /^-\s+/;
const PARSE_STOP_MARKER_REGEX = /^={3,}$/;
const ZERO_WIDTH_REGEX = /^[\u200B\u200C\u200D\uFEFF]+/;
const LIST_ITEM_TOKEN = "__ZOTERO_LIST_ITEM__";
const FENCED_CODE_TOKEN = (idx: number) => `\uFFF0FC${idx}\uFFF0`;
const ALLOWED_URL_PROTOCOLS = ["http:", "https:", "mailto:", "zotero:", "zotero-select:", "zotero-open-pdf:"];
type ListContext = { type: "ul" | "ol"; counter: number };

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

        const { tokenizedContent, restoreCodeBlocks } = this.tokenizeCodeBlocks(
            this.truncateAtStopMarker(content),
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
        text = text.replace(/<li([^>]*)>\s*<p[^>]*>/gi, "<li$1>");
        text = text.replace(/<\/p>\s*<\/li>/gi, "</li>");
        text = CardParser.annotateListStructure(text);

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

        // Convert line and paragraph structures to plain text markers
        text = text.replace(/<br\s*\/?>/gi, "\n");
        text = text.replace(/<\/p>/gi, "\n\n");
        text = text.replace(/<p[^>]*>/gi, "");
        text = text.replace(
            /<\/?(?:div|section|article|blockquote|h[1-6]|ul|ol|table|tr|td|th)\b[^>]*>/gi,
            "\n",
        );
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
            .replace(/\n{2,}(?=\d+\.\s)/g, "\n")
            .replace(/(\d+\.\s*)\n(?=\S)/g, "$1")
            .trim();
    }

    normalizeDisplayMathBlocks(content: string): string {
        if (!content) {
            return "";
        }

        return content.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) => {
            const normalizedInner = inner
                .replace(/\r\n/g, "\n")
                .trim()
                .replace(/\n[ \t]*\n+/g, "\n");

            return `$$\n${normalizedInner}\n$$`;
        });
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
        const mathPlaceholders: string[] = [];
        const MATH_TOKEN = (idx: number) => `\uFFF0MATH${idx}\uFFF0`;
        const mathRegex = /\$\$[\s\S]+?\$\$|\$[^$\n]+\$/g;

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
            return `<code>${CardParser.escapeHtml(code)}</code>`;
        });

        // Protect math spans before running emphasis replacements so underscores inside
        // LaTeX (e.g. $a_1, a_2$) aren't treated as italic markers.
        text = text.replace(mathRegex, (match) => {
            const token = MATH_TOKEN(mathPlaceholders.length);
            mathPlaceholders.push(match);
            return token;
        });

        // Bold **text** or __text__
        text = text.replace(/\*\*(.+?)\*\*/g, (_, inner) => `<b>${inner}</b>`);
        text = text.replace(/__(.+?)__/g, (_, inner) => `<b>${inner}</b>`);

        // Italic *text* or _text_
        text = text.replace(/\*(?!\*)([^*\n]+)\*/g, (_, inner) => `<i>${inner}</i>`);
        text = text.replace(/_(?!_)([^_\n]+)_/g, (_, inner) => `<i>${inner}</i>`);

        // Restore math spans
        mathPlaceholders.forEach((value, idx) => {
            const token = MATH_TOKEN(idx);
            text = text.split(token).join(value);
        });

        // Restore placeholders
        blockPlaceholders.forEach((value, idx) => {
            const token = FENCED_CODE_TOKEN(idx);
            text = text.split(token).join(value);
        });

        return text.replace(/\r\n/g, "\n");
    }

    private truncateAtStopMarker(content: string): string {
        const { tokenizedContent, restoreCodeBlocks } = this.tokenizeCodeBlocks(
            content,
        );
        const lines = tokenizedContent.split("\n");
        const stopIndex = lines.findIndex((line) =>
            PARSE_STOP_MARKER_REGEX.test(
                line.trim().replace(ZERO_WIDTH_REGEX, ""),
            ),
        );

        if (stopIndex === -1) {
            return content;
        }

        return restoreCodeBlocks(lines.slice(0, stopIndex).join("\n")).trimEnd();
    }

    private tokenizeCodeBlocks(content: string): {
        tokenizedContent: string;
        restoreCodeBlocks: (text: string) => string;
    } {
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

        const restoreCodeBlocks = (text: string) => {
            let restored = text;
            codeBlocks.forEach((block, index) => {
                const token = `__CODE_BLOCK_${index}__`;
                restored = restored.split(token).join(block);
            });
            return restored;
        };

        return { tokenizedContent, restoreCodeBlocks };
    }

    private static annotateListStructure(html: string): string {
        const listTagRegex = /<(\/?)(ul|ol|li)\b[^>]*>/gi;
        const stack: ListContext[] = [];
        let result = "";
        let lastIndex = 0;

        html.replace(
            listTagRegex,
            (match, slash: string, rawTag: string, offset: number) => {
                const tag = rawTag.toLowerCase();
                const segment = html.slice(lastIndex, offset);
                if (segment) {
                    const isWhitespaceBetweenListTags = segment.trim() === "" &&
                        (tag === "ul" || tag === "ol" || tag === "li");
                    if (!isWhitespaceBetweenListTags) {
                        result += segment;
                    }
                }
                lastIndex = offset + match.length;

                const isClosing = slash === "/";

                if (tag === "ul" || tag === "ol") {
                    if (isClosing) {
                        while (stack.length && stack[stack.length - 1].type !== tag) {
                            stack.pop();
                        }
                        if (stack.length) {
                            stack.pop();
                        }
                    } else {
                        stack.push({ type: tag as ListContext["type"], counter: 0 });
                    }
                    return "";
                }

                if (tag === "li") {
                    if (isClosing) {
                        return "";
                    }

                    const current = stack[stack.length - 1];
                    if (current?.type === "ol") {
                        current.counter += 1;
                        result = CardParser.ensureListLineBreak(result);
                        result += `${current.counter}. `;
                    } else {
                        result = CardParser.ensureListLineBreak(result);
                        result += `${LIST_ITEM_TOKEN} `;
                    }
                    return "";
                }

                return "";
            },
        );

        result += html.slice(lastIndex);
        return result;
    }

    private static ensureListLineBreak(text: string): string {
        if (!text) {
            return "";
        }
        if (text.endsWith("\n")) {
            return text;
        }
        return `${text}\n`;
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
