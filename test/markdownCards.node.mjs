import test from "node:test";
import process from "node:process";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setImmediate } from "node:timers/promises";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
const dir = mkdtempSync(join(tmpdir(), "anki-md-"));
const outfile = join(dir, "test.cjs");
const markdown = "./vendor/scholar-sketch/src/modules/markdown/";
const modules = [
  markdown + "anki-cards",
  markdown + "preview-render-core",
  markdown + "passage-text",
  "./src/modules/markdownCards",
  "./src/modules/itemCollector",
  "./src/modules/diffCalculator",
  "./src/modules/ankiConnector",
  "./src/modules/ankiSync",
  "./src/modules/passages",
  "./vendor/zotero-passages/zotero/links",
  "./vendor/zotero-passages/zotero/navigation",
];
buildSync({
  stdin: {
    contents: modules.map((name) => `export * from "${name}.ts";`).join("\n"),
    resolveDir: process.cwd(),
  },
  platform: "node",
  bundle: true,
  outfile,
});
test.after(() => rmSync(dir, { recursive: true, force: true }));
const {
  ankiBlocks,
  cardEdit,
  cardTarget,
  renderMarkdownCore,
  markdownPassage,
  selectionWords,
  collectMarkdownCards,
  ItemCollector,
  DiffCalculator,
  AnkiConnector,
  AnkiSyncManager,
  parsePassage,
  passageURL,
  openPassage,
  wrapProtocol,
} = require(outfile);

const patch = (text, change) =>
  text.slice(0, change.from) + change.insert + text.slice(change.to);
const question = 'What does "delta" mean? <img onerror="x"> & -->';
const a =
  "<!-- card:abc -->\nWhat is **delta**?\n- First\n  - Nested\n- Second\n<!-- /card -->";
const b =
  '<!-- card:def question="Explain this." -->\nA paragraph.\n\nAnother.\n<!-- /card -->';
const key = "ABCDEFGH";
let doc;
const item = {
  id: 42,
  key,
  libraryID: 1,
  isAttachment: () => true,
  hasTag: (tag) => tag === "card",
  attachmentFilename: "paper.md",
  getFilePathAsync: async () => "paper.md",
  getDisplayTitle: () => "Paper",
};
globalThis.Zotero = {
  DataDirectory: { dir },
  Prefs: { get: () => true, set() {} },
  debug() {},
  Libraries: { userLibraryID: 1 },
  Groups: { getGroupIDFromLibraryID: () => 23 },
  Items: { getAsync: async () => item, getByLibraryAndKey: () => item },
  Search: class {
    addCondition() {}
    async search() {
      return [item.id];
    }
  },
  Utilities: { Internal: { md5: () => "hash" } },
};
globalThis.PathUtils = { join };
globalThis.IOUtils = { exists: async () => false, readUTF8: async () => doc };
globalThis.ztoolkit = { log() {} };

test("cursor wraps a paragraph and only the adjacent list, including nested bullets", () => {
  const body = "What is **delta**?\n- First\n  - Nested\n- Second";
  const text = "# Title\n\n" + body + "\n\nProse.";
  for (const from of [9, 13, 25, 27]) {
    const target = cardTarget(text, { from, to: from });
    assert.equal(text.slice(target.from, target.to), body);
    const created = patch(text, cardEdit(text, target, "", "abc"));
    assert.equal(created, "# Title\n\n" + a + "\n\nProse.");
    const current = cardTarget(created, { from: 32, to: 32 });
    assert.equal(current.id, "abc");
    const changed = patch(created, cardEdit(created, current, question));
    assert.equal(ankiBlocks(changed)[0].question, question);
    assert.equal(
      patch(changed, cardEdit(changed, ankiBlocks(changed)[0], null)),
      text,
    );
  }
});

