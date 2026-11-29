export interface LogseqPage {
  title: string;
  uuid: string;
}

export interface LogseqCollectionLink {
  page: LogseqPage;
  url: string;
}

// Resolve the property by name rather than embedding one graph's generated ident.
// DB graph property values are references to nodes containing the link text.
export const LOGSEQ_COLLECTION_QUERY = `[:find
  (pull ?page [:block/title :block/uuid]) ?link
  :in $ ?propertyName
  :where
  [?property :block/name ?propertyName]
  [?property :db/ident ?attribute]
  [?page ?attribute ?value]
  [?page :block/name]
  [(missing? $ ?page :block/page)]
  [?value :block/title ?link]]`;

export function normalizeCollectionURL(value: string): string | null {
  const match = value
    .trim()
    .match(
      /^zotero:\/\/select\/(library|groups\/[1-9]\d*)\/collections\/([A-Z0-9]{8})\/?$/,
    );
  return match ? `zotero://select/${match[1]}/collections/${match[2]}` : null;
}

export function extractCollectionURLs(value: string): string[] {
  const urls = new Set<string>();
  const plain = normalizeCollectionURL(value);
  if (plain) urls.add(plain);

  // Read Markdown destinations only. A collection name, even one containing a
  // Zotero URL, must never be used to identify the linked collection.
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "\\") {
      i++;
      continue;
    }
    if (value[i] === "[") {
      depth++;
      continue;
    }
    if (value[i] !== "]" || !depth) continue;
    if (--depth) continue;
    const match = value
      .slice(i + 1)
      .match(/^\(\s*(?:<([^<>]*)>|([^\s)]+))(?:\s+"[^"]*")?\s*\)/);
    if (match) {
      const url = normalizeCollectionURL(match[1] ?? match[2]);
      if (url) urls.add(url);
      i += match[0].length;
    }
  }
  return [...urls];
}

export function parseLogseqCollectionLinks(
  output: string,
): LogseqCollectionLink[] {
  const response = JSON.parse(output);
  if (response.status !== "ok" || !Array.isArray(response.data?.result)) {
    throw new Error(response.error?.message || "Invalid Logseq query response");
  }

  const links: LogseqCollectionLink[] = [];
  for (const row of response.data.result) {
    const [node, value] = row;
    if (
      typeof node?.["block/title"] !== "string" ||
      typeof node?.["block/uuid"] !== "string" ||
      typeof value !== "string"
    ) {
      throw new Error("Unexpected Logseq collection property value");
    }
    for (const url of extractCollectionURLs(value)) {
      links.push({
        page: { title: node["block/title"], uuid: node["block/uuid"] },
        url,
      });
    }
  }
  return links;
}

export function pagesForCollections(
  links: LogseqCollectionLink[],
  collectionURLs: string[],
): LogseqPage[] {
  const urls = new Set(collectionURLs.map(normalizeCollectionURL));
  const pages = new Map<string, LogseqPage>();
  for (const link of links) {
    if (urls.has(link.url)) pages.set(link.page.uuid, link.page);
  }
  return [...pages.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export function buildLogseqPageURL(graph: string, uuid: string): string {
  return `logseq://graph/${encodeURIComponent(graph)}?block-id=${encodeURIComponent(uuid)}`;
}
