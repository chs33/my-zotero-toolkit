#!/bin/sh
# Import a reviewed zotero-mcp plugin checkout. No runtime dependency on Agent.
set -eu
src=$(cd "$1/plugin" && pwd)
cd "$(dirname "$0")"
cp "$src/LICENSE" LICENSE
cp "$src/src/citation.ts" "$src/src/ui/diagram-svg.ts" "$src/src/ui/entities.ts" .
for file in links navigation passages quote; do
  cp "$src/src/zotero/$file.ts" zotero/
done
cp "$src/test/passage-links.json" ../../test/
