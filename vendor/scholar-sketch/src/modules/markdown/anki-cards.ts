import { GFM, parser } from "@lezer/markdown";
import { parseMathRanges } from "../../editor/live-preview/math-syntax";
import { frontmatterBounds } from "./note-lines";
import { decodeImageAttribute } from "./images/html";

const markdown = parser.configure(GFM);
const open =
  /^<!--\s*card:([a-zA-Z0-9][a-zA-Z0-9-]{0,57})(?:\s+question="([^"\r\n]*)")?\s*-->/;
const close = /^<!--\s*\/card\s*-->/;
const markerStart = /<!--\s*(?:card:|\/card\b)/g;

export interface CardRange {
  from: number;
  to: number;
}

export interface AnkiBlock extends CardRange {
  id: string;
  question: string;
  body: CardRange;
  openEnd: number;
}

export function cardMarker(value: string) {
  const match = open.exec(value);
  if (match && !match[2]?.includes("-->")) {
    return {
      length: match[0].length,
      id: match[1].toLowerCase(),
      question: decodeImageAttribute(match[2] ?? "").trim(),
    };
  }
  const end = close.exec(value);
  return end ? { length: end[0].length, id: "", question: "" } : null;
}

function openingMarker(id: string, question: string) {
  const safe = question
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/--/g, "&#45;&#45;")
    .replace(/\r?\n/g, "&#10;");
  return `<!-- card:${id}${safe ? ` question="${safe}"` : ""} -->`;
}

/** Offsets refer to the unmodified file, including YAML and CRLF. Fail closed
 * for ambiguous boundaries so a half-edited document cannot delete notes. */
export function ankiBlocks(source: string): AnkiBlock[] {
  const result: AnkiBlock[] = [];
  if (!/<!--\s*(?:card:|\/card\b)/.test(source)) return result;
  const offset = frontmatterBounds(source)?.bodyStart ?? 0;
  const ignored: CardRange[] = [];
  markdown.parse(source.slice(offset)).iterate({
    enter(node) {
      if (
        /^(?:FencedCode|CodeBlock|InlineCode|URL|LinkReference|HTMLBlock)$/.test(
          node.name,
        ) ||
        (/^Comment(?:Block)?$/.test(node.name) &&
          !/^<!--\s*(?:card:|\/card\b)/.test(
            source.slice(node.from + offset, node.to + offset),
          ))
      ) {
        ignored.push({ from: node.from + offset, to: node.to + offset });
        return false;
      }
    },
  });
  const seen = new Set<string>();
  let pending:
    | Pick<AnkiBlock, "id" | "question" | "from" | "openEnd">
    | undefined;
  let index = 0;
  for (const match of source.matchAll(markerStart)) {
    const from = match.index!;
    if (from < offset) continue;
    while (ignored[index]?.to <= from) index++;
    if (ignored[index]?.from <= from) continue;
    const marker = cardMarker(source.slice(from));
    const line = () => source.slice(0, from).split("\n").length;
    if (!marker) throw new Error(`Invalid Anki marker at line ${line()}.`);
    const to = from + marker.length;
    if (marker.id) {
      if (pending) throw new Error(`Nested Anki cards at line ${line()}.`);
      if (seen.has(marker.id))
        throw new Error(
          `Duplicate Anki card ID "${marker.id}" at line ${line()}.`,
        );
      seen.add(marker.id);
      pending = { id: marker.id, question: marker.question, from, openEnd: to };
    } else {
      if (!pending)
        throw new Error(`Unmatched Anki closing marker at line ${line()}.`);
      const raw = source.slice(pending.openEnd, from);
      if (!raw.trim()) throw new Error(`Empty Anki card "${pending.id}".`);
      const body = {
        from: pending.openEnd + (/^\r?\n/.exec(raw)?.[0].length ?? 0),
        to: from - (/\r?\n$/.exec(raw)?.[0].length ?? 0),
      };
      result.push({ ...pending, body, to });
      pending = undefined;
    }
  }
  if (pending)
    throw new Error(`Missing closing marker for Anki card "${pending.id}".`);
  return result;
}

