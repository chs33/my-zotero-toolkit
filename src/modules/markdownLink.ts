export function buildMarkdownLink(label: string, url: string): string {
  const escapedLabel = label
    .replace(/\\/g, "\\\\")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
  return `[${escapedLabel}](${url})`;
}
