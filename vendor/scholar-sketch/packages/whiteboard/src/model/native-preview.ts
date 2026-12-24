/** Transient, display-only nodes. No HTML, URLs, attachment paths or Zotero
 * metadata from the original note are mounted in the canvas document. */
const previewElements = [
  "p",
  "br",
  "hr",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "sub",
  "sup",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
  "code",
  "ol",
  "ul",
  "li",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "span",
  "div",
] as const;
export function isPreviewElement(
  tag: string,
): tag is (typeof previewElements)[number] {
  return (previewElements as readonly string[]).includes(tag);
}
const previewTags = [
  ...previewElements,
  "highlight",
  "underline",
  "citation",
  "link",
  "math",
  "equation",
  "image",
] as const;
export type PreviewTag = (typeof previewTags)[number];
export type PreviewPart =
  | string
  | {
      tag: PreviewTag;
      children: PreviewPart[];
      color?: string;
      image?: string;
      width?: number;
    };
export type NotePreview = string | PreviewPart[] | null;
export const MAX_NOTE_PREVIEW_CHARS = 8000;
export const MAX_PREVIEW_PARTS = 1024;
export const MAX_PREVIEW_DEPTH = 24;
export const MAX_PREVIEW_IMAGES = 4;
export const MAX_PREVIEW_IMAGE_LENGTH = 360000;

function isPreviewTag(tag: string): tag is PreviewTag {
  return (previewTags as readonly string[]).includes(tag);
}

export function isNotePreview(value: unknown): value is NotePreview {
  if (value === null || typeof value === "string")
    return !value || value.length <= MAX_NOTE_PREVIEW_CHARS;
  let parts = 0,
    text = 0,
    images = 0;
  function valid(list: unknown, depth: number): boolean {
    if (!Array.isArray(list) || depth > MAX_PREVIEW_DEPTH) return false;
    return list.every((part) => {
      if (++parts > MAX_PREVIEW_PARTS) return false;
      if (typeof part === "string")
        return (text += part.length) <= MAX_NOTE_PREVIEW_CHARS;
      if (!part || typeof part !== "object" || !isPreviewTag(part.tag))
        return false;
      if (
        part.color !== undefined &&
        (typeof part.color !== "string" || !/^#[\da-f]{6}$/i.test(part.color))
      )
        return false;
      if (
        part.width !== undefined &&
        (!Number.isInteger(part.width) || part.width < 1 || part.width > 4096)
      )
        return false;
      if (
        part.image !== undefined &&
        (part.tag !== "image" ||
          ++images > MAX_PREVIEW_IMAGES ||
          typeof part.image !== "string" ||
          part.image.length > MAX_PREVIEW_IMAGE_LENGTH ||
          !/^data:image\/(png|webp|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(
            part.image,
          ))
      )
        return false;
      return (
        Object.keys(part).every((key) =>
          ["tag", "children", "image", "width", "color"].includes(key),
        ) && valid(part.children, depth + 1)
      );
    });
  }
  return valid(value, 0);
}
