import {
  exportPalette,
  prepareSvg,
  serializeSvg,
} from "../../../../zotero-passages/diagram-svg";

/** Use Agent's restricted drawing vocabulary. Only the static, sanitized
 * image reaches the browser. Never mount user SVG as privileged markup. */
export function svgDiagram(source: string) {
  try {
    const prepared = prepareSvg(source);
    if (!prepared) return null;
    const { svg, fit, title } = prepared;
    const xml = serializeSvg(svg, fit, exportPalette());
    return {
      src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml),
      alt: title || "SVG",
    };
  } catch {
    return null; // malformed or unsupported drawings stay editable as code
  }
}

export const diagramImageStyle =
  "display:block;width:100%;max-width:720px;height:auto;margin:1em auto;background:#fff;border-radius:6px";
