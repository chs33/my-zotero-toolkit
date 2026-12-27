import { Facet, type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import type { syntaxTree } from "@codemirror/language";
import type { EditorMermaidLabels } from "../../modules/markdown/editor-protocol";
import { diagramImageStyle, svgDiagram } from "../../modules/markdown/svg-diagram";
import { mountMermaidBlock } from "../../modules/markdown/mermaid-view";

export interface MermaidBlockRange {
  language: "mermaid" | "svg";
  from: number;
  to: number;
}

export const editorMermaidLabels = Facet.define<
  EditorMermaidLabels,
  EditorMermaidLabels | undefined
>({
  combine: (values) => values[0],
});

/** Only completed Markdown fences become diagrams; examples in code stay text. */
export function mermaidBlockFromNode(
  state: EditorState,
  node: ReturnType<typeof syntaxTree>["topNode"],
): MermaidBlockRange | null {
  if (node.name !== "FencedCode") return null;
  const first = state.doc.lineAt(node.from);
  const last = state.doc.lineAt(node.to);
  if (first.number === last.number) return null;
  const opening = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*(mermaid|svg)[ \t]*$/i.exec(
    first.text,
  );
  const closing = /^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(last.text);
  if (
    !opening ||
    !closing ||
    opening[1][0] !== closing[1][0] ||
    opening[1].length > closing[1].length ||
    node.lastChild?.name !== "CodeMark"
  )
    return null;
  const language = opening[2].toLowerCase() === "svg" ? "svg" : "mermaid";
  return { from: first.from, to: last.to, language };
}

export class MermaidWidget extends WidgetType {
  private disposers = new WeakMap<HTMLElement, () => void>();

  constructor(
    readonly block: MermaidBlockRange,
    readonly source: string,
    readonly sourceFrom: number,
    readonly theme: "light" | "dark",
    readonly labels: EditorMermaidLabels | undefined,
    readonly canEdit: boolean,
  ) {
    super();
  }

  eq(other: MermaidWidget): boolean {
    return (
      this.block.language === other.block.language &&
      this.block.from === other.block.from &&
      this.block.to === other.block.to &&
      this.source === other.source &&
      this.sourceFrom === other.sourceFrom &&
      this.theme === other.theme &&
      this.labels === other.labels &&
      this.canEdit === other.canEdit
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = view.dom.ownerDocument.createElement("div");
    dom.className = "zmd-lp-mermaid";
    dom.contentEditable = "false";
    dom.dataset.zmdMermaidFrom = String(this.block.from);
    dom.dataset.zmdMermaidTo = String(this.block.to);
    let live = true;
    const edit = () => {
      if (
        !live ||
        !this.canEdit ||
        view.state.readOnly ||
        view.compositionStarted
      )
        return;
      view.dispatch({ selection: { anchor: this.sourceFrom } });
      view.focus();
    };
    if (this.block.language === "svg") {
      const image = svgDiagram(this.source);
      const doc = dom.ownerDocument;
      if (image) {
        const img = doc.createElement("img");
        img.alt = image.alt;
        img.style.cssText = diagramImageStyle;
        img.onload = () => { if (live && dom.isConnected) view.requestMeasure(); };
        img.src = image.src;
        dom.append(img);
      } else {
        const pre = doc.createElement("pre");
        pre.textContent = this.source;
        dom.append(pre);
      }
      if (this.canEdit) dom.addEventListener("dblclick", edit);
      this.disposers.set(dom, () => {
        live = false;
        dom.removeEventListener("dblclick", edit);
      });
      return dom;
    }
    const dispose = mountMermaidBlock(dom, this.source, {
      theme: this.theme,
      labels: this.labels,
      onLayout: () => {
        if (live && dom.isConnected) view.requestMeasure();
      },
      onEdit: this.canEdit ? edit : undefined,
    });
    this.disposers.set(dom, () => {
      live = false;
      dispose();
    });
    return dom;
  }

  destroy(dom: HTMLElement): void {
    this.disposers.get(dom)?.();
    this.disposers.delete(dom);
  }

  ignoreEvent(): boolean {
    return true;
  }
}
