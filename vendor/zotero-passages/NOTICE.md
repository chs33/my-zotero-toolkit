# Zotero Agent passage support

Vendored from the companion zotero-mcp/plugin source under AGPL-3.0-or-later.
Run `sh vendor/zotero-passages/sync.sh /path/to/zotero-mcp` to update the shared
passage sources, SVG sanitizer, and URL cases together. Test both packages before release.

MyToolkit extends `zotero/links.ts` and `zotero/navigation.ts` with the
Markdown `block=card-…` target. Preserve these changes when refreshing from
upstream and run `node --test test/*.node.mjs` from the repository root.
