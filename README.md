# My Zotero → Anki Toolkit

This project is a Zotero plugin that collects tagged notes/annotations and keeps Anki cards in sync through AnkiConnect. It tracks sync state, detects card changes, and updates the “Zotero” note type with a clean card layout (parent bubble, inline/bulk code styling, math-friendly fonts, etc.).

## Workflow

1. **Tag your Zotero content** – any note or annotation with the `#card` tag is considered a candidate. Only one card is produced per item.
2. **Review the diff** – the confirm dialog summarizes new/changed/deleted cards before anything is sent to Anki.
3. **AnkiConnect operations** – the target deck and note type are created or updated if missing, cards are upserted (existing `ZoteroCardID`s are updated, not duplicated), and deletions propagate.
4. **State tracking** – `anki-sync-state.json` stores card IDs and last-modified timestamps so subsequent runs only fetch changed items.
5. **Validate coverage** – use *Tools → Validate Cards in Anki* at any time to confirm that every `#card` annotation/note already exists in Anki (missing items are summarized in a dialog).

## Create a Card

unordered list item signals the start of the answer to question, which is write at the beginning before unordered list item content

Cards go into Anki’s `Default` deck unless the Zotero note/annotation has a deck routing tag. Use `deck/some_deck_name` to send that card to `some_deck_name`. For example, a Zotero item tagged with both `card` and `deck/biology` syncs into the Anki deck `biology`.

Deck routing tags are sync metadata only: `card` and `deck/...` are not copied into Anki as normal note tags. If the deck tag changes later, the next card update moves the existing Anki card to the new deck.

### Example


```
what does np.sum([1, 2, 3]) do
- returns **6**
- works with `$n`-dim vectors
```

## Authoring Syntax

The parser preserves Zotero’s rich content for notes and adds light markdown support for annotations. The following constructs are supported on both the question and answer sides.

### Emphasis & Links

- `**bold**` or `<strong>bold</strong>`
- `*italic*` or `<em>italic</em>`
- Safe links (`http`, `https`, `mailto`, `zotero`, `zotero-select`, `zotero-open-pdf`) survive as clickable anchors.

### Math

- **Inline math** – Surround math with `$…$`; 
- **display math** – (`$$…$$`) works too via MathJax conversion.

### Code

- **Inline code** – Use backticks (`` `snippet` ``); rendered as a grey pill.
- **Code blocks** – either triple backticks or Zotero’s `<pre>` blocks. Multi-line code renders in a single rounded bubble that spans the full block.


## Tips & Limitations

- Each Zotero item produces exactly one card. Split complex material into multiple notes/annotations if you need multiple QA pairs.

- The Anki note type is “Zotero”. Decks are created automatically as needed, starting with `Default` unless a `deck/...` tag selects another deck. Customize styling in `src/modules/ankiConnector.ts` if you need different fonts/colors.

## Q&A
Q: What if i move to a new computer and use this plugin first time on that computer(so i don't have anki-sync-state.json), what will happen if hit sync button?

A: it will create a new anki-sync-state.json with last sync time 0, and looking for all card-tagged note/annotation after 0, which means every thing, and treat them as all updated item and upsert them. So it is equivalently to full resync tot he anki.
