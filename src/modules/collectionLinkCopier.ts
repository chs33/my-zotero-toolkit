import { buildMarkdownLink } from "./markdownLink";

type SupportedLibraryType = "user" | "group";

type Zotero10Pane = _ZoteroTypes.ZoteroPane & {
  getSelectedCollections?: () => Zotero.Collection[];
};

interface CollectionTreeRegistration {
  element: Element;
  handler: (event: Event) => void;
}

export function buildCollectionSelectURL(
  collectionKey: string,
  libraryType: SupportedLibraryType,
  libraryTypeID: number,
): string {
  const libraryPath =
    libraryType === "user" ? "library" : `groups/${libraryTypeID}`;
  return `zotero://select/${libraryPath}/collections/${collectionKey}`;
}

/**
 * Copies Markdown links with Zotero select URLs when Copy is pressed while the
 * collections tree has focus. The listener is scoped to the tree so native
 * copy behavior in item lists, notes, and text fields remains unchanged.
 */
export class CollectionLinkCopier {
  private registrations = new Map<
    _ZoteroTypes.MainWindow,
    CollectionTreeRegistration
  >();

  register(win: _ZoteroTypes.MainWindow): void {
    this.unregister(win);

    const collectionTree = win.document.getElementById(
      "zotero-collections-tree",
    );
    if (!collectionTree) {
      ztoolkit.log(
        "[CollectionLinkCopier] Could not find the collections tree",
      );
      return;
    }

    const handler = (event: Event) => {
      this.handleKeyDown(win, event as KeyboardEvent);
    };
    collectionTree.addEventListener("keydown", handler);
    this.registrations.set(win, { element: collectionTree, handler });
    ztoolkit.log("[CollectionLinkCopier] Collection copy shortcut registered");
  }

  unregister(win: _ZoteroTypes.MainWindow): void {
    const registration = this.registrations.get(win);
    if (!registration) {
      return;
    }

    registration.element.removeEventListener("keydown", registration.handler);
    this.registrations.delete(win);
  }

  unregisterAll(): void {
    for (const win of Array.from(this.registrations.keys())) {
      this.unregister(win);
    }
  }

  private handleKeyDown(
    win: _ZoteroTypes.MainWindow,
    event: KeyboardEvent,
  ): void {
    if (!this.isCopyShortcut(event)) {
      return;
    }

    const collections = this.getSelectedCollections(win.ZoteroPane);
    if (!collections.length) {
      return;
    }

    try {
      const links = collections.map((collection) => {
        const url = this.getCollectionSelectURL(collection);
        return buildMarkdownLink(collection.name, url);
      });
      new ztoolkit.Clipboard().addText(links.join("\n"), "text/unicode").copy();

      event.preventDefault();
      event.stopPropagation();
      ztoolkit.log(
        `[CollectionLinkCopier] Copied ${links.length} collection Markdown link(s)`,
      );
    } catch (error) {
      ztoolkit.log(
        `[CollectionLinkCopier] Failed to copy collection URL: ${error}`,
      );
    }
  }

  private isCopyShortcut(event: KeyboardEvent): boolean {
    if (event.key.toLowerCase() !== "c" || event.shiftKey || event.altKey) {
      return false;
    }

    return Zotero.isMac
      ? event.metaKey && !event.ctrlKey
      : event.ctrlKey && !event.metaKey;
  }

  private getSelectedCollections(pane: Zotero10Pane): Zotero.Collection[] {
    // Zotero 10 supports multi-selection and removed the singular getter.
    if (typeof pane.getSelectedCollections === "function") {
      return pane.getSelectedCollections();
    }

    // Keep the existing Zotero 7–9 compatibility declared by the manifest.
    const collection = pane.getSelectedCollection();
    return collection ? [collection] : [];
  }

  private getCollectionSelectURL(collection: Zotero.Collection): string {
    const library = Zotero.Libraries.get(collection.libraryID);
    if (!library || !["user", "group"].includes(library.libraryType)) {
      throw new Error(`Unsupported library for collection ${collection.key}`);
    }

    return buildCollectionSelectURL(
      collection.key,
      library.libraryType as SupportedLibraryType,
      library.libraryTypeID,
    );
  }
}
