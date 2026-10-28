# My Zotero → Anki Toolkit

This project is a Zotero plugin that collects tagged notes/annotations and keeps Anki cards in sync through AnkiConnect. It tracks sync state, detects card changes, and updates the native cloze-backed “Zotero” note type with a clean card layout (parent bubble, inline/bulk code styling, math-friendly fonts, etc.).

## Installation

1. Download [`my-toolkit.xpi`](https://github.com/chs33/my-zotero-toolkit/releases/latest/download/my-toolkit.xpi) from the latest GitHub release.
2. In Zotero, open **Tools → Plugins**.
3. Click the gear menu, choose **Install Plugin From File...**, and select the downloaded `.xpi` file.

After installation, Zotero checks the GitHub-hosted update manifest for future releases automatically.

## Workflow

1. **Tag your Zotero content** – any note or annotation with the `#card` tag is considered a candidate. Only one card is produced per item.
2. **Review the diff** – the confirm dialog summarizes new/changed/deleted cards before anything is sent to Anki.
3. **AnkiConnect operations** – the target deck and note type are created or updated if missing, cards are upserted (existing `ZoteroCardID`s are updated, not duplicated), and deletions propagate.
4. **State tracking** – `anki-sync-state.json` stores card IDs and last-modified timestamps so subsequent runs only fetch changed items.
5. **Validate coverage** – use _Tools → Validate Cards in Anki_ at any time to confirm that every `#card` annotation/note already exists in Anki (missing items are summarized in a dialog).
6. **Force a full update** – use _Tools → Update All Cards in Anki_ to upsert every current `#card` annotation/note, ignoring the last sync time.

## Copy Collection and Item Links

Select a collection in Zotero's left-hand collections pane and press
**Ctrl+C** (Windows/Linux) or **Cmd+C** (macOS). The plugin copies the
collection as a Markdown link such as
`[Collection Name](zotero://select/library/collections/ABCD1234)`, ready to
paste into a note or another application. Opening the URL selects that
collection in Zotero.

Zotero 10 supports selecting multiple collection rows. If multiple collections
are selected, the plugin copies one Markdown link per line. Copy shortcuts
elsewhere in Zotero keep their normal behavior.

The same shortcut copies item links when the items pane has focus. If multiple
items are selected, the plugin copies one Markdown link per line. Opening a
copied URL selects that item in its Zotero library.

## Automatic Sync

The toolbar has two Anki controls:

- **Sync cards to Anki** uses the Anki icon and runs the manual sync flow. It still shows the diff confirmation dialog before writing to Anki.
- **Automatic Anki sync** uses a switch icon. The grey switch means automatic sync is off, and the green switch means it is on.

When automatic sync is on, Zotero item, tag, and collection membership changes schedule a silent sync after a 10-second debounce, including matching data-layer changes pulled down from Zotero on another device. Item add/modify notifications are ignored unless the changed item is a note or annotation tagged `#card`; tag, collection, deletion, and trash notifications stay conservative so removed cards and deck-route changes still propagate. The plugin updates local Anki first and then calls AnkiConnect's AnkiWeb sync action. It saves `anki-sync-state.json` only after both steps succeed, so if Anki is closed, AnkiConnect is unavailable, or AnkiWeb sync needs user action, the same pending changes can be retried later.

Automatic sync requires Zotero and Anki to be open, AnkiConnect to be reachable on `localhost` at the configured plugin port (`8765` by default), and Anki to already be signed in to AnkiWeb. If a sync fails, the plugin logs the error without showing a modal alert and retries while automatic sync remains on.

## Create a Card

unordered list item signals the start of the answer to question, which is write at the beginning before unordered list item content

The Anki note type is a single native cloze model named `Zotero`. Existing Q&A notes are converted to cloze cards internally: the question stays visible, and the answer is wrapped as a `c1` cloze.

Cards go into Anki’s `Default` deck unless a more specific deck can be inferred. Deck selection uses this priority:

1. A Zotero deck routing tag wins. Use `deck/some_deck_name` to send that card to `some_deck_name`. For example, a Zotero item tagged with both `card` and `deck/biology` syncs into the Anki deck `biology`.
2. Without a `deck/...` tag on the note/annotation, a `deck/some_deck_name` tag on its attachment or parent item sends the card to `some_deck_name`.
3. Without a `deck/...` tag, if the note/annotation, its attachment, or its parent item belongs to a subcollection under `1. Project`, the card syncs into `1.Project::subcollection_name`.
4. Without a `deck/...` tag or `1. Project` route, if the note/annotation, its attachment, or its parent item belongs to a subcollection under `4. Archive`, the card syncs into `~archived::subcollection_name`.
5. If none of the routing rules apply, the card syncs into `Default`.

Deck routing tags are sync metadata only: `card` and `deck/...` are not copied into Anki as normal note tags. If the card or parent deck tag changes later, the next card update moves the existing Anki card to the new deck.

### Example

```
what does np.sum([1, 2, 3]) do
- returns **6**
- works with `$n`-dim vectors
```

This becomes one native cloze card where the question is visible and the answer bullets are hidden until the back.

## Authoring Syntax

The parser preserves Zotero’s rich content for notes and adds light markdown support for annotations. The following constructs are supported on both the question and answer sides.

### Emphasis & Links

- `**bold**` or `<strong>bold</strong>`
- `*italic*` or `<em>italic</em>`
- Safe links (`http`, `https`, `mailto`, `zotero`, `zotero-select`, `zotero-open-pdf`) survive as clickable anchors.

### Cloze

- Wrap question text in `{{...}}` to create native Anki cloze deletions.
- Multiple implicit clozes all use `c1`: `The {{hippocampus}} supports {{memory consolidation}}.`
- Use explicit Anki numbering when you want separate cards: `The {{c1::hippocampus}} supports {{c2::memory consolidation}}.`
- If a question contains cloze syntax, answer bullets are kept as back-side extra content instead of becoming another cloze.
- Cloze syntax inside inline code or code blocks is left unchanged.

### Math

- **Inline math** – Surround math with `$…$`;
- **display math** – (`$$…$$`) works too via MathJax conversion.

### Code

- **Inline code** – Use backticks (`` `snippet` ``); rendered as a grey pill.
- **Code blocks** – either triple backticks or Zotero’s `<pre>` blocks. Multi-line code renders in a single rounded bubble that spans the full block.

### Stop Marker

- A standalone `===` line stops parsing for that note/annotation.
- Anything after `===` is ignored during card extraction, so you can keep private comments or sync-irrelevant scratch text below it.

## Tips & Limitations

- Each Zotero item produces exactly one card. Split complex material into multiple notes/annotations if you need multiple QA pairs.

- The Anki note type is “Zotero” and must be the plugin's cloze-backed model with fields `Text`, `Extra`, `ZoteroCardID`, and `ZoteroLink`. If you still have the old front/back `Zotero` note type, delete it in Anki before syncing. Decks are created automatically as needed, starting with `Default` unless a card or parent `deck/...` tag, a `1. Project` subcollection, or a `4. Archive` subcollection selects another deck. Customize styling in `src/modules/ankiConnector.ts` if you need different fonts/colors.

## Q&A

Q: What if i move to a new computer and use this plugin first time on that computer(so i don't have anki-sync-state.json), what will happen if hit sync button?

A: it will create a new anki-sync-state.json with last sync time 0, and looking for all card-tagged note/annotation after 0, which means every thing, and treat them as all updated item and upsert them. So it is equivalently to full resync tot he anki.

## Publishing a Release

The GitHub Actions release workflow publishes an installable `.xpi` whenever a version tag is pushed. From a clean `main` branch, run:

```bash
npm run release -- patch
```

Use `minor`, `major`, or an explicit version such as `3.2.0` instead of `patch` when appropriate. The command updates the version, creates a release commit and tag, and pushes them. GitHub Actions then builds the add-on, attaches `my-toolkit.xpi` to the versioned GitHub release, and refreshes the update manifest used by installed copies.

If a tag was pushed but its release did not finish, open **Actions → Release → Run workflow** on GitHub and enter the existing tag, such as `v3.1.5`.
