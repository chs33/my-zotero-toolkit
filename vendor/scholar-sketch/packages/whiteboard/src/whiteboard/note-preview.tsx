import { isMarkdownFilename } from "../../../../src/modules/markdown/detect";
import type { NotePreview } from "../model/native-preview";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  noteSourceIdentity,
  type AttachmentSource,
  type NoteSource,
} from "../model/academic";
import type { NoteEditRequest, NoteEditResult } from "../model/protocol";

/** Cards showing a note listen for this to reread it after an edit. */
export const NOTE_CHANGED_EVENT = "zmd-board-note-changed";

type PreviewSource = AttachmentSource | NoteSource;
export type NotePreviewReader = (
  source: PreviewSource,
  afterSave?: Event,
) => Promise<NotePreview>;
export const NotePreviewReaderContext = createContext<NotePreviewReader | null>(
  null,
);

export function noteSourceKey(source: PreviewSource): string {
  if ("noteKey" in source) return noteSourceIdentity(source);
  return source.library.type === "group"
    ? `g${source.library.groupID}:${source.attachmentKey}`
    : `u:${source.attachmentKey}`;
}

/** Correlate host replies; concurrent reads of one note share a request. */
export function createNotePreviewClient(
  send: (requestId: string, source: PreviewSource) => void,
) {
  let next = 0;
  const pending = new Map<string, (value: NotePreview) => void>();
  const reads = new Map<
    string,
    { response: Promise<NotePreview>; afterSave?: Event }
  >();
  const read: NotePreviewReader = (source, afterSave) => {
    const key = noteSourceKey(source);
    const previous = reads.get(key);
    // All cards notified by one save share a fresh host preview, never a
    // pending focus read started before the save.
    if (previous && (!afterSave || previous.afterSave === afterSave))
      return previous.response;
    const id = `note-preview-${++next}`;
    const response = new Promise<NotePreview>((resolve) =>
      pending.set(id, resolve),
    );
    reads.set(key, { response, afterSave });
    void response.then(() => {
      if (reads.get(key)?.response === response) reads.delete(key);
    });
    send(id, source);
    return response;
  };
  return {
    read,
    accept(requestId: string, preview: NotePreview) {
      pending.get(requestId)?.(preview);
      pending.delete(requestId);
    },
    clear() {
      for (const resolve of pending.values()) resolve(null);
      pending.clear();
      reads.clear();
    },
  };
}

/**
 * Whether a card might reference a Markdown note. Notes can be stored as
 * plain text under a title without an extension, so this is permissive; the
 * host answers null for anything that is not a Markdown note.
 */
export function isMarkdownCard(
  contentType: string | undefined,
  title: string | undefined,
  probePlainText = true,
): boolean {
  const type = contentType?.split(";", 1)[0]?.trim().toLowerCase();
  return (
    (probePlainText && (!type || type === "text/plain")) ||
    type === "text/markdown" ||
    type === "text/x-markdown" ||
    isMarkdownFilename(title ?? "")
  );
}

/**
 * The current preview of a referenced note. It is read when the card
 * renders fully and again whenever the board window regains focus, so edits
 * made in a note tab show up when the user returns to the board.
 */
export function useNotePreview(
  source: PreviewSource | undefined,
  enabled: boolean,
): NotePreview | undefined {
  const read = useContext(NotePreviewReaderContext);
  const key = source ? noteSourceKey(source) : "";
  const [state, setState] = useState<{ key: string; value: NotePreview }>();
  useEffect(() => {
    if (!source || !enabled || !read) return;
    let latest: Promise<NotePreview> | undefined;
    const load = (event?: Event) => {
      const change = event instanceof window.CustomEvent ? event : undefined;
      if (change && change.detail !== key) return;
      const request = read(source, change);
      latest = request;
      void request.then((value) => {
        if (latest === request) setState({ key, value });
      });
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener(NOTE_CHANGED_EVENT, load);
    return () => {
      latest = undefined;
      window.removeEventListener("focus", load);
      window.removeEventListener(NOTE_CHANGED_EVENT, load);
    };
    // The source object is recreated on each render; its key is stable.
  }, [read, key, enabled]);
  return state?.key === key ? state.value : undefined;
}

type NoteEditInput =
  | { source: AttachmentSource; action: "read" }
  | {
      source: AttachmentSource;
      action: "write";
      expected: string;
      markdown: string;
    };
export type NoteEditor = (
  input: NoteEditInput,
) => Promise<Omit<NoteEditResult, "requestId">>;
export const NoteEditorContext = createContext<NoteEditor | null>(null);

/** Keep active note cards mounted through zoom and viewport changes.
 * Only card IDs belong to the board. The draft and its original text stay
 * together in the editor, outside the canvas document and undo history.
 */
export function useNoteEditorPins(
  openPanel?: (nodeId: string, source: AttachmentSource) => void,
) {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const pin = useCallback((id: string) => {
    setIds((current) => new Set(current).add(id));
    return () => {
      setIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    };
  }, []);
  return useMemo(() => ({ ids, pin, openPanel }), [ids, pin, openPanel]);
}

export const NoteEditorPinsContext = createContext<ReturnType<
  typeof useNoteEditorPins
> | null>(null);

/** Correlates note edit requests with host replies. */
export function createNoteEditClient(send: (request: NoteEditRequest) => void) {
  let next = 0;
  const pending = new Map<
    string,
    (value: Omit<NoteEditResult, "requestId">) => void
  >();
  const edit: NoteEditor = (input) => {
    const requestId = `note-edit-${++next}`;
    const response = new Promise<Omit<NoteEditResult, "requestId">>((resolve) =>
      pending.set(requestId, resolve),
    );
    send({ ...input, requestId } as NoteEditRequest);
    return response;
  };
  return {
    edit,
    accept({ requestId, ...result }: NoteEditResult) {
      pending.get(requestId)?.(result);
      pending.delete(requestId);
    },
    clear() {
      for (const resolve of pending.values())
        resolve({ status: "unavailable", markdown: null });
      pending.clear();
    },
  };
}
