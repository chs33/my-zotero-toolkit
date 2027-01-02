import { assert } from "chai";
import { config } from "../package.json";

async function waitForEditor(frame: string, selector: string) {
  const doc = Zotero.getMainWindow().document;
  for (let i = 0; i < 100; i++) {
    const iframe = doc.querySelector<HTMLIFrameElement>(frame);
    if (iframe?.contentDocument?.querySelector(selector)) return iframe;
    await Zotero.Promise.delay(100);
  }
  assert.fail(`Missing ${selector} in ${frame}`);
}

async function until(check: () => unknown, message: string) {
  for (let i = 0; i < 120; i++) {
    if (check()) return;
    await Zotero.Promise.delay(50);
  }
  assert.fail(message);
}

async function checkNoteScrollbar(preview: Element) {
  const body = preview.closest<HTMLElement>(".zmd-board-card-body")!;
  const scroller = (
    preview.scrollHeight > preview.clientHeight ? preview : body
  ) as HTMLElement;
  assert.isAbove(scroller.scrollHeight, scroller.clientHeight);
  const width = scroller.clientWidth;
  const color = () =>
    scroller.ownerDocument.defaultView!.getComputedStyle(scroller)
      .scrollbarColor;
  const idle = color();
  assert.match(
    idle,
    /^(?:transparent|rgba\(0, 0, 0, 0\)) (?:transparent|rgba\(0, 0, 0, 0\))$/,
  );
  scroller.scrollTop = 50;
  await until(() => color() !== idle, "scroll thumb did not appear");
  assert.match(color(), /(transparent|rgba\(0, 0, 0, 0\))$/);
  assert.equal(scroller.clientWidth, width);
  await until(() => color() === idle, "scroll thumb stayed visible");
  assert.equal(scroller.scrollTop, 50);
  assert.equal(scroller.clientWidth, width);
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

  it("receives Markdown downloads and sync completion through Zotero's notifier", async function () {
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const manager = (Zotero as any).MyUtil.data.syncManager;
    const { itemID } = await markdown.create({ initialContent: "Question?" });
    const enabled = manager.isAutoSyncEnabled();
    const schedule = manager.scheduleAutoSync;
    const reasons: string[] = [];
    try {
      const item = Zotero.Items.get(itemID);
      item.addTag("card");
      await item.saveTx();
      // Observe the running plugin without changing preferences or calling Anki.
      manager.scheduleAutoSync = (reason: string) => reasons.push(reason);
      manager.autoSyncEnabled = true;
      await (Zotero.Notifier as any).trigger("download", "file", itemID);
      await (Zotero.Notifier as any).trigger("finish", "sync", []);
      assert.includeMembers(reasons, ["file:download", "sync:finish"]);
    } finally {
      manager.autoSyncEnabled = enabled;
      manager.scheduleAutoSync = schedule;
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
    }
  });

  it("leaves an unchanged tab alone when card metadata arrives before the file", async function () {
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const { itemID } = await markdown.create({
      initialContent: "# Earlier heading\n\nOriginal text.",
    });
    const item = Zotero.Items.get(itemID);
    try {
      item.setField("title", "New title.md");
      item.addTag("card");
      item.attachmentSyncState = "in_sync";
      await item.saveTx();
      const state = item.attachmentSyncState;
      const { tabID } = await markdown.openTab(itemID);
      try {
        await waitForEditor(
          ".zotero-markdown-editor-host .zmd-codemirror-iframe",
          ".cm-content",
        );
        assert.equal(await markdown.flush(itemID), 1);
      } finally {
        await markdown.closeTab(tabID);
      }
      assert.equal(item.attachmentSyncState, state, "queued a stale upload");
      assert.equal(item.getField("title"), "New title.md");
    } finally {
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await item.eraseTx();
    }
  });

  it("restores the library Markdown editor on reselection and saves only edited siblings", async function () {
    const win = Zotero.getMainWindow();
    const pane = win.ZoteroPane;
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const parent = new Zotero.Item("book");
    parent.setField("title", "Markdown parent");
    await parent.saveTx();
    const children: number[] = [];
    const sidebar =
      "item-pane .zmd-sidebar-focus-section .zmd-codemirror-iframe";
    const frame = () => win.document.querySelector<HTMLIFrameElement>(sidebar);
    const selectChild = async (id: number, heading: string) => {
      await pane.selectItem(id);
      await until(() => {
        const editor = frame();
        return (
          editor &&
          editor.clientHeight > 0 &&
          editor.contentDocument
            ?.querySelector(".cm-content")
            ?.textContent?.includes(heading)
        );
      }, `Missing visible sidebar editor for ${heading}`);
      assert.deepEqual(pane.getSelectedItems(true), [id]);
      const details = win.document.querySelector(
        "item-pane [data-pane='attachment-info']",
      );
      assert.equal(details?.getBoundingClientRect().height, 0);
      return frame()!;
    };
    try {
      for (const title of ["First", "Second"]) {
        const { itemID } = await markdown.create({
          parentItemID: parent.id,
          initialContent: `# ${title}\n\nSome **text**`,
        });
        children.push(itemID);
      }
      const [firstID, secondID] = children;
      const first = Zotero.Items.get(firstID);
      const title = first.getField("title");
      const original = await selectChild(firstID, "First");
      await pane.selectItem(parent.id);
      assert.notExists(frame());
      assert.strictEqual(await selectChild(firstID, "First"), original);

      const editor = (await selectChild(secondID, "Second")).contentDocument!;
      assert.equal(first.getField("title"), title);
      win.focus();
      editor.querySelector<HTMLElement>(".cm-content")!.focus();
      const line = editor.querySelector(".cm-line")!;
      editor.getSelection()!.collapse(line, line.childNodes.length);
      editor.execCommand("insertText", false, " revised");
      await until(
        () => editor.body?.textContent?.includes("revised"),
        "typing failed",
      );
      await selectChild(firstID, "First");
      const path = await Zotero.Items.get(secondID).getFilePathAsync();
      if (!path) assert.fail("Missing file for the edited attachment");
      assert.include(
        await Zotero.File.getContentsAsync(path),
        "Second revised",
      );
    } finally {
      await pane.selectItem(parent.id);
      for (const id of children)
        await Zotero.DB.executeTransaction(() => markdown.trash(id));
      await parent.eraseTx();
    }
  });

  it("wraps a multiline Markdown selection in cloze braces as they are typed", async function () {
    const win = Zotero.getMainWindow();
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const { itemID } = await markdown.create({
      initialContent: "Before several\nwords after.",
    });
    const { tabID } = await markdown.openTab(itemID);
    try {
      const frame = await waitForEditor(
        ".zotero-markdown-editor-host .zmd-codemirror-iframe",
        ".cm-content",
      );
      const doc = frame.contentDocument!;
      const content = doc.querySelector<HTMLElement>(".cm-content")!;
      win.focus();
      frame.focus();
      content.focus();
      const [first, last] = content.querySelectorAll(".cm-line");
      const selection = doc.getSelection()!;
      selection.setBaseAndExtent(last.firstChild!, 5, first.firstChild!, 7);
      await until(
        () => doc.querySelector(".cm-selectionBackground"),
        "editor did not pick up the selection",
      );
      for (const braces of ["{", "{{"]) {
        doc.execCommand("insertText", false, "{");
        await until(
          () => content.textContent?.includes("Before " + braces + "several"),
          "typing " + braces + " lost the selected words",
        );
      }
      await markdown.flush(itemID);
      assert.equal(
        (await markdown.read(itemID)).content,
        "Before {{several\nwords}} after.",
      );

      selection.collapseToEnd();
      await until(
        () => !doc.querySelector(".cm-selectionBackground"),
        "selection did not collapse",
      );
      doc.execCommand("insertText", false, "{");
      await until(
        () => content.textContent?.includes("words{}} after."),
        "an empty selection should insert just the typed brace",
      );
    } finally {
      await markdown.closeTab(tabID);
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await Zotero.Items.get(itemID).eraseTx();
    }
  });

  it("renders the active Markdown block on Escape and reopens it for editing", async function () {
    const win = Zotero.getMainWindow();
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const initialContent =
      "**Hello** [link](https://example.org) $x$ <!-- card:test -->{{one}} and {{c2::two}}<!-- /card -->\n\n$$\ny^2\n$$";
    const { itemID } = await markdown.create({ initialContent });
    const { tabID } = await markdown.openTab(itemID);
    try {
      const frame = await waitForEditor(
        ".zotero-markdown-editor-host .zmd-codemirror-iframe",
        ".cm-content",
      );
      const doc = frame.contentDocument!;
      const content = doc.querySelector<HTMLElement>(".cm-content")!;
      win.focus();
      frame.focus();
      content.focus();
      const escape = () =>
        content.dispatchEvent(
          new win.KeyboardEvent("keydown", {
            key: "Escape",
            code: "Escape",
            bubbles: true,
            cancelable: true,
          }),
        );
      await until(
        () =>
          doc.activeElement === content &&
          content.querySelector(".zmd-lp-syntax"),
        "missing source",
      );
      assert.include(content.textContent!, "{{one}} and {{c2::two}}");
      escape();
      await until(
        () =>
          doc.activeElement !== content &&
          content.querySelectorAll(".zmd-lp-math").length === 2,
        "Escape left the inline formula in edit mode",
      );
      assert.notExists(content.querySelector(".zmd-lp-syntax"));
      assert.notInclude(content.textContent!, "https://");
      assert.notInclude(content.textContent!, "**");
      assert.include(content.textContent!, "one and two");
      assert.notInclude(content.textContent!, "{{");
      content.focus();
      await until(
        () => content.textContent?.includes("{{one}} and {{c2::two}}"),
        "refocusing the line did not restore cloze syntax",
      );
      content.querySelector(".zmd-lp-math-display")!.dispatchEvent(
        new win.MouseEvent("mousedown", {
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
      await until(
        () =>
          doc.activeElement === content && content.textContent?.includes("$$"),
        "clicking the rendered formula did not restore editing",
      );
      assert.include(content.textContent!, "one and two");
      escape();
      await until(
        () =>
          doc.activeElement !== content &&
          content.querySelector(".zmd-lp-math-display"),
        "Escape left the multiline formula in edit mode",
      );
      assert.equal((await markdown.read(itemID)).content, initialContent);
    } finally {
      await markdown.closeTab(tabID);
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await Zotero.Items.get(itemID).eraseTx();
    }
  });

  it("renders on either blank page margin and resumes editing on a text click", async function () {
    const win = Zotero.getMainWindow();
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const initialContent = "**Margin test**";
    const { itemID } = await markdown.create({ initialContent });
    const { tabID } = await markdown.openTab(itemID);
    try {
      const frame = await waitForEditor(
        ".zotero-markdown-editor-host .zmd-codemirror-iframe",
        ".cm-content",
      );
      const doc = frame.contentDocument!;
      const content = doc.querySelector<HTMLElement>(".cm-content")!;
      win.focus();
      frame.focus();
      content.focus();
      const click = (x: number) => {
        const frameRect = frame.getBoundingClientRect();
        const line = content.querySelector(".cm-line")!.getBoundingClientRect();
        const y = frameRect.top + line.top + line.height / 2;
        for (const type of ["mousedown", "mouseup"])
          win.windowUtils.sendMouseEvent(type, frameRect.left + x, y, 0, 1, 0);
      };
      // Exercise both the outer gutters and the line padding in a narrow pane.
      for (const width of ["70%", "100%"]) {
        content.style.maxWidth = width;
        const scroller = doc.querySelector(".cm-scroller")!;
        const rect = scroller.getBoundingClientRect();
        for (const x of [rect.left + 5, rect.left + scroller.clientWidth - 5]) {
          click(x);
          await until(
            () =>
              doc.activeElement !== content &&
              content.textContent === "Margin test",
            `Margin click at ${x} left source visible at width ${width}`,
          );
          const text = content
            .querySelector(".zmd-lp-strong")!
            .getBoundingClientRect();
          click(text.left + text.width / 2);
          await until(
            () =>
              doc.activeElement === content &&
              content.textContent === initialContent,
            "Clicking the text did not resume editing",
          );
        }
      }
      assert.equal((await markdown.read(itemID)).content, initialContent);
    } finally {
      await markdown.closeTab(tabID);
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await Zotero.Items.get(itemID).eraseTx();
    }
  });

  async function checkTablePaste(
    initialContent: string,
    table: string,
    checkRedo = false,
  ) {
    const win = Zotero.getMainWindow();
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const { itemID } = await markdown.create({ initialContent });
    const { tabID } = await markdown.openTab(itemID);
    try {
      const frame = await waitForEditor(
        ".zotero-markdown-editor-host .zmd-codemirror-iframe",
        ".cm-content",
      );
      const doc = frame.contentDocument!;
      const content = doc.querySelector<HTMLElement>(".cm-content")!;
      win.focus();
      frame.focus();
      content.focus();
      const paste = new win.ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
      });
      paste.clipboardData!.setData("text/plain", table);
      content.dispatchEvent(paste);
      await until(
        () => content.querySelector(".zmd-lp-table-last-row"),
        "paste did not render a table",
      );
      if (checkRedo) {
        for (const inputType of ["historyUndo", "historyRedo"]) {
          content.dispatchEvent(
            new win.InputEvent("beforeinput", {
              inputType,
              bubbles: true,
              cancelable: true,
            }),
          );
          await until(
            () =>
              !!content.querySelector(".zmd-lp-table-last-row") ===
              (inputType === "historyRedo"),
            inputType + " did not toggle the whole table",
          );
        }
      }
      doc.execCommand("insertText", false, "After");
      await until(
        () => content.lastElementChild?.textContent === "After",
        "typing after paste stayed in the table",
      );
      await markdown.flush(itemID);
      assert.equal((await markdown.read(itemID)).content, table + "\n\nAfter");
    } finally {
      await markdown.closeTab(tabID);
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await Zotero.Items.get(itemID).eraseTx();
    }
  }

  it("keeps typing after a pasted Markdown table outside the table", async function () {
    await checkTablePaste("", "| A | B |\n| --- | --- |\n| 1 | 2 |");
  });

  it("reuses a trailing line break and restores the paragraph on redo", async function () {
    await checkTablePaste("\n", "A | B\n--- | ---", true);
  });

  it("starts a paragraph below a final table and reserves + for adding rows", async function () {
    const win = Zotero.getMainWindow();
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const table = "A | B\n--- | ---\n1 | 2";
    const { itemID } = await markdown.create({ initialContent: table });
    const { tabID } = await markdown.openTab(itemID);
    try {
      const frame = await waitForEditor(
        ".zotero-markdown-editor-host .zmd-codemirror-iframe",
        ".zmd-lp-table-last-row",
      );
      const doc = frame.contentDocument!;
      const content = doc.querySelector<HTMLElement>(".cm-content")!;
      win.focus();
      frame.focus();
      const click = (x: number, y: number) => {
        const rect = frame.getBoundingClientRect();
        for (const type of ["mousedown", "mouseup"])
          win.windowUtils.sendMouseEvent(
            type,
            rect.left + x,
            rect.top + y,
            0,
            1,
            0,
          );
      };
      const row = content.querySelector(".zmd-lp-table-last-row")!;
      const cell = row
        .querySelector(".zmd-lp-table-cell")!
        .getBoundingClientRect();
      const x = cell.left + cell.width / 2;
      click(x, row.getBoundingClientRect().bottom + 40);
      await until(
        () =>
          doc.activeElement === content &&
          content.querySelectorAll(".cm-line").length === 5,
        "clicking the blank page below the table did not start a paragraph",
      );
      await markdown.flush(itemID);
      assert.equal((await markdown.read(itemID)).content, table + "\n\n");
      // Clicking directly under a cell used to trigger the full-width +.
      click(x, cell.bottom + 5);
      assert.lengthOf(content.querySelectorAll(".zmd-lp-table-row"), 2);
      const button = content
        .querySelector(".zmd-lp-table-edge-action.is-row")!
        .getBoundingClientRect();
      assert.isAtLeast(button.top, cell.bottom - 1);
      click(button.left + button.width / 2, button.top + button.height / 2);
      await until(
        () => content.querySelectorAll(".zmd-lp-table-row").length === 3,
        "the add-row button did not insert a row",
      );
      const last = content.querySelector(".zmd-lp-table-last-row")!;
      click(x, last.getBoundingClientRect().bottom + 5);
      await until(
        () => doc.activeElement === content,
        "editor did not regain focus",
      );
      doc.execCommand("insertText", false, "After");
      await until(
        () => content.lastElementChild?.textContent === "After",
        "clicking the separator put the text in a table cell",
      );
      await markdown.flush(itemID);
      assert.equal(
        (await markdown.read(itemID)).content,
        "| A | B |\n| --- | --- |\n| 1 | 2 |\n|  |  |\n\nAfter",
      );
    } finally {
      await markdown.closeTab(tabID);
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await Zotero.Items.get(itemID).eraseTx();
    }
  });

  it("opens only one native editor and follows Zotero notifications without storing note bodies", async function () {
    const win = Zotero.getMainWindow();
    const { canvas } = (Zotero as any).ScholarSketch.api;
    const parent = new Zotero.Item("book");
    parent.setField("title", "Sample source");
    await parent.saveTx();
    const notes = [new Zotero.Item("note"), new Zotero.Item("note")];
    const tabs = win.Zotero_Tabs;
    const host = () =>
      win.document.querySelector<any>(".zmd-native-note-editor");
    let tab: string | undefined;
    let boardID: number | undefined;
    try {
      for (const [index, note] of notes.entries()) {
        if (index === 0) note.parentID = parent.id;
        note.setNote(
          '<div data-schema-version="9"><p><strong>Native sample ' +
            index +
            "</strong></p></div>",
        );
        await note.saveTx();
      }
      const bytes = Uint8Array.from(
        win.atob(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        ),
        (c) => c.charCodeAt(0),
      );
      const image = await Zotero.Attachments.importEmbeddedImage({
        parentItemID: notes[0].id,
        blob: new win.Blob([bytes], { type: "image/png" }),
      });
      const pdf = new Zotero.Item("attachment");
      pdf.parentID = parent.id;
      pdf.attachmentLinkMode = Zotero.Attachments.LINK_MODE_LINKED_URL;
      pdf.attachmentContentType = "application/pdf";
      pdf.setField("url", "https://example.invalid/sample.pdf");
      await pdf.saveTx();
      const { html, citationItems } =
        Zotero.EditorInstanceUtilities.serializeAnnotations(
          [
            {
              attachmentItemID: pdf.id,
              id: "ABCD5678",
              type: "highlight",
              text: "Excerpt",
              color: "#ffd400",
              pageLabel: "7",
              position: { pageIndex: 6, rects: [[1, 2, 3, 4]] },
            },
          ],
          true,
        );
      notes[0]
        .setNote(`<div data-schema-version="9" data-citation-items="${encodeURIComponent(JSON.stringify(citationItems))}"><p><strong>Native sample 0</strong></p>
        ${html}
        <p><img data-attachment-key="${image.key}" width="32" height="32"></p></div>`);
      await notes[0].saveTx();
      notes[1].setNote(
        `<div data-schema-version="9"><p>Native sample 1</p><p><img data-attachment-key="${image.key}" alt="Unrelated image"></p></div>`,
      );
      await notes[1].saveTx();
      const file = await canvas.fromItems(notes.map((n) => n.id));
      assert.notInclude(JSON.stringify(file), "Native sample");
      const board = await canvas.create({ canvas: file });
      boardID = board.itemID;
      assert.isTrue((await canvas.open(boardID)).opened);
      await waitForEditor(".zmd-whiteboard-iframe", "[data-native-note]");
      const frame = win.document.querySelector<HTMLIFrameElement>(
        ".zmd-whiteboard-iframe",
      )!;
      tab = new URL(frame.src).searchParams.get("channel")!.split(":")[0];
      const doc = frame.contentDocument!;
      const cards = () =>
        Array.from(doc.querySelectorAll<HTMLElement>("[data-native-note]"));
      await until(
        () =>
          cards().length === 2 &&
          cards()[0].textContent?.includes("Native sample 0"),
        "preview missing",
      );
      const preview = cards()[0];
      assert.equal(
        preview.querySelector("strong")?.textContent,
        "Native sample 0",
      );
      assert.include(
        preview.querySelector("mark")?.textContent ?? "",
        "Excerpt",
      );
      assert.exists(preview.querySelector(".native-citation"));
      assert.notExists(
        preview.querySelector(
          "[data-annotation], [data-citation], [data-attachment-key]",
        ),
      );
      const thumbnail = preview.querySelector("img");
      assert.match(thumbnail?.src ?? "", /^data:image\/(png|webp);base64,/);
      await until(
        () => !!thumbnail?.naturalWidth,
        "embedded thumbnail failed to load",
      );
      await until(
        () => cards()[1]?.querySelector(".native-image-placeholder"),
        "missing placeholder for unrelated attachment",
      );
      assert.notExists(cards()[1].querySelector("img"));
      const open = (i: number) =>
        cards()[i].dispatchEvent(
          new win.MouseEvent("dblclick", {
            bubbles: true,
            clientX: cards()[i].getBoundingClientRect().left + 30,
            clientY: cards()[i].getBoundingClientRect().top + 30,
          }),
        );
      open(0);
      await until(
        () => host()?.getCurrentInstance?.(),
        "native editor missing",
      );
      await host().getCurrentInstance()._initPromise;
      assert.equal(host().item.id, notes[0].id);
      assert.equal(host().mode, "edit");
      const panel = host().closest(".zmd-board-note-panel");
      assert.equal(panel.parentElement, frame.parentElement);
      assert.isAtLeast(
        panel.getBoundingClientRect().left,
        frame.getBoundingClientRect().right - 1,
      );
      const card = cards()[0].closest<HTMLElement>(".react-flow__node")!;
      const originalStyle = card.style.cssText;
      const width = host().getBoundingClientRect().width;
      assert.isAbove(width, 80);
      card.style.transform += " translate(11px, 8px) scale(0.8)";
      card.style.width = "320px";
      doc.querySelector<HTMLElement>(".react-flow__pane")?.click();
      await Zotero.Promise.delay(100);
      assert.equal(host().getBoundingClientRect().width, width);
      card.style.cssText = originalStyle;
      const editorDoc = host().querySelector("iframe").contentDocument;
      const body = editorDoc.querySelector(".ProseMirror");
      assert.exists(body?.querySelector("strong"));
      body.focus();
      editorDoc
        .getSelection()
        .collapse(body.querySelector("strong").firstChild, 0);
      editorDoc.execCommand("insertText", false, "Written in Zotero editor");
      // Let the native editor save without an explicit request from the board.
      await until(
        () =>
          notes[0].getNote().includes("Written in Zotero editor") &&
          cards()[0].textContent?.includes("Written in Zotero editor"),
        "native save not reflected",
      );
      const richHTML = notes[0].getNote();
      assert.include(richHTML, 'data-attachment-key="' + image.key + '"');
      assert.include(richHTML, "data-citation=");
      assert.include(richHTML, "data-citation-items=");
      assert.include(richHTML, "data-annotation=");
      assert.include(decodeURIComponent(richHTML), "ABCD5678");
      assert.include(richHTML, "<strong>");
      open(1);
      await until(
        () =>
          host()?.item?.id === notes[1].id && host()?.getCurrentInstance?.(),
        "second editor missing",
      );
      await host().getCurrentInstance()._initPromise;
      assert.lengthOf(
        win.document.querySelectorAll(".zmd-native-note-editor"),
        1,
      );
      notes[1].setNote(
        '<div data-schema-version="9"><p>Incoming edit</p></div>',
      );
      await notes[1].saveTx();
      await until(
        () =>
          host()
            .querySelector("iframe")
            .contentDocument.querySelector(".ProseMirror")
            ?.textContent.includes("Incoming edit") &&
          cards()[1].textContent?.includes("Incoming edit"),
        "live editor missed external change",
      );
      notes[0].setNote(
        '<div data-schema-version="9"><h2>External change</h2></div>',
      );
      await notes[0].saveTx();
      await until(
        () => cards()[0].querySelector("h2")?.textContent === "External change",
        "external save not reflected",
      );
      assert.notInclude(
        JSON.stringify((await canvas.read(boardID)).canvas),
        "External change",
      );
      const inner = host().querySelector("iframe").contentWindow;
      const lastBody = inner.document.querySelector(".ProseMirror");
      lastBody.focus();
      inner.getSelection().collapse(lastBody.querySelector("p").firstChild, 0);
      inner.document.execCommand("insertText", false, "Last edit ");
      await Zotero.Promise.delay(30);
      inner.document.dispatchEvent(
        new inner.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await until(() => !host(), "escape did not close editor");
      await until(
        () => notes[1].getNote().includes("Last edit Incoming edit"),
        "closing lost the last edit",
      );
    } finally {
      if (tab) await tabs.close(tab);
      if (boardID) await Zotero.Items.get(boardID).eraseTx();
      for (const note of notes) if (note.id) await note.eraseTx();
      await parent.eraseTx();
    }
    assert.notExists(host());
  });

  it("converts text in place and keeps the legacy copy separate from the live note", async function () {
    const win = Zotero.getMainWindow();
    const { canvas } = (Zotero as any).ScholarSketch.api;
    const original = new Zotero.Item("note");
    original.setNote(`<div data-schema-version="9"><h1>From Zotero</h1>
      <blockquote><p><em>Evidence</em></p></blockquote>
      <ul><li><p>First result <code>n = 42</code></p></li></ul>
      <p><span class="math">$x^2$</span> <a href="https://example.invalid/">Reference</a></p>
      <p><img alt="Remote figure" src="https://example.invalid/image.png" onerror="alert(1)"></p></div>`);
    await original.saveTx();
    let tab: string | undefined;
    let boardID: number | undefined;
    let converted: Zotero.Item | undefined;
    try {
      const file = await canvas.fromItems([original.id]);
      const legacy = file.nodes[0];
      legacy.text = legacy.bamboo.node.content = "Old local draft";
      const geometry = { x: 0, y: 245, width: 280, height: 130 };
      file.nodes.push({
        id: "sample-text",
        type: "text",
        text: "<tag> & second\nline",
        ...geometry,
      });
      file.edges.push({
        id: "connection",
        fromNode: "sample-text",
        toNode: file.nodes[0].id,
      });
      const board = await canvas.create({ canvas: file });
      boardID = board.itemID;
      await canvas.open(boardID);
      await waitForEditor(".zmd-whiteboard-iframe", "[data-native-note]");
      const frame = win.document.querySelector<HTMLIFrameElement>(
        ".zmd-whiteboard-iframe",
      )!;
      tab = new URL(frame.src).searchParams.get("channel")!.split(":")[0];
      const doc = frame.contentDocument!;
      await until(
        () =>
          doc
            .querySelector("[data-native-note]")
            ?.textContent?.includes("From Zotero"),
        "live preview unavailable",
      );
      const preview = doc.querySelector("[data-native-note]")!;
      assert.equal(preview.querySelector("h1")?.textContent, "From Zotero");
      assert.equal(
        preview.querySelector("blockquote em")?.textContent,
        "Evidence",
      );
      assert.equal(preview.querySelector("ul li code")?.textContent, "n = 42");
      assert.exists(preview.querySelector("math"));
      assert.notExists(preview.querySelector("[src], [href], [onerror]"));
      assert.include(
        doc.querySelector("[data-native-note] details")?.textContent ?? "",
        "Old local draft",
      );
      original.setNote("<p><em>" + "x".repeat(8500) + "</em>End</p>");
      await original.saveTx();
      await until(
        () => preview.querySelector("em")?.textContent?.startsWith("xxx"),
        "long preview missing",
      );
      assert.isBelow(preview.querySelector("em")!.textContent!.length, 8000);
      assert.include(preview.textContent ?? "", "…");
      assert.include(original.getNote(), "End");
      await checkNoteScrollbar(preview);
      const textCard = doc.querySelector<HTMLElement>(
        '.react-flow__node[data-id="sample-text"]',
      )!;
      textCard.dispatchEvent(
        new win.MouseEvent("contextmenu", {
          bubbles: true,
          clientX: 100,
          clientY: 100,
        }),
      );
      const convert = () =>
        Array.from(
          doc.querySelectorAll<HTMLButtonElement>(
            ".zmd-board-context-menu button",
          ),
        ).find((b) => b.textContent?.includes("Zotero"));
      await until(convert, "no conversion action");
      convert()!.click();
      await until(
        () =>
          textCard
            .querySelector("[data-native-note]")
            ?.textContent?.includes("<tag>"),
        "conversion failed",
      );
      let saved = (await canvas.read(boardID)).canvas;
      for (
        let i = 0;
        i < 50 &&
        !saved.nodes.find((n: any) => n.id === "sample-text").bamboo.node
          .source;
        i++
      ) {
        await Zotero.Promise.delay(50);
        saved = (await canvas.read(boardID)).canvas;
      }
      assert.include(JSON.stringify(saved), "Old local draft");
      assert.notInclude(JSON.stringify(saved), "From Zotero");
      assert.notInclude(original.getNote(), "Old local draft");
      const linked = saved.nodes.find((n: any) => n.id === "sample-text");
      assert.isEmpty(linked.text);
      for (const [key, value] of Object.entries(geometry))
        assert.equal(linked[key], value);
      assert.equal(saved.edges[0].fromNode, linked.id);
      assert.equal(saved.edges[0].toNode, file.nodes[0].id);
      converted =
        Zotero.Items.getByLibraryAndKey(
          Zotero.Libraries.userLibraryID,
          linked.bamboo.node.source.noteKey,
        ) || undefined;
      assert.include(converted?.getNote() ?? "", "&lt;tag&gt; &amp; second");
    } finally {
      if (tab) await win.Zotero_Tabs.close(tab);
      if (boardID) await Zotero.Items.get(boardID).eraseTx();
      if (converted) await converted.eraseTx();
      await original.eraseTx();
    }
  });

  it("saves and opens Markdown and JSON Canvas attachments in the test library", async function () {
    const { markdown, canvas } = (Zotero as any).ScholarSketch.api;
    const created: number[] = [];
    try {
      const note = await markdown.create({
        initialContent:
          "# Integration test\n\n**Hello**" + "\n\nLine".repeat(60),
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
      const native = new Zotero.Item("note");
      native.setNote("<p>Switch target</p>");
      await native.saveTx();
      created.push(native.id);
      const file = await canvas.fromItems([note.itemID, native.id]);
      file.nodes[0].height = 240;
      const board = await canvas.create({ canvas: file });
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
        // A sidebar can retain another board after its tab closes.
        const frame = await waitForEditor(
          `.zmd-whiteboard-iframe[src*="channel=${boardTab}"]`,
          ".zmd-board-note-preview",
        );
        const preview = frame.contentDocument!.querySelector<HTMLElement>(
          ".zmd-board-note-preview",
        )!;
        await checkNoteScrollbar(preview);
        const win = Zotero.getMainWindow();
        const bounds = preview.getBoundingClientRect();
        preview.dispatchEvent(
          new win.MouseEvent("dblclick", {
            bubbles: true,
            clientX: bounds.left + 24,
            clientY: bounds.top + 18,
          }),
        );
        const root = frame.parentElement!;
        const panel = () =>
          root.querySelector<HTMLElement>(".zmd-board-note-panel");
        const editor = () =>
          panel()?.querySelector<HTMLIFrameElement>(".zmd-codemirror-iframe")
            ?.contentDocument;
        await until(
          () =>
            editor()
              ?.querySelector(".cm-content")
              ?.textContent?.includes("Hello"),
          "Markdown panel missing",
        );
        const contentDOM = editor()!.querySelector<HTMLElement>(".cm-content")!;
        contentDOM.focus();
        editor()!
          .getSelection()!
          .collapse(contentDOM.querySelector(".cm-line")!, 0);
        editor()!.execCommand("insertText", false, "Panel edit ");
        await until(
          () => contentDOM.textContent?.includes("Panel edit"),
          "CodeMirror did not receive input",
        );
        const target =
          frame.contentDocument!.querySelector<HTMLElement>(
            "[data-native-note]",
          )!;
        const rect = target.getBoundingClientRect();
        target.dispatchEvent(
          new win.MouseEvent("dblclick", {
            bubbles: true,
            clientX: rect.left + 24,
            clientY: rect.top + 18,
          }),
        );
        await until(
          () =>
            panel()
              ?.querySelector<any>(".zmd-native-note-editor")
              ?.getCurrentInstance?.(),
          "Markdown to Zotero switch failed",
        );
        assert.lengthOf(root.querySelectorAll(".zmd-board-note-panel"), 1);
        assert.notExists(editor());
        await until(
          () => preview.textContent?.includes("Panel edit"),
          "Markdown preview did not refresh",
        );
        assert.include(
          (await markdown.read(note.itemID)).content,
          "Panel edit",
        );
        frame
          .contentDocument!.querySelector<HTMLButtonElement>(
            ".zmd-board-note-edit-start",
          )!
          .click();
        await until(
          () =>
            editor()
              ?.querySelector(".cm-content")
              ?.textContent?.includes("Panel edit"),
          "Edit note did not reopen the saved Markdown",
        );
        assert.notExists(root.querySelector(".zmd-native-note-editor"));
        panel()!.querySelector<HTMLButtonElement>("header button")!.click();
        await until(() => !panel(), "Markdown panel did not close");
      } finally {
        await tabs.close(boardTab);
      }
    } finally {
      for (const id of created) await Zotero.Items.get(id).eraseTx();
    }
  });

  it("edits canvas text in the Markdown side panel without replacing the card", async function () {
    const win = Zotero.getMainWindow();
    const { canvas } = (Zotero as any).ScholarSketch.api;
    const file = await canvas.fromItems([]);
    const geometry = { x: 32, y: 42, width: 286, height: 131 };
    file.nodes.push(
      { id: "draft", type: "text", text: "First\nsecond", ...geometry },
      { id: "other", type: "text", text: "Other", ...geometry, y: 210 },
    );
    file.edges.push({ id: "connected", fromNode: "draft", toNode: "other" });
    const board = await canvas.create({ canvas: file });
    let tab: string | undefined;
    try {
      await canvas.open(board.itemID);
      tab = win.Zotero_Tabs.selectedID;
      const frame = await waitForEditor(
        '.zmd-whiteboard-iframe[src*="channel=' + tab + '"]',
        '.react-flow__node[data-id="draft"]',
      );
      const doc = frame.contentDocument!;
      const panel = () =>
        frame.parentElement!.querySelector<HTMLElement>(
          ".zmd-board-note-panel",
        );
      const editor = () =>
        panel()?.querySelector<HTMLIFrameElement>(".zmd-codemirror-iframe")
          ?.contentDocument;
      const card = (id: string) =>
        doc.querySelector<HTMLElement>(
          '.react-flow__node[data-id="' + id + '"]',
        )!;
      const open = (id: string) => {
        const rect = card(id).getBoundingClientRect();
        card(id).dispatchEvent(
          new win.MouseEvent("dblclick", {
            bubbles: true,
            clientX: rect.left + 24,
            clientY: rect.top + 26,
          }),
        );
      };
      open("draft");
      await until(
        () =>
          editor()
            ?.querySelector(".cm-content")
            ?.textContent?.includes("First"),
        "text editor missing",
      );
      assert.notExists(doc.querySelector(".zmd-board-in-shape-edit"));
      assert.exists(panel()?.querySelector('[data-action="bold"]'));
      const cm = editor()!;
      cm.querySelector<HTMLElement>(".cm-content")!.focus();
      cm.getSelection()!.collapse(cm.querySelector(".cm-line")!, 0);
      cm.execCommand("insertText", false, "**Edited** ");
      await until(
        () => card("draft").textContent?.includes("Edited"),
        "text change did not reach card",
      );
      cm.execCommand("insertText", false, "again ");
      open("other");
      await until(
        () =>
          editor()
            ?.querySelector(".cm-content")
            ?.textContent?.includes("Other"),
        "text switch failed",
      );
      assert.lengthOf(
        frame.parentElement!.querySelectorAll(".zmd-board-note-panel"),
        1,
      );
      panel()!.querySelector<HTMLButtonElement>("header button")!.click();
      await until(() => !panel(), "panel did not close");
      const updated = "**Edited** again First\nsecond";
      assert.include(card("draft").textContent ?? "", updated);
      open("draft");
      await until(
        () =>
          editor()
            ?.querySelector(".cm-content")
            ?.textContent?.includes("Edited"),
        "text did not reopen",
      );
      const history = doc.querySelectorAll<HTMLButtonElement>(
        ".zmd-board-history-tools button",
      );
      history[0].click();
      await until(
        () => !card("draft").textContent?.includes("Edited"),
        "undo did not restore text",
      );
      await until(() => !panel(), "stale draft survived board undo");
      history[1].click();
      await until(
        () => card("draft").textContent?.includes("Edited"),
        "redo failed",
      );
      let saved;
      for (let i = 0; i < 60; i++) {
        saved = (await canvas.read(board.itemID)).canvas;
        if (
          saved.nodes.find((node: any) => node.id === "draft")?.text === updated
        )
          break;
        await Zotero.Promise.delay(100);
      }
      const result = saved.nodes.find((node: any) => node.id === "draft");
      assert.equal(result.text, updated);
      assert.notExists(result.bamboo?.node?.source);
      for (const [key, value] of Object.entries(geometry))
        assert.equal(result[key], value);
      assert.equal(saved.edges[0].fromNode, "draft");
      assert.equal(saved.edges[0].toNode, "other");
    } finally {
      if (tab) await win.Zotero_Tabs.close(tab);
      await Zotero.Items.get(board.itemID).eraseTx();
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

  it("creates, edits and removes a Markdown card and reveals the exact block", async function () {
    const win = Zotero.getMainWindow();
    const { markdown } = (Zotero as any).ScholarSketch.api;
    const initialContent =
      "Question?\n- Answer\n\nUnrelated notes.\n\n<!-- card:second -->\nQuestion?\n- Answer\n<!-- /card -->";
    const { itemID } = await markdown.create({ initialContent });
    const { tabID } = await markdown.openTab(itemID);
    try {
      const frame = await waitForEditor(
        ".zotero-markdown-editor-host .zmd-codemirror-iframe",
        ".cm-content",
      );
      const doc = frame.contentDocument!;
      const content = doc.querySelector<HTMLElement>(".cm-content")!;
      const buttons = () =>
        content.querySelectorAll<HTMLButtonElement>(".zmd-anki-card");
      const checkIcon = (button: HTMLButtonElement) => {
        const icon = button.querySelector<HTMLElement>('[aria-hidden="true"]')!;
        const view = icon.ownerDocument.defaultView!;
        const style = view.getComputedStyle(icon);
        assert.isAbove(icon.clientWidth, 0);
        assert.equal(
          style.backgroundColor,
          view.getComputedStyle(button).color,
        );
        assert.include(
          style.maskImage,
          `chrome://${config.addonRef}/content/icons/anki.png`,
        );
      };
      const input = () =>
        doc.querySelector<HTMLInputElement>("dialog.zmd-anki-dialog input");
      const submit = () =>
        doc
          .querySelector<HTMLButtonElement>(
            "dialog.zmd-anki-dialog button[type=submit]",
          )!
          .click();
      await until(() => buttons().length === 1, "missing live card icon");
      checkIcon(buttons()[0]);
      win.focus();
      frame.focus();
      content.focus();
      content.dispatchEvent(
        new win.KeyboardEvent("keydown", {
          key: "K",
          code: "KeyK",
          keyCode: 75,
          shiftKey: true,
          ctrlKey: !Zotero.isMac,
          metaKey: Zotero.isMac,
          bubbles: true,
          cancelable: true,
        }),
      );
      await until(input, "shortcut did not open the card dialog");
      assert.equal(doc.activeElement, input());
      const heading = () =>
        doc.getElementById("anki-dialog-passage")?.textContent;
      assert.equal(heading(), "Passage");
      assert.equal(
        doc.querySelector(".zmd-anki-passage")!.textContent,
        "Question?\n- Answer",
      );
      submit();
      await until(
        () => !input() && buttons().length === 2,
        "card was not created",
      );
      assert.notInclude(content.textContent!, "<!--");
      await markdown.flush(itemID);
      const item = Zotero.Items.get(itemID);
      assert.isTrue(item.hasTag("card"));
      const saved = (await markdown.read(itemID)).content;
      assert.match(
        saved,
        /^<!-- card:[a-z0-9-]+ -->\nQuestion\?\n- Answer\n<!-- \/card -->\n\nUnrelated/,
      );
      const manager = (Zotero as any).MyUtil.data.syncManager;
      const { cards } = await manager.collector.collectAllCards(0);
      const pair = cards.filter((card: any) => card.itemKey === item.key);
      assert.lengthOf(pair, 2);
      const fields = await manager.ankiConnector.formatCard(pair[1]);
      assert.include(fields.text, "{{c1::");
      assert.include(fields.text, "<li>Answer</li>");
      const link = await manager.ankiConnector.getZoteroLink(
        item.key,
        String(itemID),
        pair[1].blockId,
      );
      const url = `zotero://open/library/items/${item.key}?block=card-second`;
      assert.include(link, url);
      assert.equal(
        await (Zotero as any).MyUtil.api.passages.open(url, win),
        "matched",
      );
      await until(
        () => content.querySelector(".zmd-passage-flash"),
        "passage was not highlighted",
      );
      const flash = content.querySelector(".zmd-passage-flash")!;
      assert.isTrue(!!(buttons()[1].compareDocumentPosition(flash) & 4));
      buttons()[0].click();
      await until(input, "icon did not open the card dialog");
      input()!.value = 'Why "this" answer?';
      input()!.dispatchEvent(new win.Event("input", { bubbles: true }));
      assert.equal(heading(), "Answer");
      submit();
      await until(
        () => !input() && buttons()[0].title === 'Why "this" answer?',
        "question did not change",
      );
      buttons()[0].click();
      await until(input, "could not reopen the card");
      assert.equal(heading(), "Answer");
      doc.querySelector<HTMLButtonElement>(".zmd-anki-close")!.click();
      await until(() => !input(), "close did not dismiss the card dialog");
      assert.lengthOf(buttons(), 2);
      buttons()[0].click();
      await until(input, "could not reopen after closing");
      doc.querySelector<HTMLButtonElement>(".zmd-anki-remove")!.click();
      await until(() => buttons().length === 1, "card was not removed");
      await markdown.flush(itemID);
      assert.equal((await markdown.read(itemID)).content, initialContent);

      // Use the selection popup for a partial paragraph with a stored question.
      const line = Array.from(content.querySelectorAll(".cm-line")).find(
        (node) => node.textContent === "Unrelated notes.",
      )!;
      const text = line.firstChild!;
      doc.getSelection()!.setBaseAndExtent(text, 0, text, 9);
      await Zotero.Promise.delay(100);
      content.dispatchEvent(
        new win.KeyboardEvent("keyup", {
          key: "ArrowRight",
          shiftKey: true,
          bubbles: true,
        }),
      );
      const make = () =>
        Array.from(
          win.document.querySelectorAll<HTMLButtonElement>(".zmd-make-card"),
        ).find((button) => button.clientWidth > 0);
      await until(make, "selection popup missing the Anki action");
      checkIcon(make()!);
      make()!.click();
      await until(input, "selection did not open the card dialog");
      input()!.value = "Which word?";
      submit();
      await until(
        () => !input() && buttons().length === 2,
        "selection card was not created",
      );
      await markdown.flush(itemID);
      const selected = (
        await manager.collector.collectAllCards(Date.now())
      ).cards.find(
        (card: any) =>
          card.itemKey === item.key && card.question === "Which word?",
      );
      assert.equal(selected?.answer, "Unrelated");
    } finally {
      await markdown.closeTab(tabID);
      await Zotero.DB.executeTransaction(() => markdown.trash(itemID));
      await Zotero.Items.get(itemID).eraseTx();
    }
  });
});
