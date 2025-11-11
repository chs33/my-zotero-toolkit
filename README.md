# My Zotero → Anki Toolkit

This project is a Zotero plugin that collects tagged notes/annotations and keeps an Anki deck in sync through AnkiConnect. It tracks sync state, detects CRUD changes, and updates the “Zotero” note type with a clean card layout (parent bubble, inline/bulk code styling, math-friendly fonts, etc.).

## Workflow

1. **Tag your Zotero content** – any note or annotation with the `#card` tag is considered a candidate. Only one card is produced per item.
2. **Run the plugin** – `npm start` (or the scaffold runner you prefer) launches Zotero with this add‑on; click the sync entry in Zotero’s UI to start a run.
3. **Review the diff** – the confirm dialog summarizes new/changed/deleted cards before anything is sent to Anki.
4. **AnkiConnect operations** – deck/note type are created or updated if missing, cards are upserted (existing `ZoteroCardID`s are updated, not duplicated), and deletions propagate.
5. **State tracking** – `.scaffold/data/anki-sync-state.json` stores card IDs and last-modified timestamps so subsequent runs only fetch changed items.

## Authoring Syntax

The parser preserves Zotero’s rich content for notes and adds light markdown support for annotations. The following constructs are supported on both the question and answer sides.

### Basic Text

- **Paragraphs** – blank lines separate blocks; front/back layout keeps comfortable spacing.
- **Lists** – prefix lines with `-` (plain hyphen) or use Zotero’s unordered list. Ordered lists stay on the question side.
- **Inline math** – Surround math with `$…$`; display math (`$$…$$`) works too via MathJax conversion.

### Emphasis & Links

- `**bold**` or `<strong>bold</strong>`
- `*italic*` or `<em>italic</em>`
- Safe links (`http`, `https`, `mailto`, `zotero`, `zotero-select`, `zotero-open-pdf`) survive as clickable anchors.

### Code

- **Inline code** – Use backticks (`` `snippet` ``); rendered as a grey pill.
- **Code blocks** – either triple backticks or Zotero’s `<pre>` blocks. Multi-line code renders in a single rounded bubble that spans the full block.

### Example

```
Question (note body)
====================
How do I sum values in NumPy?

Answer (note or annotation content)
===================================
`import numpy as np`

```
```python
np.sum([1, 2, 3])
```
```

- returns **6**
- works with `$n`-dim vectors
```

## Tips & Limitations

- Each Zotero item produces exactly one card. Split complex material into multiple notes/annotations if you need multiple QA pairs.
- Empty content is skipped and logged; check the Zotero debug console if a card doesn’t appear.
- Math conversion is naive (simple `$…$` replacement). For heavy LaTeX, preview in Anki to ensure rendering looks right.
- Only the “Zotero” deck/note type is managed automatically; customize styling in `src/modules/ankiConnector.ts` if you need different fonts/colors.

Happy studying! PRs welcome if you extend the supported syntax or workflow.***
