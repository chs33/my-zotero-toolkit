import { assert } from "chai";
import { config } from "../package.json";

async function waitForEditor(frame: string, selector: string) {
  const doc = Zotero.getMainWindow().document;
  for (let i = 0; i < 100; i++) {
    const iframe = doc.querySelector<HTMLIFrameElement>(frame);
    if (iframe?.contentDocument?.querySelector(selector)) return;
    await Zotero.Promise.delay(100);
  }
  assert.fail(`Missing ${selector} in ${frame}`);
}

describe("Scholar Sketch in MyToolkit", function () {
  this.timeout(40000);

  before(async function () {
    if (Number.parseInt(Zotero.version, 10) < 9) this.skip();
    // MyToolkit finishes loading before the embedded workspace starts.
    for (let i = 0; i < 100; i++) {
      if ((Zotero as any).ScholarSketch?.data.initialized) return;
      await Zotero.Promise.delay(100);
    }
    assert.fail("Scholar Sketch did not start");
  });

  it("registers the workspace, localized toolbar and settings under MyToolkit", function () {
    const sketch = (Zotero as any).ScholarSketch;
    assert.equal(sketch.data.config.addonID, config.addonID);
    assert.isFunction(sketch.api.slides.create);
    assert.isFunction(sketch.api.mcp.listLocalMcpGrants);
    assert.notEqual(sketch.api.getString("prefs-title"), "bamboo-prefs-title");
    assert.equal(
      Zotero.Prefs.get("extensions.zotero.bamboo.fontSize", true),
      15,
    );
    assert.exists(
      Zotero.getMainWindow().document.getElementById("bamboo-create-document"),
    );
    const panes = (Zotero.PreferencePanes as any).pluginPanes.filter(
      (pane: any) => pane.pluginID === config.addonID,
    );
    assert.lengthOf(panes, 2);
    assert.exists(
      Zotero.getMainWindow().document.getElementById(
        "bamboo-help-example-whiteboard",
      ),
    );
  });

  it("saves and opens Markdown and JSON Canvas attachments in the test library", async function () {
    const { markdown, canvas } = (Zotero as any).ScholarSketch.api;
    const created: number[] = [];
    try {
      const note = await markdown.create({
        initialContent: "# Integration test\n\n**Hello**",
      });
      created.push(note.itemID);
      const { content } = await markdown.read(note.itemID);
      assert.include(markdown.render(content), "<strong>Hello</strong>");
      const { tabID } = await markdown.openTab(note.itemID);
      try {
        await waitForEditor(".zmd-codemirror-iframe", ".cm-editor");
      } finally {
        await markdown.closeTab(tabID);
      }
      const board = await canvas.create();
      created.push(board.itemID);
      const saved = await canvas.read(board.itemID);
      assert.isArray(saved.canvas.nodes);
      assert.isEmpty(saved.issues);
      const tabs = Zotero.getMainWindow().Zotero_Tabs;
      const previous = tabs.selectedID;
      assert.isTrue((await canvas.open(board.itemID)).opened);
      assert.notEqual(tabs.selectedID, previous);
      const boardTab = tabs.selectedID;
      try {
        await waitForEditor(".zmd-whiteboard-iframe", ".react-flow");
      } finally {
        await tabs.close(boardTab);
      }
    } finally {
      for (const id of created) await Zotero.Items.get(id).eraseTx();
    }
  });

  it("saves and reads a slide deck", async function () {
    const { slides } = (Zotero as any).ScholarSketch.api;
    const parent = new Zotero.Item("presentation");
    parent.setField("title", "Test presentation");
    await parent.saveTx();
    try {
      const deck = {
        schemaVersion: 1,
        title: "Test presentation",
        slides: [
          {
            id: "intro",
            layout: "title",
            blocks: [{ id: "title", type: "heading", text: "Test slide" }],
          },
        ],
      };
      const saved = await slides.create({ parentItemID: parent.id, deck });
      const result = await slides.read(saved.itemID);
      assert.equal(result.deck.slides[0].blocks[0].text, "Test slide");
    } finally {
      await parent.eraseTx();
    }
  });
});
