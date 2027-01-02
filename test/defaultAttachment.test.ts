import { assert } from "chai";
import { config } from "../package.json";

const menuID = `${config.addonRef}-default-attachment`;

describe("Default attachment", function () {
  this.timeout(15000);
  let win: _ZoteroTypes.MainWindow;
  let pane: _ZoteroTypes.ZoteroPane;
  let parent: Zotero.Item;
  let originalViewAttachment: typeof pane.viewAttachment;
  const opened: number[] = [];

  beforeEach(async function () {
    win = Zotero.getMainWindow();
    pane = win.ZoteroPane;
    parent = new Zotero.Item("book");
    parent.setField("title", "Attachment selection test");
    await parent.saveTx();
    originalViewAttachment = pane.viewAttachment;
    // Record the native opening request without launching external apps.
    opened.length = 0;
    pane.viewAttachment = async (id: number) => opened.push(id);
  });

  afterEach(async function () {
    pane.viewAttachment = originalViewAttachment;
    Zotero.Prefs.clear(
      `${config.prefsPrefix}.defaultAttachment.${parent.libraryID}.${parent.key}`,
      true,
    );
    await parent.eraseTx();
  });

  async function stored(name: string, type: string) {
    const item = new Zotero.Item("attachment");
    item.parentID = parent.id;
    item.attachmentLinkMode = Zotero.Attachments.LINK_MODE_IMPORTED_FILE;
    item.attachmentFilename = name;
    item.attachmentContentType = type;
    item.setField("title", name);
    await item.saveTx();
    return item;
  }

  async function menuFor(...items: Zotero.Item[]) {
    await pane.selectItems(items.map((item) => item.id));
    const popup = win.document.getElementById("zotero-itemmenu")!;
    popup.dispatchEvent(new win.Event("popupshowing"));
    const menu = win.document.querySelector<XULElement>(`#${menuID}`)!;
    assert.exists(menu);
    return menu;
  }

  async function choose(item: Zotero.Item) {
    const menu = await menuFor(item);
    assert.isFalse(menu.hidden);
    // Zotero re-dispatches commands after closing the popup.
    await new Promise<void>((resolve) => {
      menu.addEventListener("command", () => resolve(), { once: true });
      menu.doCommand();
    });
  }

  async function expectOpen(expected: Zotero.Item, item = parent) {
    opened.length = 0;
    await pane.viewItems([item], new win.MouseEvent("dblclick"));
    assert.deepEqual(opened, [expected.id]);
  }

  it("only offers the action for a single child file", async function () {
    const file = await stored("data.csv", "text/csv");
    const link = await Zotero.Attachments.linkFromURL({
      parentItemID: parent.id,
      url: "https://example.invalid/article.pdf",
      contentType: "application/pdf",
    });
    assert.isTrue((await menuFor(parent)).hidden);
    assert.isTrue((await menuFor(link)).hidden);
    assert.isTrue((await menuFor(file, link)).hidden);
    assert.isFalse((await menuFor(file)).hidden);
    file.parentID = false;
    await file.saveTx();
    try {
      assert.isTrue((await menuFor(file)).hidden);
    } finally {
      await file.eraseTx();
    }
  });

  it("opens a linked file from the parent row, replaces it, and clears the choice", async function () {
    const pdf = await stored("paper.pdf", "application/pdf");
    const data = await stored("results.csv", "text/csv");
    const linked = new Zotero.Item("attachment");
    linked.parentID = parent.id;
    linked.attachmentLinkMode = Zotero.Attachments.LINK_MODE_LINKED_FILE;
    linked.attachmentPath = PathUtils.join(
      Zotero.getTempDirectory().path,
      "sample.zip",
    );
    linked.attachmentContentType = "application/zip";
    await linked.saveTx();

    const setLabel = (await menuFor(linked)).getAttribute("label");
    assert.isNotEmpty(setLabel);
    await choose(linked);
    assert.notEqual((await menuFor(linked)).getAttribute("label"), setLabel);
    await pane.selectItem(parent.id);
    const row = win.document.querySelector("#zotero-items-tree .row.selected");
    assert.exists(row);
    row!.dispatchEvent(
      new win.MouseEvent("dblclick", { bubbles: true, detail: 2 }),
    );
    for (let i = 0; i < 100 && !opened.length; i++)
      await Zotero.Promise.delay(20);
    assert.deepEqual(opened, [linked.id]);

    await choose(data);
    assert.equal((await menuFor(linked)).getAttribute("label"), setLabel);
    await expectOpen(data);
    await expectOpen(pdf, pdf);
    await choose(data);
    await expectOpen(pdf);
  });

  it("prefers PDF, EPUB, HTML, then Markdown and ignores stale defaults", async function () {
    const other = await stored("tables.zip", "application/zip");
    const md = await stored("summary.MD", "text/plain");
    const html = await stored("article.htm", "text/html");
    const epub = await stored("book.EPUB", "application/octet-stream");
    const pdf = await stored("paper.pdf", "application/pdf");
    await expectOpen(pdf);
    await choose(other);
    await expectOpen(other);
    other.deleted = true;
    await other.saveTx();
    await expectOpen(pdf);
    for (const [file, next] of [
      [pdf, epub],
      [epub, html],
      [html, md],
    ]) {
      file.deleted = true;
      await file.saveTx();
      await expectOpen(next);
    }
  });

  it("keeps the choice on the parent across reloads and leaves keyboard activation alone", async function () {
    const pdf = await stored("paper.pdf", "application/pdf");
    const data = await stored("results.csv", "text/csv");
    await choose(data);
    const plugin: typeof addon = (Zotero as any)[config.addonInstance];
    const manager = plugin.data.defaultAttachment!;
    manager.unregister(win);
    try {
      assert.isNull(win.document.getElementById(menuID));
      await expectOpen(pdf);
    } finally {
      manager.register(win);
    }
    await expectOpen(data);
    opened.length = 0;
    await pane.viewItems(
      [parent],
      new win.KeyboardEvent("keydown", { key: "Enter" }),
    );
    await pane.viewItems(
      [parent],
      new win.MouseEvent("mouseup", { detail: 2, shiftKey: true }),
    );
    assert.deepEqual(opened, [pdf.id, data.id]);

    const book = new Zotero.Item("book");
    await book.saveTx();
    try {
      data.parentID = book.id;
      await data.saveTx();
      await expectOpen(pdf);
      await expectOpen(data, book);
    } finally {
      await book.eraseTx();
    }
  });
});
