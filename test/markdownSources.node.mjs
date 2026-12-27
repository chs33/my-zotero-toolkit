import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildSync } from "esbuild";

// Bundle the same renderer that runs inside the Scholar Sketch preview worker.
const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "sketch-links-"));
const modules = "vendor/scholar-sketch/src/modules/markdown/";
function load(name) {
  const outfile = join(dir, name.split("/").pop() + ".cjs");
  buildSync({
    entryPoints: [modules + name + ".ts"],
    platform: "node",
    bundle: true,
    outfile,
  });
  return require(outfile);
}
test.after(() => rmSync(dir, { recursive: true, force: true }));
const { renderMarkdownCore } = load("preview-render-core");
const { parseReaderDocumentLink, parsePdfDocumentLink, validEditorLinkLength } =
  load("document-link-shared");
const pdf = "zotero://open-pdf/library/items/PDF00001";
const text = "zotero://open/groups/42/items/BOOK0001";
const quote = "Latin + 漢字 & punctuation (p. 1)";
const link = (base, fields) => base + "?" + new URLSearchParams(fields);
const position = { pageIndex: 1, rects: [[1, 2, 3, 4]] };
const offsets = { type: "TextPositionSelector", start: 0, end: 12 };
const css = {
  type: "CssSelector",
  value: "article > p + p",
  refinedBy: offsets,
};
const epub = {
  type: "FragmentSelector",
  conformsTo: "http://www.idpf.org/epub/linking/cfi/epub-cfi.html",
  value: "epubcfi(/6/4!/4/4,/1:8,/3:51)",
};

test("reading mode keeps each canonical URL including its quote and scope", () => {
  const cases = require(join(process.cwd(), "test/passage-links.json"));
  assert.equal(cases.length, 18);
  for (const { url } of cases) {
    const rendered = renderMarkdownCore("[source](" + url + ")");
    assert.equal(/<a href="([^"]+)"/.exec(rendered)?.[1].replaceAll("&amp;", "&"), url);
    assert.ok(parseReaderDocumentLink(url), url);
  }
});

test("live source ranges span formatting, skip invisible destinations and reject ties", () => {
  const { markdownPassage, selectionWords } = load("passage-text");
  const doc = "😀 new paragraph\r\nThe **response** doubled in [seven](https://example.org/hidden) days.";
  const quote = "The response doubled in seven days";
  const hit = markdownPassage(doc, quote);
  assert.equal(selectionWords(doc, hit.from, hit.to), quote);
  assert.equal(markdownPassage(doc + "\n" + quote, quote), null);
  assert.equal(markdownPassage(doc, "hidden"), null);
  assert.equal(markdownPassage("`value +5`", "value −5"), null);
  assert.equal(selectionWords("`a ** b`"), "a ** b");
  assert.equal(markdownPassage("a quote", "quote").from, 2);
});

test("protocol wrapper leaves ordinary native links alone and unregisters cleanly", async () => {
  const { wrapProtocol } = load("../../../../../src/modules/passages");
  const calls = [];
  const original = uri => calls.push(["native", uri.spec]);
  const handler = { doAction: original };
  const dispose = wrapProtocol(handler, async href => calls.push(["match", href]));
  for (const spec of [pdf + "?page=2", pdf + "?annotation=ANNO0001", text + "?quote=word"]) {
    await handler.doAction({ spec });
  }
  assert.deepEqual(calls.map(x => x[0]), ["native", "native", "match"]);
  dispose();
  assert.equal(handler.doAction, original);
});

test("existing annotations and plain links survive without fabricating a range", () => {
  assert.equal(
    parsePdfDocumentLink(pdf + "?page=2&annotation=ANNO0001").annotationKey,
    "ANNO0001",
  );
  assert.equal(
    parseReaderDocumentLink(text + "?annotation=ANNO0001").annotationKey,
    "ANNO0001",
  );
  assert.equal(
    parseReaderDocumentLink(link(text, { quote })).position,
    undefined,
  );
  assert.equal(parsePdfDocumentLink(link(pdf, { page: "2", quote })).page, 2);
  assert.deepEqual(
    parseReaderDocumentLink(link(text, { cfi: epub.value })).position,
    epub,
  );
});

test("reject malformed, mismatched and oversized targets in both renderers", () => {
  for (const href of [
    text + "?position=%ZZ",
    text + "?sel=p&sel=q",
    text + "?unsupported=1",
    text + "?quote=x&annotation=ANNO0001",
    text + "?quote=" + "a".repeat(1501),
    link(text, { position: JSON.stringify({ ...offsets, end: 0 }) }),
    link(text, { position: JSON.stringify({ ...css, refinedBy: epub }) }),
    link(text, { position: JSON.stringify({ ...epub, conformsTo: "other" }) }),
    link(text, { position: JSON.stringify(epub), sel: "p" }),
    link(text, { position: JSON.stringify(css), sel: "other" }),
    pdf + "&quote=bad",
    pdf + "?page=2&quote=x&quote=y",
    link(pdf, { page: "1", position: JSON.stringify(position), quote }),
    "zotero://open/library/items/BADKEY?sel=p",
    "javascript:alert(1)",
  ]) {
    assert.equal(parseReaderDocumentLink(href), null);
    assert.equal(parsePdfDocumentLink(href), null);
    assert.doesNotMatch(
      renderMarkdownCore("[source](" + href + ")"),
      /<a href=/,
    );
  }
  const href = link(pdf, { page: "2", quote: "漢".repeat(1200) });
  assert.ok(href.length > 4096 && validEditorLinkLength(href));
  assert.ok(!validEditorLinkLength("https://example.org/" + "a".repeat(4100)));
  assert.ok(!validEditorLinkLength(text + "?quote=" + "a".repeat(131072)));
});

