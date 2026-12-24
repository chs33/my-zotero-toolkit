import {
  isPreviewElement,
  MAX_NOTE_PREVIEW_CHARS,
  MAX_PREVIEW_DEPTH,
  MAX_PREVIEW_IMAGES,
  MAX_PREVIEW_PARTS,
  type PreviewPart,
  type PreviewTag,
} from "../../../packages/whiteboard/src/model/native-preview";
import { createImageThumbnail } from "../../../packages/whiteboard/src/whiteboard/image-thumbnail";

type ElementPart = Exclude<PreviewPart, string>;

function color(element: Element, tag: PreviewTag) {
  const annotation = element.getAttribute("data-annotation");
  if (annotation && (tag === "highlight" || tag === "underline")) {
    try {
      const value = JSON.parse(decodeURIComponent(annotation)).color;
      if (typeof value === "string" && /^#[\da-f]{6}$/i.test(value))
        return value;
    } catch {
      /* Older annotations may have no usable color. */
    }
  }
  // Read only the browser-normalized RGB channels, never the CSS itself.
  const style = (element as HTMLElement).style;
  const value = tag === "highlight" ? style.backgroundColor : style.color;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)[,)]/.exec(value);
  if (rgb)
    return (
      "#" +
      rgb
        .slice(1)
        .map((channel) => Number(channel).toString(16).padStart(2, "0"))
        .join("")
    );
}

function previewTag(element: Element): PreviewTag | undefined {
  if (element.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
  const tag = element.localName;
  if (tag === "img") return "image";
  if (tag === "a") return "link";
  if (tag === "strike") return "s";
  if (tag === "font") return "span";
  if (tag === "mark") return "highlight";
  if (tag === "pre" && element.classList.contains("math")) return "equation";
  if (tag === "span") {
    for (const name of ["citation", "math", "highlight", "underline"] as const)
      if (element.classList.contains(name)) return name;
    if ((element as HTMLElement).style.backgroundColor) return "highlight";
  }
  if (isPreviewElement(tag)) return tag;
}

/** Only read raster files Zotero owns as children of this exact note.
 * Never use src, a file path or a URL supplied by note HTML. */
async function thumbnail(
  note: Zotero.Item,
  key: string,
  doc: Document,
  cache: Map<string, string>,
) {
  const item = await Zotero.Items.getByLibraryAndKeyAsync(note.libraryID, key);
  if (
    !item ||
    item.deleted ||
    item.parentItemID !== note.id ||
    item.libraryID !== note.libraryID ||
    !item.isEmbeddedImageAttachment()
  )
    return;
  const mime = item.attachmentContentType;
  if (!/^image\/(?:png|jpeg|gif|webp|avif|bmp)$/.test(mime)) return;
  const path = await item.getFilePathAsync();
  if (!path) return;
  const stat = await IOUtils.stat(path);
  if (stat.type !== "regular" || !stat.size || stat.size > 16 * 1024 * 1024)
    return;
  const id = [item.id, stat.size, stat.lastModified].join(":");
  if (cache.has(id)) return cache.get(id);
  const uri = await Zotero.File.generateDataURI(path, mime);
  const { image: result } = await createImageThumbnail(uri, doc);
  if (!result || item.deleted || item.parentItemID !== note.id) return;
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  cache.set(id, result);
  return result;
}

/** Parse in inert template contents. Rebuild a small display tree from scratch,
 * leaving Zotero's original HTML and annotation/citation payloads untouched. */
export async function readNativePreview(
  note: Zotero.Item,
  doc: Document,
  cache: Map<string, string>,
) {
  const template = doc.implementation
    .createHTMLDocument("")
    .createElement("template");
  const html = note.getNote();
  const limit = 512 * 1024;
  template.innerHTML = html.slice(0, limit);
  const root =
    template.content.querySelector("div[data-schema-version]") ??
    template.content;
  const images: { part: ElementPart; key: string }[] = [];
  let chars = MAX_NOTE_PREVIEW_CHARS - 1;
  let parts = MAX_PREVIEW_PARTS - 1;
  let visible = false;
  let clipped = html.length > limit;
  function walk(parent: Node, depth: number): PreviewPart[] {
    const list: PreviewPart[] = [];
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (!chars || !parts) {
        clipped = true;
        break;
      }
      if (node.nodeType === 3) {
        const value = node.nodeValue || "";
        if (!depth && !value.trim()) continue;
        const text = value.slice(0, chars);
        if (text.trim()) visible = true;
        if (text.length < value.length) clipped = true;
        chars -= text.length;
        parts--;
        list.push(text);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const element = node as Element;
      const tag = previewTag(element);
      if (!tag) continue;
      if (depth >= MAX_PREVIEW_DEPTH) {
        clipped = true;
        continue;
      }
      const part: ElementPart = { tag, children: [] };
      parts--;
      if (tag === "image") {
        visible = true;
        const key = element.getAttribute("data-attachment-key") || "";
        if (images.length < MAX_PREVIEW_IMAGES && /^[A-Z0-9]{8}$/.test(key))
          images.push({ part, key });
        const width = Number(element.getAttribute("width"));
        if (Number.isInteger(width) && width > 0)
          part.width = Math.min(4096, width);
        const alt = element.getAttribute("alt")?.slice(0, Math.min(chars, 120));
        if (alt && parts) {
          part.children.push(alt);
          parts--;
          chars -= alt.length;
        }
      } else {
        const ink = color(element, tag);
        if (ink) part.color = ink;
        part.children = walk(node, depth + 1);
      }
      list.push(part);
    }
    return list;
  }
  const preview = walk(root, 0);
  if (clipped) preview.push("…");
  for (const { part, key } of images) {
    try {
      const image = await thumbnail(note, key, doc, cache);
      if (image) part.image = image;
    } catch {
      /* Missing or unsynced files leave an image placeholder. */
    }
  }
  return visible || clipped ? preview : [];
}
