import { config } from "../../package.json";
import {
  formatOf,
  type Format,
} from "../../vendor/zotero-passages/zotero/links";
import { getString } from "../utils/locale";

// One local preference per parent. Item keys are unique within a library.
function preference(parent: Zotero.Item) {
  return `${config.prefsPrefix}.defaultAttachment.${parent.libraryID}.${parent.key}`;
}

const priority: Record<Format, number> = { pdf: 0, epub: 1, html: 2, md: 3 };

function filePriority(file: Zotero.Item) {
  const format = formatOf(file);
  if (format) return priority[format];

  // Linked files can have a generic or missing MIME type.
  const name = file.attachmentFilename || "";
  if (/\.pdf$/i.test(name)) return priority.pdf;
  if (
    /\.epub$/i.test(name) ||
    file.attachmentContentType === "application/epub"
  )
    return priority.epub;
  if (/\.x?html?$/i.test(name)) return priority.html;
  return Infinity;
}

async function preferredAttachment(parent: Zotero.Item) {
  const key = Zotero.Prefs.get(preference(parent), true);
  // Zotero excludes trashed children and URL links, and orders ties by its
  // own attachment preferences. Never resolve a saved key outside this list.
  const files = await parent.getBestAttachments();
  const designated = files.find((file) => file.key === key);
  if (designated) return designated;

  let best: Zotero.Item | undefined;
  let rank = Infinity;
  for (const file of files) {
    const candidate = filePriority(file);
    if (candidate < rank) {
      best = file;
      rank = candidate;
    }
  }
  return best;
}

function selectedFile(pane: _ZoteroTypes.ZoteroPane) {
  const items = pane.getSelectedItems();
  const file = items.length === 1 && items[0];
  if (!file || file.deleted || !file.isFileAttachment()) return;
  const parent = file.parentItem;
  if (!parent?.isRegularItem() || parent.deleted) return;
  return { pref: preference(parent), key: file.key };
}

export class DefaultAttachment {
  private windows = new Map<_ZoteroTypes.MainWindow, () => void>();

  register(win: _ZoteroTypes.MainWindow) {
    this.unregister(win);
    const pane = win.ZoteroPane;
    const popup = win.document.getElementById("zotero-itemmenu");
    if (!popup) return;

    const menu = win.document.createXULElement("menuitem") as XULElement;
    menu.id = `${config.addonRef}-default-attachment`;
    menu.hidden = true;
    const onShowing = (event: Event) => {
      if (event.target !== popup) return;
      const file = selectedFile(pane);
      menu.hidden = !file;
      if (!file) return;
      const current = Zotero.Prefs.get(file.pref, true) === file.key;
      menu.setAttribute(
        "label",
        getString(
          current ? "clear-default-attachment" : "set-default-attachment",
        ),
      );
    };
    const onCommand = () => {
      const file = selectedFile(pane);
      if (!file) return;
      if (Zotero.Prefs.get(file.pref, true) === file.key) {
        Zotero.Prefs.clear(file.pref, true);
      } else {
        Zotero.Prefs.set(file.pref, file.key, true);
      }
    };
    popup.addEventListener("popupshowing", onShowing);
    menu.addEventListener("command", onCommand);
    popup.append(menu);

    // Let Zotero open the child exactly as if the user double-clicked it.
    // The tree sends Shift-double-click as the second mouseup.
    const original = pane.viewItems;
    let active = true;
    async function viewItems(
      this: _ZoteroTypes.ZoteroPane,
      items: Zotero.Item[],
      event?: MouseEvent,
      ...args: unknown[]
    ) {
      const doubleClick =
        event?.type === "dblclick" ||
        (event?.type === "mouseup" && event.shiftKey && event.detail === 2);
      const parent = items.length === 1 && items[0];
      if (
        active &&
        doubleClick &&
        parent &&
        parent.isRegularItem() &&
        !parent.deleted
      ) {
        try {
          const file = await preferredAttachment(parent);
          if (file && active) items = [file];
        } catch (error) {
          ztoolkit.log("[DefaultAttachment] Using Zotero's default", error);
        }
      }
      return original.call(this, items, event, ...args);
    }
    pane.viewItems = viewItems;

    this.windows.set(win, () => {
      active = false;
      if (pane.viewItems === viewItems) pane.viewItems = original;
      popup.removeEventListener("popupshowing", onShowing);
      menu.removeEventListener("command", onCommand);
      menu.remove();
    });
  }

  unregister(win: _ZoteroTypes.MainWindow) {
    this.windows.get(win)?.();
    this.windows.delete(win);
  }

  unregisterAll() {
    for (const win of this.windows.keys()) this.unregister(win);
  }
}