/** Presentation only. Keep source offsets for edits, selections and links. */
export function previewCards(source: string) {
  let cards: AnkiBlock[];
  try {
    cards = ankiBlocks(source);
  } catch {
    // Leave incomplete cards editable without disrupting the rest of the note.
    cards = [];
  }
  const clozes: CardRange[] = [];
  for (const { question, body } of cards) {
    // A stored question makes the whole passage an answer. Otherwise only
    // the first Markdown block is the prompt, as in the Anki export.
    if (question) continue;
    const text = source.slice(body.from, body.to);
    if (!text.includes("{{")) continue;
    const tree = markdown.parse(text);
    const first = tree.topNode.firstChild;
    if (!first || first.name === "BulletList") continue;
    const prompt = text.slice(0, first.to);
    const literal: CardRange[] = [];
    tree.iterate({
      to: first.to,
      enter(node) {
        if (
          /^(?:InlineCode|FencedCode|CodeBlock|URL|LinkTitle|LinkReference|Image|HTMLTag|HTMLBlock|Comment|CommentBlock)$/.test(
            node.name,
          ) ||
          (node.name === "Escape" && prompt[node.from + 1] === "{")
        ) {
          literal.push({ from: node.from, to: node.to });
          return false;
        }
      },
    });
    const protectedRanges = literal
      .concat(parseMathRanges(prompt, literal))
      .sort((a, b) => a.from - b.from);
    // Check the delimiters in source order so a long prompt with lots of
    // inline code doesn't rescan every literal for each cloze.
    let index = 0;
    const isLiteral = (pos: number) => {
      while (protectedRanges[index]?.to <= pos) index++;
      return protectedRanges[index]?.from <= pos;
    };
    for (const match of prompt.matchAll(/\{\{([^{}\r\n]+)\}\}/g)) {
      const start = match.index!;
      const end = start + match[0].length;
      if (isLiteral(start)) continue;
      const content = match[1].replace(/^\s*(?:c[1-9]\d*::\s*)?/i, "");
      const from = end - 2 - content.length;
      const hint = content.indexOf("::");
      const answer =
        hint < 0 || isLiteral(from + hint) ? content : content.slice(0, hint);
      const to = from + answer.trimEnd().length;
      if (from === to || isLiteral(end - 1)) continue;
      clozes.push(
        { from: body.from + start, to: body.from + from },
        { from: body.from + to, to: body.from + end },
      );
    }
  }
  return { cards, clozes };
}

/** Filter ordered source spans without shifting the offsets of visible text. */
export function skipClozeMarkers(
  source: string,
  emit: (from: number, to: number) => void,
) {
  if (!source.includes("{{")) return emit;
  const { clozes } = previewCards(source);
  let index = 0;
  return (from: number, to: number) => {
    while (clozes[index]?.to <= from) index++;
    while (clozes[index]?.from < to) {
      const marker = clozes[index];
      if (from < marker.from) emit(from, marker.from);
      if (marker.to > to) return;
      from = marker.to;
      index++;
    }
    if (from < to) emit(from, to);
  };
}

/** Cursor mode uses a whole paragraph and its adjacent unordered list. */
export function cardTarget(
  source: string,
  range: CardRange,
): CardRange | AnkiBlock {
  const blocks = ankiBlocks(source);
  // Selections made with Shift+Down often include a line break at either
  // edge. Leave it outside the markers so unwrapping restores every byte.
  const selected = source.slice(range.from, range.to);
  const from = range.from + (/^[\r\n]+/.exec(selected)?.[0].length ?? 0);
  const to = range.to - (/[\r\n]+$/.exec(selected)?.[0].length ?? 0);
  const existing = blocks.find((card) => from >= card.from && to <= card.to);
  if (existing) return existing;
  const start = frontmatterBounds(source)?.bodyStart ?? 0;
  if (from < start || from < 0 || to > source.length || to < from)
    throw new Error("Choose text in the body of the note.");
  let target = { from, to };
  if (from === to) {
    const tree = markdown.parse(source.slice(start));
    let paragraph = tree.resolve(from - start, -1);
    if (paragraph.name === "Document")
      paragraph = tree.resolve(from - start, 1);
    while (paragraph.parent && paragraph.name !== "Paragraph")
      paragraph = paragraph.parent;
    if (paragraph.name !== "Paragraph" || paragraph.parent?.name !== "Document")
      throw new Error(
        "Place the cursor in a question paragraph or select the card text.",
      );
    const next = paragraph.nextSibling;
    target = {
      from: start + paragraph.from,
      to: start + (next?.name === "BulletList" ? next.to : paragraph.to),
    };
  }
  if (!source.slice(target.from, target.to).trim())
    throw new Error("Select some card text.");
  if (blocks.some((card) => card.from < target.to && card.to > target.from))
    throw new Error("Anki cards cannot overlap.");
  return target;
}

export function cardEdit(
  source: string,
  target: CardRange | AnkiBlock,
  question: string | null,
  newId = "",
) {
  if ("id" in target) {
    if (question === null)
      return {
        from: target.from,
        to: target.to,
        insert: source.slice(target.body.from, target.body.to),
        cursor: target.from,
      };
    const insert = openingMarker(target.id, question);
    return {
      from: target.from,
      to: target.openEnd,
      insert,
      cursor: target.from + insert.length + target.body.from - target.openEnd,
    };
  }
  const { from, to } = target;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const before = from === 0 || source[from - 1] === "\n" ? newline : "";
  const after =
    to === source.length || /[\r\n]/.test(source[to]) ? newline : "";
  const prefix = openingMarker(newId, question ?? "") + before;
  const insert = prefix + source.slice(from, to) + after + "<!-- /card -->";
  const updated = ankiBlocks(source.slice(0, from) + insert + source.slice(to));
  if (
    !updated.some(
      (card) =>
        card.id === newId &&
        card.from === from &&
        card.to === from + insert.length,
    )
  )
    throw new Error("Select the whole code block or choose text outside code.");
  return { from, to, insert, cursor: from + prefix.length };
}
