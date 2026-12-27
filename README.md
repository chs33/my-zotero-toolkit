# My Zotero → Anki Toolkit

This project is a Zotero plugin that collects tagged notes/annotations and keeps Anki cards in sync through AnkiConnect. It tracks sync state, detects card changes, and updates the native cloze-backed “Zotero” note type with a clean card layout (parent bubble, inline/bulk code styling, math-friendly fonts, etc.).

## Installation

1. Download [`my-toolkit.xpi`](https://github.com/chs33/my-zotero-toolkit/releases/latest/download/my-toolkit.xpi) from the latest GitHub release.
2. In Zotero, open **Tools → Plugins**.
3. Click the gear menu, choose **Install Plugin From File...**, and select the downloaded `.xpi` file.

After installation, Zotero checks the GitHub-hosted update manifest for future releases automatically.

## Scholar Sketch

On Zotero 9 and 10, MyToolkit includes [Scholar Sketch](https://github.com/l0o0/scholar-sketch)
by l0o0 and contributors. Install only the MyToolkit XPI. If you already use
the standalone Scholar Sketch plugin, disable it and restart Zotero to switch
to the bundled copy. MyToolkit skips its copy when the standalone plugin is
active at startup. Both use the same Scholar Sketch preferences and data.

- Choose **Scholar Sketch → New Markdown Note…** to write a note. Select a
  paper first to attach the note to it. Type `[[` to link notes and papers.
- Single-click a Markdown attachment in the library to edit it in the right
  pane. Double-click to open it separately. In live editing mode, press
  **Esc** to hide the cursor and render the current block. Click back into
  the note to resume editing.
- Choose **Scholar Sketch → New Whiteboard…** and drag papers or annotations
  onto the board. You can also create slide decks from a board outline.
- Use **Help → Scholar Sketch: Create Example Whiteboard** for a tutorial.
  MyToolkit leaves your library unchanged by the tutorial until you request it.
- Open **Settings → Scholar Sketch** for editing preferences, shortcuts and
  local MCP connections. On Zotero 10 the MCP endpoint uses Zotero's local
  HTTP server. Access requires a grant.

### Opening a source from a Markdown answer

In [Zotero Agent](https://github.com/chs33/zotero-mcp/blob/main/docs/chat-plugin.md#markdown-notes-and-citations),
choose **Save as Markdown** and then **Open**. A paper chat saves a stored
attachment under the paper. A library chat creates a standalone file.
**Save as note** continues to create a native Zotero note. Click a citation
in reading mode or use **Cmd-click** on macOS or **Ctrl-click** on Windows and
Linux while editing. MyToolkit also handles quote links from external apps,
ordinary hyperlinks in Zotero notes and Agent chat. A unique match flashes in
the PDF, EPUB, HTML snapshot or Markdown attachment without adding an annotation.
Missing and ambiguous quotes leave the passage unmarked.

To cite a passage, select its words in Zotero’s reader and choose **Copy passage
link** or **Copy as Markdown**. In Scholar Sketch’s editor and reading mode,
use **Link** or **MD** in the selection popup. Both include the selected words
in the URL. A Markdown jump uses the open editor’s current text without saving it.
For Markdown passage support, use the bundled Scholar Sketch.

On iPhone or iPad, sync the Markdown file and source attachments to the
[Capture-bot reader host](https://github.com/chs33/capture_bot#markdown-notes-on-iphone-and-ipad).
Open **Zotero Reader → Markdown notes** at `/zotero/notes`, search by paper or
note title and tap a citation. The browser highlights the source without a
desktop plugin on the phone. Both readers use the same
[Markdown citation format](https://github.com/chs33/zotero-mcp/blob/main/docs/markdown-citations.md).
Keep the full link destination when editing a citation, including the encoded
position and quote.

### Editing notes beside a whiteboard

Double-click a text card, local note, or linked Markdown card to open
Scholar Sketch’s Markdown editor in the right panel. Text cards and local
notes save directly in the canvas, keeping their positions and connections.
Linked Markdown notes save to the original attachment. Double-click a native
Zotero note to open Zotero’s editor in the same panel.

You can pan and zoom the board while the editor is open. Drag the divider
to resize the panel, double-click another note to switch, or use **×** or
**Escape** to close. The panel saves pending edits before switching notes.

### Native Zotero notes on a whiteboard

Drag a standalone or child note from the library onto a whiteboard, or choose
**Add Zotero materials** and select the note. Zotero handles saving, rich
formatting, embedded images, citations, and PDF annotations. Read-only notes
open in view mode.

The board stores a reference. Cards preview headings, lists, emphasis, quotes,
tables, math, highlights, citations, and up to four local embedded images.
Previews refresh on Zotero item changes, including sync updates. Double-click
for the complete note. Previews do not load images from external sites.
Older cards keep a collapsible **Earlier canvas copy** for recovering edits made
before live editing. After reviewing it, use **Discard earlier canvas copy** in
the card properties to remove it. This leaves the Zotero note unchanged.

Right-click a text-only card and choose **Convert to Zotero note**. The text is
saved literally, including any Markdown syntax. The new note shares the board’s
parent or collections. The card keeps its position, size, and connections.
Undoing the conversion only restores the canvas card. The new note remains in
Zotero. Cards with embedded files or references are excluded to avoid data loss.

Markdown and whiteboard files are Zotero attachments. Anki sync continues to
read tagged native notes and annotations.

### Building from source

Use Node.js 24 and run `npm ci` followed by `npm run build` from the repository
root. The result is one `.scaffold/build/my-toolkit.xpi`. The npm workspace in
[`vendor/scholar-sketch`](vendor/scholar-sketch/NOTICE.md) contains the
upstream runtime, attribution, and build adaptations.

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

## Logseq DB Collection Pages

Selecting a Zotero collection shows its linked Logseq pages below the item count
in the right-hand pane while no item is selected. Click a page title to open it
in Logseq. Multiple selected collections show the combined list without duplicate
pages; selecting an item restores Zotero's normal item view.

The defaults are graph **logseq-notes** and property **Zotero Collection**.
The property can contain multiple values, each holding a collection URL or a
Markdown collection link copied by this plugin, for example:
`[Collection label](zotero://select/library/collections/ABCD1234)`.
Only the URL's library scope and collection key are matched. Collection labels
are ignored, so renaming a collection does not break the link. Pages linked only
to a subcollection are shown when that subcollection is selected.

The plugin queries the local **Logseq DB CLI** using read-only queries; a separate
Logseq HTTP API setup is not needed. In **Settings → MyToolkit → Logseq DB**, you
can enable or disable the panel and change the graph, property, or CLI executable
path. An empty CLI path checks `~/.local/bin/logseq` and then `PATH`. The CLI must
be installed separately and able to query the graph on this computer.

Results are cached for 15 seconds when switching collections. Use **Refresh** in
the panel to reload after editing the property in Logseq. If the CLI is unavailable
or a query fails, the panel shows a retryable error and leaves Zotero usable.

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

### Card Start Marker

- A standalone `---` line starts card content for that note/annotation (three or more hyphens).
- Everything above the first marker, and the marker itself, is ignored during card extraction. Keep personal comments or scratch text above it and the question/answer below it.
- In notes, the horizontal rule Zotero creates from `---` also acts as the marker. In annotations, put `---` on its own unformatted line. Keep markers outside code blocks.
- Without a marker, the whole item is parsed as before. `===` is ordinary text and no longer stops parsing.

## Tips & Limitations

- Each Zotero item produces exactly one card. Split complex material into multiple notes/annotations if you need multiple QA pairs.

- The Anki note type is “Zotero” and must be the plugin's cloze-backed model with fields `Text`, `Extra`, `ZoteroCardID`, and `ZoteroLink`. If you still have the old front/back `Zotero` note type, delete it in Anki before syncing. Decks are created automatically as needed, starting with `Default` unless a card or parent `deck/...` tag, a `1. Project` subcollection, or a `4. Archive` subcollection selects another deck. Customize styling in `src/modules/ankiConnector.ts` if you need different fonts/colors.

## Q&A

Q: What if i move to a new computer and use this plugin first time on that computer(so i don't have anki-sync-state.json), what will happen if hit sync button?

A: it will create a new anki-sync-state.json with last sync time 0, and looking for all card-tagged note/annotation after 0, which means every thing, and treat them as all updated item and upsert them. So it is equivalently to full resync tot he anki.

## Publishing a Release

Push your committed changes to `main` to publish a release automatically:

```bash
git push origin main
```

GitHub Actions increments the patch version in `package.json` and
`package-lock.json`, builds the plugin, and then pushes a release commit and
version tag back to `main`. It publishes `my-toolkit.xpi` to the versioned GitHub
release and refreshes the update manifest used by installed copies. Zotero
installs the newer version on its next update check when automatic plugin
updates are enabled.

The workflow uses GitHub's built-in `GITHUB_TOKEN`; no personal access token is
needed. Repository rules must allow that token to push the release commit to
`main` and create version tags. These bot pushes do not trigger another release.
Run `git pull --rebase origin main` before making your next changes to pick up the
automatic version commit.

Releases run one at a time to protect the shared update manifest. Superseded
`main` commits are skipped in favor of the latest push. If `main` advances during
the build, the release commit and tag are rejected together, and the newer
push's workflow handles the release.

Version tags still trigger releases. For a minor, major, or explicit version,
run `npm run release -- minor`, `npm run release -- major`, or, for example,
`npm run release -- 3.2.0` from a clean, up-to-date `main` branch. A commit that
already has its matching version tag is handled by the tag workflow without an
extra patch bump.

If a version tag exists but publication failed, open **Actions → Release → Run
workflow** on GitHub and enter that tag, such as `v3.1.10`. If a partial GitHub
release already exists for that tag, delete that incomplete versioned release
before retrying; keep the tag and the separate **Release Manifest** release.
