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
import { ankiDialogCSS } from "./anki-dialog-style";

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
  const style = doc.createElement("style");
  style.textContent = ankiDialogCSS(
    state.facet(EditorView.darkTheme) ? "dark" : "light",
  );
  const form = doc.createElement("form");
  const button = (text: string, action?: () => void) => {
    const b = doc.createElement("button");
    b.textContent = text;
    b.type = action ? "button" : "submit";
    if (action) b.onclick = action;
    return b;
  };
  const header = doc.createElement("header");
  header.innerHTML = iconAnki();
  const title = doc.createElement("h2");
  title.id = "anki-dialog-title";
  title.textContent = editing ? "Edit Anki card" : "Create Anki card";
  dialog.setAttribute("aria-labelledby", title.id);
  const close = button("×", () => dialog.close());
  close.className = "zmd-anki-close";
  close.title = "Close (Esc)";
  close.setAttribute("aria-label", "Close");
  header.append(title, close);

  const section = doc.createElement("section");
  const label = doc.createElement("label");
  const optional = doc.createElement("span");
  optional.textContent = "(optional)";
  label.append("Question ", optional);
  const input = doc.createElement("input");
  input.id = "anki-dialog-question";
  label.htmlFor = input.id;
  input.placeholder = "Leave blank for Q&A or cloze cards";
  input.setAttribute(
    "aria-description",
    "Enter a question to use the passage as its answer.",
  );
  input.value = editing?.question ?? "";
  input.setSelectionRange(0, 0);
  input.autofocus = true;
  const heading = doc.createElement("h3");
  heading.id = "anki-dialog-passage";
  const updateHeading = () => {
    heading.textContent = input.value.trim() ? "Answer" : "Passage";
  };
  updateHeading();
  input.oninput = updateHeading;
  const preview = doc.createElement("div");
  const body = editing?.body ?? target;
  preview.className = "zmd-anki-passage";
  preview.setAttribute("role", "region");
  preview.setAttribute("aria-labelledby", heading.id);
  preview.textContent = source.slice(body.from, body.to).trim();
  const message = doc.createElement("div");
  message.setAttribute("role", "alert");
  section.append(label, input, heading, preview, message);

  const actions = doc.createElement("footer");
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
      message.textContent =
        error instanceof Error ? error.message : String(error);
    }
  };
  if (editing) {
    const remove = button("Remove card", () => apply(null));
    remove.title =
      "Keep the original passage. The stored question and Anki card will be removed on sync.";
    remove.className = "zmd-anki-remove";
    actions.append(remove);
  }
  actions.append(
    button("Cancel", () => dialog.close()),
    button(editing ? "Save" : "Create"),
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    apply(input.value);
  };
  form.append(header, section, actions);
  dialog.append(style, form);
  dialog.onclose = () => {
    dialog.remove();
    if (view.dom.isConnected) view.focus();
  };
  // Inherit the space reserved for the floating toolbar, including on resize.
  view.dom.append(dialog);
  dialog.showModal();
  if (preview.scrollHeight > preview.clientHeight) preview.tabIndex = 0;
  input.focus();
}
