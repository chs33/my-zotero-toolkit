import { uniqueTextRange } from "../../../../zotero-passages/zotero/passages";

export function revealPreviewPassage(host: HTMLElement, quote: string) {
  const article = host.querySelector(".zotero-markdown-preview-inner");
  if (!article) return false;
  const range = uniqueTextRange(article, quote);
  if (!range || range === "ambiguous") return false;
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  range.startContainer.parentElement?.scrollIntoView({ block: "center" });
  const top = range.getBoundingClientRect().top - host.getBoundingClientRect().top;
  host.scrollTop += top - host.clientHeight / 2;
  // Draw overlays outside the article. Leave text nodes, links and review anchors intact.
  const overlays = Array.from(range.getClientRects(), rect => {
    const mark = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
    mark.className = "zmd-passage-overlay";
    mark.style.cssText = `position:fixed;pointer-events:none;z-index:2147483600;background:rgba(247,188,36,.46);left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px`;
    host.append(mark);
    return mark;
  });
  const clear = () => {
    for (const mark of overlays) mark.remove();
    win.removeEventListener("scroll", clear, true);
    win.removeEventListener("resize", clear);
  };
  win.setTimeout(() => {
    win.addEventListener("scroll", clear, true);
    win.addEventListener("resize", clear);
    win.setTimeout(clear, 2200);
  }, 50);
  return true;
}
