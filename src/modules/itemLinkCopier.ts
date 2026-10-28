import { buildMarkdownLink } from "./markdownLink";

type SupportedLibraryType = "user" | "group";

interface ItemTreeRegistration {
  element: Element;
  handler: (event: Event) => void;
}

export function buildItemSelectURL(
  itemKey: string,
  libraryType: SupportedLibraryType,
  libraryTypeID: number,
): string {
  const libraryPath =
    libraryType === "user" ? "library" : `groups/${libraryTypeID}`;
  return `zotero://select/${libraryPath}/items/${itemKey}`;
}

/**
 * Copies Markdown links with Zotero select URLs when Copy is pressed while the
 * items tree has focus. The listener is scoped to the tree so native copy
 * behavior in notes and text fields remains unchanged.
 */
export class ItemLinkCopier {
  private registrations = new Map<
    _ZoteroTypes.MainWindow,
    ItemTreeRegistration
  >();

  register(win: _ZoteroTypes.MainWindow): void {
    this.unregister(win);

    const itemTree = win.document.getElementById("zotero-items-tree");
    if (!itemTree) {
      ztoolkit.log("[ItemLinkCopier] Could not find the items tree");
      return;
    }

    const handler = (event: Event) => {
      this.handleKeyDown(win, event as KeyboardEvent);
    };
    itemTree.addEventListener("keydown", handler);
    this.registrations.set(win, { element: itemTree, handler });
    ztoolkit.log("[ItemLinkCopier] Item copy shortcut registered");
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

    const items = win.ZoteroPane.getSelectedItems();
    if (!items.length) {
      return;
    }

    try {
      const links = items.map((item) => {
        const url = this.getItemSelectURL(item);
        return buildMarkdownLink(item.getDisplayTitle(), url);
      });
      new ztoolkit.Clipboard().addText(links.join("\n"), "text/unicode").copy();

      event.preventDefault();
      event.stopPropagation();
      ztoolkit.log(
        `[ItemLinkCopier] Copied ${links.length} item Markdown link(s)`,
      );
    } catch (error) {
      ztoolkit.log(`[ItemLinkCopier] Failed to copy item URL: ${error}`);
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

  private getItemSelectURL(item: Zotero.Item): string {
    const library = Zotero.Libraries.get(item.libraryID);
    if (!library || !["user", "group"].includes(library.libraryType)) {
      throw new Error(`Unsupported library for item ${item.key}`);
    }

    return buildItemSelectURL(
      item.key,
      library.libraryType as SupportedLibraryType,
      library.libraryTypeID,
    );
  }
}