test("reader and Markdown copy commands use identical canonical targets, with full teardown", () => {
  const { registerPassages, unregisterPassages } = load("../../../../../src/modules/passages");
  const clipboard = [];
  const ext = { doAction() {} };
  const original = ext.doAction;
  let listener;
  const saved = { Zotero: globalThis.Zotero, addon: globalThis.addon, ztoolkit: globalThis.ztoolkit };
  globalThis.addon = { api: {} };
  globalThis.ztoolkit = {
    Clipboard: class {
      addText(value) { this.value = value; return this; }
      copy() { clipboard.push(this.value); }
    },
  };
  globalThis.Zotero = {
    Libraries: { userLibraryID: 1 },
    Groups: { getGroupIDFromLibraryID: () => 42 },
    Reader: {
      registerEventListener(name, fn) { assert.equal(name, "renderTextSelectionPopup"); listener = fn; },
      unregisterEventListener(name, fn) { assert.equal(fn, listener); listener = undefined; },
    },
  };
  try {
    registerPassages({ getExtension: () => ext });
    const entries = require(join(process.cwd(), "test/passage-links.json"));
    for (const { url, contentType } of entries) {
      const parsed = parseReaderDocumentLink(url);
      if (!parsed.quote) continue;
      const item = {
        libraryID: parsed.reference.scope === "library" ? 1 : 7, key: parsed.reference.key,
        attachmentContentType: contentType, getDisplayTitle: () => "Source [test]",
      };
      const position = parsed.page ? { pageIndex: parsed.page - 1, rects: [[1,2,3,4]] } : parsed.position;
      if (contentType === "text/markdown") {
        for (const markdown of [false, true]) addon.api.passages.copy(item, parsed.quote, markdown);
      } else {
        const buttons = [];
        const doc = { createElement: () => ({
          append() {}, setAttribute() {}, addEventListener(type, callback) { buttons.push(callback); },
        }) };
        listener({ reader: { _item: item }, params: { annotation: { text: parsed.quote, position } }, doc, append() {} });
        assert.equal(buttons.length, 2);
        for (const click of buttons) click();
      }
      assert.equal(clipboard.shift(), url);
      assert.ok(clipboard.shift().endsWith("](" + url + ")"));
    }
    unregisterPassages();
    assert.equal(ext.doAction, original);
    assert.equal(listener, undefined);
    assert.equal(addon.api.passages, undefined);
  } finally {
    unregisterPassages();
    Object.assign(globalThis, saved);
  }
});

test("plain clipboard targets work in Live and preview without changing quoted punctuation", () => {
  const { parseInlineL2 } = load("../../editor/live-preview/inline");
  for (const href of [text + "?quote=This%20is%20P%26L.", pdf + "?page=2&quote=I%27m%20here."]) {
    const line = "See " + href;
    assert.equal(parseInlineL2(line).find(x => x.kind === "link")?.href, href);
    const html = renderMarkdownCore(line);
    assert.equal(/<a href="([^"]+)"/.exec(html)?.[1].replaceAll("&amp;", "&"), href);
    assert.doesNotMatch(renderMarkdownCore("`" + line + "`"), /<a /);
    assert.equal(parseInlineL2("`" + line + "`").some(x => x.kind === "link"), false);
    assert.doesNotMatch(renderMarkdownCore(line + "&quote=twice"), /<a /);
    assert.equal(renderMarkdownCore("[link](" + href + ")").match(/<a /g).length, 1);
  }
});

test("ignore prompt headings and keep following text and links out of code", () => {
  const { documentTitleCore } = load("preview-render-core");
  const prompt = "Intro\n\n```markdown\n# Embedded\n" + "text\n\n".repeat(1800) + "End\n```\n\nAfter [source](" + text + "?quote=end)";
  assert.equal(documentTitleCore(prompt, "Actual title"), "Actual title");
  assert.equal(documentTitleCore(prompt + "\n\n# Real heading"), "Real heading");
  assert.match(renderMarkdownCore(prompt), /End\n<\/code><\/pre>\s*<p>After <a href=/);
});

test("only sanitized Agent diagrams are rendered as static SVG images", () => {
  const diagram = '```svg\n<svg viewBox="0 0 360 218" onload="bad()"><title>A &amp; B</title>' +
    '<path d="M0 0 H1" stroke="accent"/><text fill="ink">A &lt; B</text>' +
    '<script>bad()</script><image href="https://example.com/pixel"/><foreignObject>active</foreignObject></svg>\n```';
  const html = renderMarkdownCore(diagram);
  const src = /src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/.exec(html)?.[1];
  assert.ok(src);
  const xml = decodeURIComponent(src);
  assert.match(xml, /stroke="#3b5bdb"/);
  assert.match(xml, /A &lt; B/);
  assert.doesNotMatch(xml, /onload|bad\(\)|script|image|foreignObject|example\.com/);
  assert.match(renderMarkdownCore("```svg\n<svg><script>bad()</script></svg>\n```"), /<pre>/);
  assert.doesNotMatch(renderMarkdownCore("![bad](data:image/svg+xml,bad)"), /<img /);
});
