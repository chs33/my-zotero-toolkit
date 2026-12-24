import { createElement, memo, type ReactNode } from "react";
import type { PreviewPart } from "../model/native-preview";
import { IconImage } from "../whiteboard/icons";
import { renderMath } from "../../../../src/modules/markdown/math";
import { mountRenderedMarkdown } from "../../../../src/modules/markdown/preview-dom";

function renderPart(part: PreviewPart, key: number): ReactNode {
  if (typeof part === "string") return part;
  const { tag, color, children } = part;
  switch (tag) {
    case "br":
    case "hr":
      return createElement(tag, { key });
    case "image": {
      const alt = typeof children[0] === "string" ? children[0] : "";
      return part.image ? (
        <img
          key={key}
          draggable={false}
          src={part.image}
          width={part.width}
          alt={alt}
        />
      ) : (
        <span key={key} className="native-image-placeholder">
          <IconImage />
          {alt}
        </span>
      );
    }
    case "math":
    case "equation": {
      const source = children
        .filter((child) => typeof child === "string")
        .join("")
        .trim()
        .replace(/^\${1,2}|\${1,2}$/g, "");
      return (
        <span
          key={key}
          ref={(element) => {
            if (!element) return;
            try {
              mountRenderedMarkdown(
                element,
                renderMath(source, tag === "equation"),
              );
            } catch {
              element.textContent = source;
            }
          }}
        />
      );
    }
    case "highlight":
      return (
        <mark
          key={key}
          style={{ backgroundColor: (color ?? "#ffd400") + "66" }}
        >
          {children.map(renderPart)}
        </mark>
      );
    case "underline":
      return (
        <u key={key} style={{ textDecorationColor: color }}>
          {children.map(renderPart)}
        </u>
      );
    case "citation":
    case "link":
      return (
        <span key={key} className={"native-" + tag}>
          {children.map(renderPart)}
        </span>
      );
    default:
      return createElement(
        tag,
        { key, style: color ? { color } : undefined },
        children.map(renderPart),
      );
  }
}

export const NativePreview = memo(function NativePreview({
  parts,
}: {
  parts: PreviewPart[];
}) {
  return <>{parts.map(renderPart)}</>;
});
