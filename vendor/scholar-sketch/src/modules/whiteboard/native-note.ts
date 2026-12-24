import {
  noteSourceIdentity,
  attachmentSourceIdentity,
  type AttachmentSource,
  type NoteSource,
} from "../../../packages/whiteboard/src/model/academic";
import { readNativePreview } from "./native-preview";
import { mountNotePanel } from "./note-panel";
import type {
  CanvasTextSource,
  TextPanelUpdate,
  WhiteboardLabels,
} from "./protocol";
import { createMarkdownSidebar } from "../markdown/sidebar";
import { toEditorText } from "../markdown/editor-protocol";
import { isMarkdownAttachment } from "../markdown/detect";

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
let closeActive: (() => Promise<void>) | undefined;
type PanelSource = NoteSource | AttachmentSource;
interface PanelSession {
  item?: Zotero.Item;
  endText?: (sessionId: string) => void;
  writable: boolean;
  identity: string;
  focus: () => void;
  close: () => Promise<void>;
  closing?: Promise<void>;
}

function libraryID(source: PanelSource) {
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

export function createBoardNoteHost(
  iframe: HTMLIFrameElement,
  editable: boolean,
  labels: WhiteboardLabels | undefined,
  changed: (source: PanelSource) => void,
  sendText: (update: TextPanelUpdate) => void,
  unavailable: () => void,
) {
  const doc = iframe.ownerDocument;
  const win = doc.defaultView!;
  const thumbnails = new Map<string, string>();
  const watched = new Map<
    string,
    { source: NoteSource; id?: number; parentID?: number }
  >();
  let active: PanelSession | undefined;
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
            void close().catch(() => {});
          changed(source);
        }
      },
    },
    ["item"],
    "scholar-sketch-native-notes",
  );

  let sequence = 0;
  const close = () => {
    sequence++;
    return active?.close() ?? Promise.resolve();
  };

  async function open(nodeId: string, source: PanelSource | CanvasTextSource) {
    const board = iframe.contentDocument;
    const card = board?.querySelector<HTMLElement>(
      '.react-flow__node[data-id="' + win.CSS.escape(nodeId) + '"]',
    );
    if (!board || !iframe.parentElement || disposed || !card) return;
    const local = "sessionId" in source;
    const native = "noteKey" in source;
    const identity = local
      ? "text:" + nodeId
      : native
        ? noteSourceIdentity(source)
        : attachmentSourceIdentity(source);
    if (local) {
      if (
        !card.querySelector(
          ".zmd-board-card.is-text, .zmd-board-card.is-note",
        ) ||
        card.querySelector("[data-native-note], .zmd-board-link-card")
      )
        return;
    } else {
      const marker = native ? "data-native-note" : "data-markdown-note";
      if (
        card.querySelector("[" + marker + "]")?.getAttribute(marker) !==
        identity
      )
        return;
    }
    const ticket = ++sequence;
    if (active?.identity === identity && !active.closing) {
      active.focus();
      return;
    }
    try {
      let item: Zotero.Item | undefined;
      if (!local) {
        const id = libraryID(source);
        if (!id) throw new Error("Library unavailable");
        const match = native
          ? await lookup(source)
          : await Zotero.Items.getByLibraryAndKeyAsync(
              id,
              source.attachmentKey,
            );
        if (ticket !== sequence || disposed) return;
        if (
          !match ||
          match.deleted ||
          match.parentItem?.deleted ||
          (!native &&
            (!isMarkdownAttachment(match) || !(await match.getFilePathAsync())))
        )
          throw new Error("Note unavailable");
        item = match;
      }
      // A failed Markdown save keeps its live buffer and aborts the switch.
      if (ticket !== sequence || disposed) return;
      while (closeActive && ticket === sequence && !disposed)
        await closeActive();
      if (
        ticket !== sequence ||
        disposed ||
        !iframe.isConnected ||
        !iframe.parentElement
      )
        return;
      if (item?.deleted || item?.parentItem?.deleted) return unavailable();
      mount(board, nodeId, source, identity, item);
    } catch (error) {
      if (ticket !== sequence || disposed) return;
      Zotero.logError(error as Error);
      if (!active?.closing) unavailable();
    }
  }

  function mount(
    board: Document,
    nodeId: string,
    source: PanelSource | CanvasTextSource,
    identity: string,
    item?: Zotero.Item,
  ) {
    const native = "noteKey" in source;
    const library = item && Zotero.Libraries.get(item.libraryID);
    const writable =
      editable &&
      (!item || !!(item.isEditable() && library && library.editable));
    const title = !item
      ? (labels?.editText ?? "Edit text")
      : (native ? item.getNoteTitle() : item.getField("title")) ||
        (native ? "Zotero" : "Markdown");
    const { panel, body, status } = mountNotePanel(
      iframe,
      title,
      labels?.close ?? "Close",
      dismiss,
    );
    let editor: NativeEditor | undefined;
    let sidebar: ReturnType<typeof createMarkdownSidebar> | undefined;
    let finishText: (() => Promise<void>) | undefined;
    let inner: Window | null = null;
    let timer = 0;
    const session: PanelSession = {
      identity,
      item,
      writable,
      focus: () => {},
      close: finish,
    };
    active = session;
    closeActive = finish;

    function dismiss() {
      if (active !== session) return;
      void close().then(
        () => {
          if (!active && !disposed) iframe.focus();
        },
        () => {},
      );
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing)
        return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
    function teardown() {
      if (active !== session) return;
      if (closeActive === finish) closeActive = undefined;
      active = undefined;
      win.clearTimeout(timer);
      board.removeEventListener("keydown", escape);
      panel.removeEventListener("keydown", escape);
      inner?.removeEventListener("keydown", escape);
      try {
        // Zotero flushes the final transaction synchronously on destroy.
        if (editor?.isConnected) editor.destroy();
      } finally {
        void sidebar?.destroy();
        panel.remove();
      }
    }
    function finish(): Promise<void> {
      if (session.closing) return session.closing;
      session.closing = (async () => {
        if (sidebar) {
          panel.inert = true;
          if (finishText && !disposed) await finishText();
          else if (item) await sidebar.closeItemSession(item.id);
        }
        teardown();
        if ("attachmentKey" in source && !disposed) changed(source);
      })().catch((error) => {
        panel.inert = false;
        session.closing = undefined;
        Zotero.logError(error);
        status.textContent = labels?.noteEditFailed ?? "Save failed";
        if (disposed) teardown();
        throw error;
      });
      return session.closing;
    }
    function fail(error?: unknown) {
      if (active !== session || session.closing) return;
      if (error) Zotero.logError(error as Error);
      teardown();
      unavailable();
    }
    board.addEventListener("keydown", escape);
    panel.addEventListener("keydown", escape);
    timer = win.setTimeout(fail, 15000);
    function ready(content: Window | null, focus: () => void) {
      if (active !== session || session.closing) return;
      win.clearTimeout(timer);
      inner = content;
      inner?.addEventListener("keydown", escape);
      session.focus = focus;
      if (!writable)
        status.textContent = labels?.noteEditReadOnly ?? "Read only";
      focus();
    }
    try {
      if ("sessionId" in source) {
        sidebar = createMarkdownSidebar(
          win as unknown as _ZoteroTypes.MainWindow,
          body,
        );
        const { sessionId, text } = source;
        const original = toEditorText(text);
        const send = (action: TextPanelUpdate["action"], value: string) => {
          if (active !== session || disposed) return;
          // CodeMirror normalizes line endings even on an untouched snapshot.
          sendText({
            nodeId,
            sessionId,
            action,
            text: value === original ? text : value,
          });
        };
        send("open", text);
        const markdown = sidebar.openCanvasText(
          body,
          text,
          writable,
          (value) => send("change", value),
          () => send("save", markdown.getValue()),
        );
        let acknowledge: (() => void) | undefined;
        // An undo, deletion, or conversion on the canvas invalidates the
        // editor. Never replay its old buffer over the board's replacement.
        session.endText = (id) => {
          if (sessionId !== id) return;
          if (acknowledge) acknowledge();
          else teardown();
        };
        finishText = async () => {
          const value = await markdown.requestSnapshot();
          if (active !== session || disposed) return;
          // Wait for the board to apply the final keystroke before the tab's
          // save coordinator checks whether the canvas is dirty.
          await new Promise<void>((resolve, reject) => {
            const timeout = win.setTimeout(() => {
              acknowledge = undefined;
              reject(new Error("Canvas did not acknowledge the text edit"));
            }, 3000);
            acknowledge = () => {
              win.clearTimeout(timeout);
              resolve();
            };
            send("close", value);
          });
        };
        void markdown.ready
          .then(() =>
            ready(
              (markdown.view.contentDOM as HTMLIFrameElement).contentWindow,
              () => markdown.focus(),
            ),
          )
          .catch(fail);
      } else if (native && item) {
        const element = doc.createXULElement(
          "note-editor",
        ) as unknown as NativeEditor;
        editor = element;
        element.className = "zmd-native-note-editor";
        element.setAttribute("notitle", "true");
        body.appendChild(element);
        element.mode = writable ? "edit" : "view";
        element.viewMode = "library";
        element.returnHandler = dismiss;
        element.onInit(() => {
          if (active !== session) return;
          const instance = element.getCurrentInstance();
          if (!instance) return fail();
          void instance._initPromise
            .then(() =>
              ready(
                element.querySelector<HTMLIFrameElement>("iframe")
                  ?.contentWindow ?? null,
                () => void Promise.resolve(element.focus()).catch(fail),
              ),
            )
            .catch(fail);
        });
        element.item = item;
      } else if (item) {
        sidebar = createMarkdownSidebar(
          win as unknown as _ZoteroTypes.MainWindow,
          body,
        );
        void sidebar
          .openCard(body, item, writable, (summary) => {
            if (active !== session || session.closing || !writable) return;
            if (summary !== status.textContent) changed(source);
            status.textContent = summary;
          })
          .then((markdown) => {
            if (markdown)
              ready(
                (markdown.view.contentDOM as HTMLIFrameElement).contentWindow,
                () => markdown.focus(),
              );
          })
          .catch(fail);
      }
    } catch (error) {
      fail(error);
    }
  }

  function reset() {
    void close().catch(() => {});
    watched.clear();
    thumbnails.clear();
  }
  return {
    open,
    reset,
    close,
    endText: (sessionId: string) => active?.endText?.(sessionId),
    async preview(source: NoteSource) {
      const item = await lookup(source);
      if (!item) return null;
      const preview = await readNativePreview(item, doc, thumbnails);
      return !disposed && usable(item, source) ? preview : null;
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
