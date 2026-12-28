import { parser, Strikethrough } from "@lezer/markdown";
import { fold } from "../../../../zotero-passages/zotero/quote";
import { skipClozeMarkers } from "./anki-cards";

const markdown = parser.configure([Strikethrough]);
const syntax = new Set([
  "HeaderMark", "EmphasisMark", "StrikethroughMark", "LinkMark", "LinkLabel",
  "LinkTitle", "ListMark", "QuoteMark", "CodeMark", "CodeInfo", "Image",
  "LinkReference", "Comment", "CommentBlock", "HorizontalRule",
]);

/** Project visible words onto UTF-16 source indices. Code content stays literal. */
function spans(source: string, output: (from: number, to: number) => void) {
  const emit = skipClozeMarkers(source, output);
  const front = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(source);
  let cursor = front?.[0].length ?? 0;
  markdown.parse(source).iterate({
    enter(node) {
      if (node.to <= cursor) return false;
      if (node.name === "Escape") {
        if (node.from > cursor) emit(cursor, node.from);
        cursor = node.from + 1;
        return false;
      }
      if (!syntax.has(node.name) && !(node.name === "URL" && node.node.parent?.name === "Link")) return;
      if (node.from > cursor) emit(cursor, node.from);
      cursor = node.to;
      return false;
    },
  });
  if (source.length > cursor) emit(cursor, source.length);
}

export function selectionWords(source: string, from = 0, to = source.length) {
  const parts: string[] = [];
  spans(source, (a, b) => {
    if (a < to && b > from) parts.push(source.slice(Math.max(a, from), Math.min(b, to)));
  });
  return parts.join("").trim();
}

export function markdownPassage(source: string, quote: string) {
  const needle = fold(quote);
  if (!needle) return null;
  // Avoid a syntax tree for ordinary unformatted notes.
  if (!/[<`*_~#>\[\]\\]|^---/m.test(source)) {
    const first = source.indexOf(quote);
    const normalized = fold(source);
    if (first >= 0 && normalized.lastIndexOf(needle) === normalized.indexOf(needle))
      return { from: first, to: first + quote.length };
  }
  const pieces: string[] = [];
  const runs: { from: number; start: number; end: number; to: number }[] = [];
  let size = 0;
  spans(source, (from, to) => {
    const text = fold(source.slice(from, to));
    if (!text) return;
    pieces.push(text);
    runs.push({ from, start: size, end: size + text.length, to });
    size += text.length;
  });
  const text = pieces.join("");
  const start = text.indexOf(needle);
  if (start < 0 || start !== text.lastIndexOf(needle)) return null;
  function offset(index: number, after: boolean) {
    const run = runs.find(r => index >= r.start && index < r.end)!;
    let pos = run.from, folded = run.start;
    for (const ch of source.slice(run.from, run.to)) {
      folded += fold(ch).length;
      if (folded > index) return pos + (after ? ch.length : 0);
      pos += ch.length;
    }
    return pos;
  }
  return { from: offset(start, false), to: offset(start + needle.length - 1, true) };
}
