import { Facet, StateField, type EditorState } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  type DecorationSet,
} from "@codemirror/view";
import {
  ankiBlocks,
  cardTarget,
  cardEdit,
  type CardRange,
} from "../modules/markdown/anki-cards";
import { iconAnki } from "../modules/markdown/icons";

const enabled = Facet.define<boolean, boolean>({
  combine: (values) => values.includes(true),
});

export const ankiControls = [
  enabled.of(true),
  keymap.of([
    {
      key: "Mod-Shift-k",
      scope: "markdown-command",
      run(view) {
        if (view.state.readOnly || view.composing) return false;
        editAnkiCard(view, view.state.selection.main);
        return true;
      },
    },
  ]),
];

class CardButton extends WidgetType {
  constructor(
    readonly id: string,
    readonly title: string,
  ) {
    super();
  }
  eq(other: CardButton) {
    return this.id === other.id && this.title === other.title;
  }
  toDOM(view: EditorView) {
    const button = view.dom.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "zmd-anki-card";
    button.title = this.title;
    button.setAttribute("aria-label", "Edit Anki card: " + this.title);
    button.innerHTML = iconAnki();
    button.style.cssText =
      "font:inherit;color:inherit;cursor:pointer;border:0;background:none;padding:0 4px;vertical-align:baseline";
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => {
      const from = view.posAtDOM(button);
      editAnkiCard(view, { from, to: from }, this.id);
    };
    return button;
  }
}

function decorate(state: EditorState) {
  if (!state.facet(enabled)) return Decoration.none;
  const source = state.doc.toString();
  try {
    const ranges = ankiBlocks(source).flatMap((card) => {
      const label =
        card.question ||
        source.slice(card.body.from, card.body.to).trim().split("\n")[0];
      return [
        Decoration.replace({ widget: new CardButton(card.id, label) }).range(
          card.from,
          card.body.from,
        ),
        Decoration.replace({}).range(card.body.to, card.to),
      ];
    });
    return Decoration.set(ranges, true);
  } catch {
    // While markers are incomplete keep the source visible and editable.
    return Decoration.none;
  }
}

export const ankiDecorations = StateField.define<DecorationSet>({
  create: decorate,
  update: (value, transaction) =>
    transaction.docChanged ? decorate(transaction.state) : value,
  provide: (field) => [
    EditorView.decorations.from(field),
    EditorView.atomicRanges.of((view) => view.state.field(field)),
  ],
});

export function editAnkiCard(
  view: EditorView,
  range: CardRange,
  expectedId?: string,
) {
  const state = view.state;
  if (!state.facet(enabled) || state.readOnly || view.composing) return;
  const doc = view.dom.ownerDocument;
  if (doc.querySelector("dialog.zmd-anki-dialog")) return;
  const source = state.doc.toString();
  let target: ReturnType<typeof cardTarget>;
  try {
    target = cardTarget(source, range);
    if (expectedId && (!("id" in target) || target.id !== expectedId)) return;
  } catch (error) {
    doc.defaultView?.alert(String(error));
    return;
  }
  const editing = "id" in target ? target : null;
  const dialog = doc.createElement("dialog");
  dialog.className = "zmd-anki-dialog";
  dialog.style.cssText =
    "box-sizing:border-box;width:min(380px,94vw);padding:18px;border:1px solid color-mix(in srgb,CanvasText 20%,Canvas);border-radius:10px;box-shadow:0 8px 32px #0003;background:Canvas;color:CanvasText;font:14px/1.45 system-ui,sans-serif";
  const form = doc.createElement("form");
  const title = doc.createElement("strong");
  title.id = "anki-dialog-title";
  title.textContent = editing ? "Edit Anki card" : "Create Anki card";
  dialog.setAttribute("aria-labelledby", title.id);
  const label = doc.createElement("label");
  label.style.cssText = "display:block;margin:12px 0 6px";
  label.textContent = "Question (optional)";
  const input = doc.createElement("input");
  input.style.cssText =
    "box-sizing:border-box;width:100%;margin-top:5px;padding:7px;font:inherit";
  input.value = editing?.question ?? "";
  input.autofocus = true;
  label.append(input);
  const hint = doc.createElement("div");
  hint.style.cssText = "font-size:12px;opacity:.8";
  hint.textContent =
    "Leave blank for Q&A or cloze. Enter a question to use the entire passage as the answer.";
  const preview = doc.createElement("div");
  const body = editing?.body ?? target;
  preview.textContent = source.slice(body.from, body.to).trim().slice(0, 300);
  preview.style.cssText =
    "white-space:pre-wrap;overflow-wrap:anywhere;max-height:6em;overflow:auto;font-size:13px;border-inline-start:2px solid GrayText;padding-inline-start:8px;margin:12px 0";
  const actions = doc.createElement("div");
  actions.style.cssText =
    "display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap";
  const button = (text: string, action?: () => void) => {
    const b = doc.createElement("button");
    b.textContent = text;
    b.type = action ? "button" : "submit";
    b.style.cssText = "padding:5px 10px;cursor:pointer;font:inherit";
    if (action) b.onclick = action;
    actions.append(b);
    return b;
  };
  const apply = (question: string | null) => {
    try {
      if (
        view.state.doc !== state.doc ||
        view.state.readOnly ||
        !view.dom.isConnected
      )
        throw new Error(
          "The document changed. Close this dialog and select the passage again.",
        );
      const id = editing?.id ?? doc.defaultView!.crypto.randomUUID();
      const change = cardEdit(source, target, question, id);
      if (source.slice(change.from, change.to) !== change.insert) {
        view.dispatch({
          changes: change,
          selection: { anchor: change.cursor },
          userEvent: "input.anki",
        });
        if (view.state.doc === state.doc)
          throw new Error("The editor is busy. Try again.");
      }
      dialog.close();
    } catch (error) {
      hint.textContent = String(error);
      hint.setAttribute("role", "alert");
    }
  };
  if (editing) {
    const remove = button("Remove card", () => apply(null));
    remove.title =
      "Keep the original passage. The stored question and Anki card will be removed on sync.";
    remove.style.marginInlineEnd = "auto";
  }
  button("Cancel", () => dialog.close());
  button(editing ? "Save" : "Create");
  form.onsubmit = (event) => {
    event.preventDefault();
    apply(input.value);
  };
  form.append(title, label, hint, preview, actions);
  dialog.append(form);
  dialog.onclose = () => {
    dialog.remove();
    if (view.dom.isConnected) view.focus();
  };
  doc.body.append(dialog);
  dialog.showModal();
  input.focus();
}
