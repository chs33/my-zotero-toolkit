import { GFM, parser } from "@lezer/markdown";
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
