import { assert } from "chai";
import { config } from "../package.json";
import {
  LogseqCollectionPanel,
  LogseqLinkSource,
} from "../src/modules/logseqCollectionPanel";
import { LogseqCollectionLink } from "../src/modules/logseqCollectionLinks";
import { getPref, setPref } from "../src/utils/prefs";

describe("Logseq collection panel", function () {
  let manager: LogseqCollectionPanel;
  let doc: Document;
  let pane: any;
  let resolveLinks: (links: LogseqCollectionLink[]) => void;
  let rejectLinks: (error: Error) => void;
  let savedEnabled: boolean;
  let savedAddon: unknown;
  let savedToolkit: unknown;
  let calls: number;
  const globals = globalThis as any;

  beforeEach(function () {
    savedEnabled = getPref("logseqEnabled");
    setPref("logseqEnabled", true);
    savedAddon = globals.addon;
    savedToolkit = globals.ztoolkit;
    globals.addon = Zotero[config.addonInstance];
    globals.ztoolkit = globals.addon.data.ztoolkit;
    doc =
      Zotero.getMainWindow().document.implementation.createHTMLDocument(
        "Logseq panel test",
      );
    pane = doc.createElement("div");
    pane.mode = "message";
    pane.data = [];
    pane.collectionTreeRows = [
      {
        isCollection: () => true,
        ref: {
          libraryID: Zotero.Libraries.userLibraryID,
          key: "93XKKYU6",
        },
      },
    ];
    const box = doc.createElement("div");
    box.id = "zotero-item-pane-message-box";
    pane.append(box);
    doc.body.append(pane);
    const prototype = {
      render(this: HTMLElement) {
        this.querySelector("#zotero-item-pane-message-box")!.textContent =
          "10 items in this view";
        return false;
      },
    };
    pane.render = () => prototype.render.call(pane);
    calls = 0;
    const source: LogseqLinkSource = {
      getLinks: () => {
        calls++;
        return new Promise((resolve, reject) => {
          resolveLinks = resolve;
          rejectLinks = reject;
        });
      },
      shutdown: () => {},
    };
    manager = new LogseqCollectionPanel(source);
    manager.register({
      document: doc,
      customElements: { get: () => ({ prototype }) },
    } as unknown as _ZoteroTypes.MainWindow);
  });

  afterEach(function () {
    manager.shutdown();
    setPref("logseqEnabled", savedEnabled);
    globals.addon = savedAddon;
    globals.ztoolkit = savedToolkit;
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const links: LogseqCollectionLink[] = [
    {
      page: {
        title: "A linked page",
        uuid: "6ae5805a-c323-4deb-b88d-32913b8c4c08",
      },
      url: "zotero://select/library/collections/93XKKYU6",
    },
  ];

  it("preserves the item count and reattaches after native message rerenders", async function () {
    pane.render();
    resolveLinks(links);
    await settle();
    assert.include(doc.body.textContent!, "10 items in this view");
    assert.equal(doc.querySelector("a")?.textContent, "A linked page");
    pane.render();
    assert.equal(doc.querySelectorAll(".myutil-logseq-pages").length, 1);
    assert.equal(doc.querySelector("a")?.textContent, "A linked page");
    assert.equal(calls, 1);
  });

  it("discards a previous collection's response after selection changes", async function () {
    pane.render();
    const resolveFirst = resolveLinks;
    pane.collectionTreeRows[0].ref.key = "99AYQYC8";
    pane.render();
    resolveFirst(links);
    await settle();
    assert.isNull(doc.querySelector("a"));
    resolveLinks([]);
    await settle();
    assert.include(doc.body.textContent!, "No Logseq pages");
  });

  it("hides collection results when selecting an item or a non-collection row", async function () {
    pane.render();
    resolveLinks(links);
    await settle();
    pane.data = [{}];
    pane.mode = "item";
    pane.render();
    assert.isNull(doc.querySelector(".myutil-logseq-pages"));
    pane.data = [];
    pane.mode = "message";
    pane.collectionTreeRows = [{ isCollection: () => false }];
    pane.render();
    assert.isNull(doc.querySelector(".myutil-logseq-pages"));
  });

  it("cleans up and ignores pending results when shutting down", async function () {
    pane.render();
    manager.shutdown();
    resolveLinks(links);
    await settle();
    assert.isNull(doc.querySelector(".myutil-logseq-pages"));
    pane.render();
    assert.equal(calls, 1);
  });

  it("allows retrying a failed query with Refresh", async function () {
    pane.render();
    rejectLinks(new Error("CLI unavailable"));
    await settle();
    assert.include(doc.body.textContent!, "Could not load Logseq pages");
    const refresh = doc.querySelector("button") as HTMLButtonElement;
    assert.isFalse(refresh.disabled);
    refresh.click();
    assert.equal(calls, 2);
    resolveLinks(links);
    await settle();
    assert.equal(doc.querySelector("a")?.textContent, "A linked page");
  });
});
