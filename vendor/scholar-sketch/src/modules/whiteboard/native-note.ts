import {
  noteSourceIdentity,
  type NoteSource,
} from "../../../packages/whiteboard/src/model/academic";
import { MAX_NOTE_PREVIEW_CHARS } from "./protocol";
import { noteHtmlToText } from "./source-gateway";

interface NativeEditor extends HTMLElement {
  mode: "edit" | "view";
  viewMode: "library";
  item: Zotero.Item;
  returnHandler: () => void;
  focus(): Promise<void>;
  destroy(): void;
  onInit(callback: () => void): void;
  getCurrentInstance(): { _initPromise: Promise<void> } | null;
}

// Shared by tab, sidebar and standalone board hosts. Each owns its own
// observer, but only the foreground card may own a Zotero editor.
let closeActive: (() => void) | undefined;

function libraryID(source: NoteSource) {
  return source.library.type === "user"
    ? Zotero.Libraries.userLibraryID
    : Zotero.Groups.get(source.library.groupID)?.libraryID;
}

function usable(
  item: Zotero.Item | false,
  source: NoteSource,
): item is Zotero.Item {
  return (
    !!item &&
    item.isNote() &&
    !item.deleted &&
    !item.parentItem?.deleted &&
    item.libraryID === libraryID(source) &&
    item.key === source.noteKey &&
    (!source.itemKey || item.parentItem?.key === source.itemKey)
  );
}

