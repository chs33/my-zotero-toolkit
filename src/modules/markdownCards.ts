import MarkdownIt, { type Env } from "markdown-it";
import { tex } from "@mdit/plugin-tex";
import { ankiBlocks } from "../../vendor/scholar-sketch/src/modules/markdown/anki-cards";
import { parseHtmlImage } from "../../vendor/scholar-sketch/src/modules/markdown/images/html";
import {
  normalizeAssetReference,
  parseWikiImage,
} from "../../vendor/scholar-sketch/src/modules/markdown/images/reference";
import { formatOf } from "../../vendor/zotero-passages/zotero/links";
import type { CardData } from "./types";

export function isMarkdownItem(item: any) {
  return item?.isAttachment?.() && formatOf(item) === "md";
}

// Use the Markdown tokenizer for structural boundaries and rendering. In
// particular, dashes in YAML, fenced code and equations are not answers.
const md = new MarkdownIt({ html: false, breaks: true });
const escape = md.utils.escapeHtml;
md.validateLink = (url) =>
  /^(?:https?:|mailto:|zotero:|zotero-select:|zotero-open-pdf:)/i.test(url) ||
  !!assetPath(url);
md.use(tex, {
  delimiters: "all",
  mathFence: true,
  render(value: string, display: boolean) {
    const content = escape(value.trim()).replace(/\{\{/g, "&#123;&#123;");
    return display ? `\\[${content}\\]` : `\\(${content}\\)`;
  },
});

function assetPath(src: string) {
  try {
    return normalizeAssetReference(decodeURIComponent(src));
  } catch {
    return null;
  }
}

// Scholar Sketch also writes sized <img> elements and Wiki image references.
// Read only its image vocabulary, never arbitrary embedded HTML.
md.inline.ruler.before("image", "attachment_image", (state, silent) => {
  const image = state.src.startsWith("<img", state.pos)
    ? parseHtmlImage(state.src, state.pos)
    : state.src.startsWith("![[", state.pos)
      ? parseWikiImage(state.src, state.pos)
      : null;
  if (!image) return false;
  if (!silent) {
    const token = state.push("image", "img", 0);
    token.content = image.alt;
    token.attrSet("src", image.source);
    if (image.width) token.attrSet("width", String(image.width));
  }
  state.pos = image.to;
  return true;
});

interface Media extends Env {
  // Map local attachment assets to their Anki collection.media names.
  imageName: (path: string) => string;
}

md.renderer.rules.image = (tokens, i, options, env, self) => {
  const token = tokens[i];
  const path = assetPath(String(token.attrGet("src") ?? ""));
  if (!path) return escape(token.content || "[external image]");
  token.attrSet("src", (env as Media).imageName(path));
  token.attrSet("alt", token.content);
  return self.renderToken(tokens, i, options);
};

export function renderCardMarkdown(value: string, media: Media) {
  // Braces in attributes or literal code must never create Anki clozes.
  return md
    .render(value, media)
    .trim()
    .replace(/<code\b[^>]*>[\s\S]*?<\/code>|<[^>]+>/gi, (literal) =>
      literal.replace(/\{\{/g, "&#123;&#123;"),
    );
}

function splitCard(body: string, storedQuestion: string) {
  if (storedQuestion) return { question: storedQuestion, answer: body };
  const tokens = md.parse(body, {});
  // For a marked paragraph plus a list, the first list item starts the
  // answer. An explicit selection can put display math or tables there too.
  const [first, next] = tokens.filter((t) => t.level === 0 && t.map);
  if (first?.type === "bullet_list_open") return { question: "", answer: body };
  const line = next?.map?.[0];
  if (line === undefined) return { question: body, answer: "" };
  const lines = body.split("\n");
  return {
    question: lines.slice(0, line).join("\n").trim(),
    answer: lines.slice(line).join("\n").trim(),
  };
}

// A per-block change stamp fits the existing numeric sync state. It excludes
// offsets, attachment mtimes and sibling text, which change on reorder.
function stamp(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++)
    hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0) + 1;
}

export async function collectMarkdownCards(
  item: Zotero.Item,
): Promise<CardData[]> {
  try {
    const path = await item.getFilePathAsync();
    if (!path)
      throw new Error(
        "Attachment file unavailable. Download it before syncing.",
      );
    const source = (await IOUtils.readUTF8(path)).replace(/\r\n?/g, "\n");
    const metadata = [item, item.parentItem]
      .filter(Boolean)
      .map((entry) => [
        entry!.getDisplayTitle?.(),
        entry!.getTags?.(),
        entry!.getCollections?.(),
      ]);
    const scope =
      item.libraryID === Zotero.Libraries.userLibraryID
        ? ""
        : `g${Zotero.Groups.getGroupIDFromLibraryID(item.libraryID)}-`;
    return ankiBlocks(source).map((block) => {
      const body = source.slice(block.body.from, block.body.to).trim();
      const { question, answer } = splitCard(body, block.question);
      if (!question)
        throw new Error(`Missing question for card "${block.id}".`);
      const blockId = "card-" + block.id;
      return {
        id: `${scope}${item.key}-${blockId}`,
        itemId: String(item.id),
        itemKey: item.key,
        blockId,
        storedQuestion: !!block.question,
        question,
        answer,
        lastModified: stamp(JSON.stringify([block.question, body, metadata])),
      };
    });
  } catch (error) {
    throw new Error(
      `Markdown attachment ${item.attachmentFilename} (${item.key}): ${error}`,
    );
  }
}
