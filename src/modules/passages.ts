import { config } from "../../package.json";
import { formatOf, parsePassage, passageURL } from "../../vendor/zotero-passages/zotero/links";
import { openPassage } from "../../vendor/zotero-passages/zotero/navigation";
import { readerPosition } from "../../vendor/zotero-passages/citation";

type Action = (uri: { spec: string }) => unknown;
type Extension = { doAction: Action };

export function wrapProtocol(extension: Extension, follow: (href: string) => Promise<unknown>) {
  const original = extension.doAction;
  let active = true;
  const wrapped: Action = function (this: Extension, uri) {
    const target = active && parsePassage(uri.spec);
    if (!target || (!target.quote && !target.block)) return original.call(this, uri);
    return follow(uri.spec);
  };
  extension.doAction = wrapped;
  return () => {
    active = false;
    if (extension.doAction === wrapped) extension.doAction = original;
  };
}

/** Shared by the confirmation and validation dialogs. */
export async function jumpToCard(itemId: number, blockId?: string | null) {
  try {
    const api = (Zotero as any).ScholarSketch?.api?.markdown;
    if (blockId && api?.openCardBlock) {
      const item = await Zotero.Items.getAsync(itemId);
      if (item) {
        await api.openCardBlock(item, blockId, Zotero.getMainWindow());
        return;
      }
    }
    await Zotero.getActiveZoteroPane()?.selectItem(itemId);
  } catch (error) {
    Zotero.logError(error as Error);
  }
}

function copy(item: Zotero.Item, text: string, markdown: boolean, selection?: unknown) {
  const kind = formatOf(item);
  if (!kind || !text.trim()) return;
  const scope = item.libraryID === Zotero.Libraries.userLibraryID
    ? "library" : "groups/" + Zotero.Groups.getGroupIDFromLibraryID(item.libraryID);
  const position = readerPosition(selection) ?? undefined;
  const page = position && "pageIndex" in position ? position.pageIndex + 1 : undefined;
  const href = passageURL(kind, { key: item.key, scope, quote: text, position, page });
  if (!parsePassage(href)?.quote) {
    const win = Zotero.getMainWindow();
    if (!win.confirm("This selection is too long or lacks a PDF page. Copy the native link without the quote?")) return;
  }
  const label = String(item.parentItem?.getDisplayTitle() || item.getDisplayTitle() || item.key)
    .replace(/\s+/g, " ").replace(/([\\[\]`*_])/g, "\\$1");
  const value = markdown ? `[${label}${page ? ", p. " + page : ""}](${href})` : href;
  new ztoolkit.Clipboard().addText(value, "text/unicode").copy();
}

function selectionPopup(event: any) {
  const selection = event.params?.annotation;
  const item = event.reader?._item;
  if (!selection?.text?.trim() || !formatOf(item)) return;
  const box = event.doc.createElement("div");
  for (const markdown of [false, true]) {
    const button = event.doc.createElement("button");
    button.className = "toolbar-button wide-button";
    button.setAttribute("data-tabstop", "1");
    button.textContent = markdown ? "Copy as Markdown" : "Copy passage link";
    button.addEventListener("click", () => copy(item, selection.text, markdown, selection.position));
    box.append(button);
  }
  event.append(box);
}

let stop: (() => void) | undefined;

export function registerPassages(handler: any, readersReady?: Promise<void>) {
  if (stop) return;
  const service = {
    copy,
    open: (href: string, win: Window) => openPassage(Zotero, win, href),
  };
  Object.assign(addon.api, { passages: service });
  const cleanups: Array<() => void> = [];
  stop = () => {
    for (const dispose of cleanups) dispose();
    Reflect.deleteProperty(addon.api, "passages");
    stop = undefined;
  };
  try {
    const seen = new Set<Extension>();
    for (const action of ["open", "open-pdf"]) {
      const ext = handler?.getExtension?.("zotero://" + action + "/");
      if (typeof ext?.doAction !== "function" || seen.has(ext)) continue;
      seen.add(ext);
      cleanups.push(wrapProtocol(ext, async (href) => {
        try {
          await Promise.all([Zotero.unlockPromise, Zotero.uiReadyPromise, readersReady]);
          const win = Zotero.getMainWindow();
          win.focus();
          const status = await service.open(href, win);
          if (status === "unavailable") win.alert("The cited attachment is unavailable.");
        } catch (error) {
          Zotero.logError(error as Error);
        }
      }));
    }
    Zotero.Reader.registerEventListener("renderTextSelectionPopup", selectionPopup, config.addonID);
    cleanups.push(() => Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", selectionPopup));
  } catch (error) {
    Zotero.logError(error as Error);
  }
}

export function unregisterPassages() {
  stop?.();
}