export function createNativeNoteHost(
  iframe: HTMLIFrameElement,
  editable: boolean,
  changed: (source: NoteSource) => void,
  unavailable: () => void,
) {
  const doc = iframe.ownerDocument;
  const win = doc.defaultView!;
  const watched = new Map<
    string,
    { source: NoteSource; id?: number; parentID?: number }
  >();
  let active:
    | {
        item?: Zotero.Item;
        writable?: boolean;
        identity: string;
        close: () => void;
      }
    | undefined;
  let disposed = false;

  async function lookup(source: NoteSource) {
    const id = libraryID(source);
    if (!id || disposed) return;
    const key = noteSourceIdentity(source);
    const entry = watched.get(key) ?? { source };
    watched.set(key, entry);
    const item = await Zotero.Items.getByLibraryAndKeyAsync(id, source.noteKey);
    if (item) {
      entry.id = item.id;
      entry.parentID = item.parentItem?.id;
    }
    if (!usable(item, source)) return;
    // loadDataType always rereads disk, even when a newer edit is in memory.
    try {
      item.getNote();
    } catch (error) {
      if ((error as Error).name !== "UnloadedDataException") throw error;
      await item.loadDataType("note");
    }
    return usable(item, source) ? item : undefined;
  }

  const observer = Zotero.Notifier.registerObserver(
    {
      notify(event, type, ids) {
        if (
          disposed ||
          type !== "item" ||
          !["modify", "add", "delete", "trash", "refresh"].includes(event)
        )
          return;
        const touched = new Set(ids.map(Number));
        for (const { source, id, parentID } of watched.values()) {
          if (
            id &&
            touched.size &&
            !touched.has(id) &&
            !(parentID && touched.has(parentID))
          )
            continue;
          if (
            active?.item &&
            active.identity === noteSourceIdentity(source) &&
            (event === "trash" ||
              event === "delete" ||
              !usable(active.item, source) ||
              (active.writable && !active.item.isEditable()))
          )
            active.close();
          changed(source);
        }
      },
    },
    ["item"],
    "scholar-sketch-native-notes",
  );

  function open(nodeId: string, source: NoteSource) {
    const board = iframe.contentDocument;
    const root = iframe.parentElement;
    const card = board?.querySelector<HTMLElement>(
      '.react-flow__node[data-id="' + win.CSS.escape(nodeId) + '"]',
    );
    const identity = noteSourceIdentity(source);
    const matches = () =>
      card?.isConnected &&
      card.querySelector<HTMLElement>("[data-native-note]")?.dataset
        .nativeNote === identity;
    if (!board || !root || !card || !matches() || disposed) return;

    closeActive?.();
    const editor = doc.createXULElement(
      "note-editor",
    ) as unknown as NativeEditor;
    let frame = 0;
    let inner: Window | null = null;
    let closed = false;
    let timer = 0;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
        return;
      event.preventDefault();
      event.stopPropagation();
      close();
      iframe.focus();
    };
    const outside = (event: MouseEvent) => {
      const target = event.target as Element;
      if (
        card.contains(target) ||
        target.closest?.(".react-flow__resize-control")
      )
        return;
      close();
    };
    function close() {
      if (closed) return;
      closed = true;
      if (closeActive === close) closeActive = undefined;
      if (active?.close === close) active = undefined;
      win.clearTimeout(timer);
      win.cancelAnimationFrame(frame);
      board?.removeEventListener("click", outside, true);
      board?.removeEventListener("keydown", escape, true);
      inner?.removeEventListener("keydown", escape);
      win.removeEventListener("unload", close);
      // Zotero's destroy -> EditorInstance.uninit already calls saveSync.
      // Run it once while the editor still owns the iframe and undo controller.
      try {
        if (editor.isConnected) editor.destroy();
      } catch (error) {
        Zotero.logError(error as Error);
        unavailable();
      } finally {
        editor.remove();
      }
    }
    closeActive = close;
    active = { identity, close };
    board.addEventListener("click", outside, true);
    board.addEventListener("keydown", escape, true);
    win.addEventListener("unload", close, { once: true });
    let last = "";
    const track = () => {
      if (closed) return;
      if (
        !matches() ||
        !editor.isConnected ||
        !iframe.isConnected ||
        !iframe.clientWidth ||
        !iframe.clientHeight
      )
        return close();
      // React Flow applies transforms outside the node. Use its painted rect,
      // leaving a narrow rim for the drag and resize handles.
      const rect = card.getBoundingClientRect();
      const margin = Math.min(5, rect.width / 8, rect.height / 8);
      const width = rect.width - 2 * margin;
      const height = rect.height - 2 * margin;
      // Avoid clipping Zotero's toolbar at low zoom or on a small text card.
      const scale = Math.max(0.01, Math.min(1, width / 320, height / 180));
      const geometry = [rect.left, rect.top, rect.width, rect.height].join(",");
      if (geometry !== last) {
        last = geometry;
        Object.assign(editor.style, {
          left: iframe.offsetLeft + rect.left + margin + "px",
          top: iframe.offsetTop + rect.top + margin + "px",
          transformOrigin: "top left",
          transform: "scale(" + scale + ")",
          width: width / scale + "px",
          height: height / scale + "px",
        });
      }
      frame = win.requestAnimationFrame(track);
    };
    const fail = (error?: unknown) => {
      if (closed) return;
      close();
      if (error) Zotero.logError(error as Error);
      unavailable();
    };
    timer = win.setTimeout(fail, 15000);
    void lookup(source)
      .then((item) => {
        if (closed || disposed || !matches()) return close();
        if (!item) return fail();
        if (active?.close !== close) return close();
        active.item = item;
        editor.className = "zmd-native-note-editor";
        editor.setAttribute("notitle", "true");
        Object.assign(editor.style, {
          position: "absolute",
          display: "flex",
          flexDirection: "column",
          minWidth: "0",
          minHeight: "0",
          overflow: "hidden",
          zIndex: "1",
          background: "var(--material-background, Canvas)",
        });
        root.appendChild(editor);
        track();
        if (closed) return;
        const library = Zotero.Libraries.get(item.libraryID);
        editor.mode =
          editable && item.isEditable() && library && library.editable
            ? "edit"
            : "view";
        active.writable = editor.mode === "edit";
        editor.viewMode = "library";
        editor.returnHandler = close;
        editor.onInit(() => {
          if (closed) return;
          const instance = editor.getCurrentInstance();
          if (!instance) return fail();
          void instance._initPromise
            .then(() => {
              if (closed || !matches()) return close();
              win.clearTimeout(timer);
              inner =
                editor.querySelector<HTMLIFrameElement>("iframe")
                  ?.contentWindow ?? null;
              inner?.addEventListener("keydown", escape);
              return editor.focus();
            })
            .catch(fail);
        });
        editor.item = item;
      })
      .catch(fail);
  }
  function reset() {
    active?.close();
    watched.clear();
  }
  return {
    open,
    reset,
    close: () => active?.close(),
    async preview(source: NoteSource) {
      const item = await lookup(source);
      if (!item) return null;
      const utilities = Zotero.Utilities as typeof Zotero.Utilities & {
        unescapeHTML(html: string): string;
      };
      // Never mount untrusted note HTML in the board or send it back to Zotero.
      const html = item
        .getNote()
        .replace(/<img\b[^>]*>/gi, " 🖼 ")
        .replace(/<br\s*\/?>|<\/(?:p|li|h[1-6])>/gi, "\n");
      return noteHtmlToText(html, utilities).slice(0, MAX_NOTE_PREVIEW_CHARS);
    },
    destroy() {
      disposed = true;
      reset();
      try {
        Zotero.Notifier.unregisterObserver(observer);
      } catch (error) {
        ztoolkit.log("Native note observer teardown failed", error);
      }
    },
  };
}