test("exact selection round trips inline, multiline and CRLF without touching surrounding prose", () => {
  for (const text of [
    "lead text after",
    "lead\r\ntext\r\nwith lines\r\nafter",
    "text after",
    "lead text",
    "text\n\nafter",
  ]) {
    const from = text.indexOf("text");
    const to = text.includes("lines") ? text.indexOf("lines") + 5 : from + 4;
    const value = patch(text, cardEdit(text, { from, to }, question, "id"));
    const [card] = ankiBlocks(value);
    assert.equal(
      value.slice(card.body.from, card.body.to),
      text.slice(from, to),
    );
    assert.equal(patch(value, cardEdit(value, card, null)), text);
    const preview = renderMarkdownCore(value, "", { reviewSourceLines: true });
    assert.match(preview, /data-zmd-anki="id"/);
    assert.match(preview, /background-color:currentColor/);
    assert.match(
      preview,
      /mask:url\('chrome:\/\/myutil\/content\/icons\/anki\.png'/,
    );
    assert.doesNotMatch(preview, /<img|<!--|&lt;!--/);
    assert.match(preview, /text/);
    assert.doesNotMatch(renderMarkdownCore(value), /question=|<button|delta/);
  }
});

test("rendered clozes keep formatting, source selections and Anki fields", async () => {
  const prompt = "A {{**call**}} gives the right to {{c2::buy::verb}}.";
  doc = "<!-- card:choice -->\r\n" + prompt + "\r\n<!-- /card -->";
  const reading = renderMarkdownCore(doc, "", { reviewSourceLines: true });
  assert.match(reading, /data-zmd-anki="choice"/);
  assert.match(reading, /data-zmd-source-lines="1:2"/);
  for (const html of [reading, renderMarkdownCore(doc)]) {
    assert.match(html, /A <strong>call<\/strong> gives the right to buy\./);
    assert.doesNotMatch(html, /\{\{|\}\}|c2::|verb/);
  }
  const quote = "A call gives the right to buy.";
  const hit = markdownPassage(doc, quote);
  assert.equal(doc.slice(hit.from, hit.to), prompt);
  assert.equal(selectionWords(doc, hit.from, hit.to), quote);
  const [card] = await collectMarkdownCards(item);
  assert.equal(card.question, prompt);
  const fields = await new AnkiConnector().formatCard(card);
  assert.ok(fields.text.includes("{{c1::<strong>call</strong>}}"));
  assert.ok(fields.text.includes("{{c2::buy::verb}}"));
});

test("only cloze prompts lose their markers in rendered Markdown", () => {
  const source = [
    "Outside {{literal}}. <!-- card:a -->{{inline}}<!-- /card --> {{after}}",
    "",
    "<!-- card:b -->",
    "Use {{value}} with `{{code}}` and $x^{{n}}$.",
    "- {{extra}}",
    "<!-- /card -->",
    "",
    '<!-- card:c question="What?" -->',
    "{{answer}}",
    "<!-- /card -->",
    "",
    "<!-- card:d -->",
    "```",
    "{{example}}",
    "```",
    "<!-- /card -->",
    "",
    "<!-- card:e -->",
    "{{- item}}",
    "<!-- /card -->",
  ].join("\n");
  const html = renderMarkdownCore(source);
  assert.ok(html.includes("Outside {{literal}}. inline {{after}}"));
  assert.ok(html.includes("Use value with <code>{{code}}</code>"));
  assert.ok(html.includes("<p>- item</p>"));
  for (const word of ["n", "extra", "answer", "example"])
    assert.ok(html.includes("{{" + word + "}}"), html);
  assert.ok(
    renderMarkdownCore("<!-- card:x -->\n{{unfinished}}").includes(
      "{{unfinished}}",
    ),
  );
});

test("trailing line breaks stay outside selections and undo preserves paragraph boundaries", () => {
  for (const eol of ["\n", "\r\n"]) {
    const text = ["start", "paragraph", "next"].join(eol);
    const target = cardTarget(text, { from: 5, to: text.indexOf("next") });
    const value = patch(text, cardEdit(text, target, question, "id"));
    const [card] = ankiBlocks(value);
    assert.equal(value.slice(card.body.from, card.body.to), "paragraph");
    assert.equal(patch(value, cardEdit(value, card, null)), text);
  }
});

test("ignore examples and frontmatter, reject ambiguous or incomplete edits", () => {
  const code = "\n\n```md\n" + a + "\n```\n\n`<!-- card:x -->`";
  assert.deepEqual(
    ankiBlocks("---\ntitle: '<!-- card:tag -->'\n---\n" + code),
    [],
  );
  assert.equal(ankiBlocks(a + code).length, 1);
  assert.throws(
    () => ankiBlocks(a + "\n" + a.replace("abc", "ABC")),
    /Duplicate/,
  );
  assert.throws(() => ankiBlocks(a.slice(0, -14)), /Missing/);
  assert.throws(() => ankiBlocks(a.replace("abc", "bad id")), /Invalid/);
  assert.throws(() => ankiBlocks("<!-- /card -->"), /Unmatched/);
  assert.throws(() => ankiBlocks(a.replace("First", b)), /Nested/);
  assert.throws(() => cardTarget("intro " + a, { from: 0, to: 27 }), /overlap/);
  assert.equal(markdownPassage(b, "Explain this."), null);
});

test("one inventory handles changes, reorder, deletion, groups and failed reads", async () => {
  const collector = new ItemCollector({});
  doc = a + "\n\nordinary prose\n\n" + b;
  const { cards } = await collector.collectAllCards(Date.now());
  assert.deepEqual(
    cards.map((c) => c.id),
    [key + "-card-abc", key + "-card-def"],
  );
  const state = {
    cards: Object.fromEntries(cards.map((c) => [c.id, c.lastModified])),
  };
  const diff = async () => {
    const parsed = await collector.collectAllCards(Date.now());
    return new DiffCalculator().calculate(
      parsed.cards,
      state,
      parsed.currentIds,
    );
  };
  doc = b + "\n\n" + a;
  assert.deepEqual(await diff(), { new: [], modified: [], deleted: [] });
  doc = b.replace("Another.", "Edited.") + "\n\n" + a;
  assert.deepEqual(
    (await diff()).modified.map((c) => c.id),
    [key + "-card-def"],
  );
  doc = b;
  assert.deepEqual((await diff()).deleted, [key + "-card-abc"]);
  assert.equal(
    (await collectMarkdownCards({ ...item, libraryID: 2 }))[0].id,
    "g23-" + key + "-card-def",
  );
  doc = a + "\n" + a;
  await assert.rejects(diff, /Duplicate/);
  await assert.rejects(
    collectMarkdownCards({ ...item, getFilePathAsync: async () => false }),
    /unavailable/,
  );
});

async function startAutoSync(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const advance = async (ms) => {
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  let notify;
  globalThis.Zotero.Notifier = {
    registerObserver(observer, types) {
      notify = (event, type, ids) => {
        if (types.includes(type)) return observer.notify(event, type, ids, {});
      };
      return "test";
    },
    unregisterObserver() {},
  };
  const manager = new AnkiSyncManager();
  t.after(() => {
    manager.shutdown();
    delete globalThis.Zotero.Notifier;
  });
  const reads = t.mock.method(globalThis.IOUtils, "readUTF8");
  const writes = [];
  const connect = t.mock.fn(async () => true);
  const web = t.mock.fn();
  manager.ankiConnector = {
    testConnection: connect,
    ensureDeck() {},
    ensureNoteType() {},
    async upsertCards(cards) {
      writes.push(...cards);
      return { updated: 0 };
    },
    deleteCards() {},
    syncWithAnkiWeb: web,
  };
  manager.stateManager.save = async () => {};
  doc = a + "\n\n" + b;
  await manager.initialize();
  await advance(10_000);
  assert.equal(writes.length, 2);
  writes.length = 0;
  for (const fn of [reads, connect, web]) fn.mock.resetCalls();
  return { manager, notify, advance, reads, writes, connect, web };
}

test("a late Markdown download updates just the changed card after metadata synced", async (t) => {
  const { notify, advance, reads, writes, connect, web } =
    await startAutoSync(t);
  await notify("modify", "item", [item.id]);
  await advance(10_000);
  assert.equal(reads.mock.callCount(), 1);
  assert.equal(connect.mock.callCount(), 0);

  doc = doc.replace("Another.", "Downloaded.");
  await notify("download", "file", [String(item.id)]);
  await advance(9_999);
  assert.equal(reads.mock.callCount(), 1);
  await advance(1);
  assert.deepEqual(
    writes.map((card) => card.blockId),
    ["card-def"],
  );
  assert.match(writes[0].answer, /Downloaded/);
  assert.equal(web.mock.callCount(), 1);
});

test("sync finish catches silent changes and shares one debounce with downloads and saves", async (t) => {
  const { manager, notify, advance, reads, writes, connect } =
    await startAutoSync(t);
  doc = doc.replace("Nested", "Changed");
  await notify("finish", "sync", []);
  await advance(10_000);
  assert.deepEqual(
    writes.map((card) => card.blockId),
    ["card-abc"],
  );

  manager.markdownSaved();
  await advance(5_000);
  await notify("download", "file", [item.id]);
  await advance(5_000);
  await notify("finish", "sync", [item.libraryID]);
  await advance(9_999);
  assert.equal(reads.mock.callCount(), 1);
  await advance(1);
  assert.equal(reads.mock.callCount(), 2);
  assert.equal(connect.mock.callCount(), 1);
  await advance(600_000);
  assert.equal(reads.mock.callCount(), 2);
});

test("a failed check retries after 60 seconds without another notification", async (t) => {
  const { notify, advance, connect, writes, web } = await startAutoSync(t);
  doc = doc.replace("Another.", "Downloaded.");
  connect.mock.mockImplementationOnce(async () => false);
  await notify("download", "file", [item.id]);
  await advance(10_000);
  assert.equal(connect.mock.callCount(), 1);
  await advance(59_999);
  assert.equal(writes.length, 0);
  await advance(1);
  assert.equal(writes.length, 1);
  assert.equal(web.mock.callCount(), 1);
});

test("a pending retry respects the debounce for a newly available file", async (t) => {
  const { notify, advance, reads, writes } = await startAutoSync(t);
  reads.mock.mockImplementationOnce(async () => {
    throw new Error("File not downloaded yet");
  });
  await notify("finish", "sync", []);
  await advance(10_000);
  assert.equal(reads.mock.callCount(), 1);
  assert.equal(writes.length, 0);
  await advance(55_000);
  doc = doc.replace("Another.", "Available.");
  await notify("download", "file", [item.id]);
  await advance(9_999);
  assert.equal(reads.mock.callCount(), 1);
  await advance(1);
  assert.equal(writes.length, 1);
  await advance(60_000);
  assert.equal(reads.mock.callCount(), 2);
});

test("auto sync ignores unrelated downloads, other events and disabled notifications", async (t) => {
  const { manager, notify, advance, reads } = await startAutoSync(t);
  const items = new Map([
    [item.id, item],
    [43, { ...item, hasTag: () => false }],
    [44, { ...item, attachmentFilename: "paper.pdf" }],
  ]);
  t.mock.method(globalThis.Zotero.Items, "getAsync", async (id) =>
    items.get(id),
  );
  await notify("download", "file", [43, 44, 45]);
  await notify("modify", "file", [item.id]);
  await notify("start", "sync", [item.libraryID]);
  await advance(10_000);
  assert.equal(reads.mock.callCount(), 0);

  await notify("finish", "sync", []);
  manager.setAutoSyncEnabled(false);
  await notify("download", "file", [item.id]);
  await notify("finish", "sync", []);
  await advance(10_000);
  assert.equal(reads.mock.callCount(), 0);
});

test("Anki fields retain rich lists, equations, tables, literal code and clozes", async () => {
  const connector = new AnkiConnector();
  doc = a + "\n" + b;
  const [first, second] = await collectMarkdownCards(item);
  const one = await connector.formatCard(first);
  assert.match(one.text, /<strong>delta<\/strong>.*\n?.*\{\{c1::/);
  assert.match(one.text, /<ul>[\s\S]*<ul>[\s\S]*Nested/);
  const two = await connector.formatCard(second);
  assert.match(two.text, /Explain this\.[\s\S]*\{\{c1::[\s\S]*Another\./);
  const cloze = await connector.formatCard({
    ...first,
    question: "{{delta}} and {{c2::gamma}} `{{skip}}` $x_1$",
  });
  assert.match(cloze.text, /\{\{c1::delta\}\} and \{\{c2::gamma\}\}/);
  assert.doesNotMatch(cloze.text, /c1::skip/);
  assert.ok(cloze.text.includes("\\(x_1\\)"));
  assert.match(cloze.extra, /Nested/);
  const media = [];
  globalThis.Zotero.ScholarSketch = {
    api: {
      markdown: { resolveImageAsset: async () => "data:image/png;base64,YQ==" },
    },
  };
  connector.invoke = async (action, params) => media.push([action, params]);
  const rich = await connector.formatCard({
    ...second,
    answer:
      "|x|y|\n|-|-|\n|1|2|\n\n$$x_i$$\n\n![alt](assets/local.png)\n\n<script>bad</script>\n\n![web](https://example.com/private.png)",
  });
  assert.match(rich.text, /<table>/);
  assert.ok(rich.text.includes("\\[x_i\\]"));
  assert.match(rich.text, /src="zotero-ABCDEFGH-hash.png"/);
  assert.doesNotMatch(rich.text, /<script>|https:\/\/example.com/);
  assert.deepEqual(media, [
    ["storeMediaFile", { filename: "zotero-ABCDEFGH-hash.png", data: "YQ==" }],
  ]);
});

test("block URL dispatches only a validated Markdown target, including in group libraries", async () => {
  const url = "zotero://open/library/items/" + key;
  const block = "card-def";
  assert.equal(
    passageURL("md", { key, block, scope: "library" }),
    url + "?block=" + block,
  );
  for (const suffix of [
    "",
    "not-an-id",
    "card-x&quote=y",
    "card-x&block=card-z",
    "card-%2F",
    "card-x&page=1",
    "card-x&annotation=ABCD1234",
  ]) {
    assert.equal(parsePassage(url + "?block=" + suffix), null);
  }
  assert.equal(
    parsePassage(url.replace("open", "open-pdf") + "?block=card-x"),
    null,
  );
  const group = passageURL("md", { key, block, scope: "groups/23" });
  assert.match(renderMarkdownCore("[jump](" + group + ")"), /block=card-def/);
  const calls = [];
  const fake = {
    ...globalThis.Zotero,
    Groups: { getLibraryIDFromGroupID: () => 2 },
    ScholarSketch: {
      api: {
        markdown: {
          openCardBlock: (it, id) => {
            calls.push([it.key, id]);
            return "matched";
          },
        },
      },
    },
  };
  const handler = { doAction: () => "native" };
  const dispose = wrapProtocol(handler, (href) => openPassage(fake, {}, href));
  assert.equal(await handler.doAction({ spec: group }), "matched");
  assert.deepEqual(calls, [[key, block]]);
  assert.equal(await handler.doAction({ spec: url }), "native");
  dispose();
  assert.equal(await handler.doAction({ spec: group }), "native");
});

test("AnkiConnect upserts identical passages independently and deletes only the removed ID", async () => {
  doc = a + "\n\n" + a.replace("abc", "xyz");
  const pair = await collectMarkdownCards(item);
  const connector = new AnkiConnector();
  const writes = [];
  const lookup = [];
  connector.ensureDeck = async () => {};
  connector.getAnkiNoteMetadata = async () => ({
    deckName: "Test",
    tags: ["options"],
  });
  connector.invokeMulti = async (name, actions) => {
    if (name.startsWith("lookup-")) {
      return actions.map(({ params }) => {
        lookup.push(params.query);
        return params.query.includes("card-abc") ? [101] : [];
      });
    }
    writes.push(...actions);
    return actions.map(({ action }) =>
      action === "notesInfo" ? [{ cards: [201] }] : null,
    );
  };
  assert.deepEqual(await connector.upsertCards(pair), { added: 1, updated: 1 });
  assert.equal(writes[0].action, "updateNote");
  assert.equal(writes[0].params.note.id, 101);
  assert.equal(writes[2].action, "addNote");
  assert.equal(writes[2].params.note.options.allowDuplicate, true);
  for (const [index, action] of [writes[0], writes[2]].entries()) {
    const { fields } = action.params.note;
    assert.equal(fields.ZoteroCardID, pair[index].id);
    assert.ok(fields.ZoteroLink.includes("?block=" + pair[index].blockId));
  }
  assert.equal(
    writes[0].params.note.fields.Text,
    writes[2].params.note.fields.Text,
  );
  await connector.deleteCards([pair[0].id]);
  assert.deepEqual(writes.at(-1), {
    action: "deleteNotes",
    params: { notes: [101] },
  });
  assert.deepEqual(
    lookup,
    [pair[0], pair[1], pair[0]].map(
      (c) => `"note:Zotero" "ZoteroCardID:${c.id}"`,
    ),
  );
});
