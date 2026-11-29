import { assert } from "chai";

// Opt in locally: this uses a read-only query against an existing Logseq graph.
// Zotero collections below are created only in the scaffold's isolated test DB.
describe("Logseq DB live smoke", function () {
  this.timeout(25000);

  before(function () {
    if (Services.env.get("MYUTIL_LOGSEQ_SMOKE") !== "1") this.skip();
  });

  it("shows a real Logseq page in the native collection pane after a rename", async function () {
    const win = Zotero.getMainWindow();
    const collection = new Zotero.Collection();
    collection.libraryID = Zotero.Libraries.userLibraryID;
    collection.key = "93XKKYU6";
    await collection.loadPrimaryData();
    collection.name = "A different collection name";
    await collection.saveTx();
    try {
      const pane = win.ZoteroPane as any;
      await pane.collectionsView.selectCollection(collection.id);
      const deadline = Date.now() + 20000;
      let link: HTMLAnchorElement | null = null;
      while (Date.now() < deadline) {
        link = win.document.querySelector(
          ".myutil-logseq-pages a",
        ) as HTMLAnchorElement | null;
        if (link) break;
        await Zotero.Promise.delay(100);
      }
      const root = win.document.querySelector(".myutil-logseq-pages");
      assert.isNotNull(link, root?.textContent || "No Logseq panel rendered");
      assert.equal(link!.textContent, "research dag");
      assert.include(
        link!.href,
        "block-id=6ae5805a-c323-4deb-b88d-32913b8c4c08",
      );
      collection.name = "Renamed again";
      await collection.saveTx();
      await Zotero.Promise.delay(300);
      assert.equal(
        win.document.querySelector(".myutil-logseq-pages a")?.textContent,
        "research dag",
      );

      // Save a screenshot of the isolated Zotero test window for visual QA.
      const canvas = win.document.createElementNS(
        "http://www.w3.org/1999/xhtml",
        "canvas",
      ) as HTMLCanvasElement;
      canvas.width = win.innerWidth;
      canvas.height = win.innerHeight;
      (canvas.getContext("2d") as any).drawWindow(
        win,
        0,
        0,
        canvas.width,
        canvas.height,
        "white",
      );
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((value) => resolve(value!), "image/png"),
      );
      await IOUtils.write(
        "/tmp/myutil-logseq-panel.png",
        new Uint8Array(await blob.arrayBuffer()),
      );
    } finally {
      await collection.eraseTx();
    }
  });
});
