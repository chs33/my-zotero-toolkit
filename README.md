# My Zotero → Anki Toolkit

This project is a Zotero plugin that collects tagged notes, annotations and Markdown card blocks and keeps Anki cards in sync through AnkiConnect. It tracks sync state, detects card changes, and updates the native cloze-backed “Zotero” note type with a clean card layout (parent bubble, inline/bulk code styling, math-friendly fonts, etc.).

## Installation

1. Download [`my-toolkit.xpi`](https://github.com/chs33/my-zotero-toolkit/releases/latest/download/my-toolkit.xpi) from the latest GitHub release.
2. In Zotero, open **Tools → Plugins**.
3. Click the gear menu, choose **Install Plugin From File...**, and select the downloaded `.xpi` file.

After installation, Zotero checks the GitHub-hosted update manifest for future releases automatically.

## Default attachment

Right-click a file under a library item and choose **Set as Default Attachment**.
Double-clicking the parent opens that file through Zotero. Any stored or linked
file can be the default. Choosing another file replaces the previous choice for
that parent. The choice is saved in your local Zotero profile.

Choose **Clear Default Attachment** on the current default to restore automatic
selection. If no default is set, or if you trash or move the chosen attachment
to another item, MyToolkit prefers PDF, then EPUB, HTML, and Markdown. Zotero
breaks ties and handles items without any of these formats as usual.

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
  **Esc** or click either blank side margin to hide the cursor and render
  the current block. Click back into the note to resume editing.
- Paste a Markdown table at the end of a note in live editing mode and keep
  typing to start a paragraph. You can also click below the last row to
  write there. Use the **+** at the bottom right to add a row.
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

Markdown and whiteboard files are Zotero attachments. You can
[make Anki cards from selected Markdown passages](#anki-cards-in-markdown-attachments).
Whiteboard content stays out of Anki.

### Building from source

Use Node.js 24 and run `npm ci` followed by `npm run build` from the repository
root. The result is one `.scaffold/build/my-toolkit.xpi`. The npm workspace in
[`vendor/scholar-sketch`](vendor/scholar-sketch/NOTICE.md) contains the
upstream runtime, attribution, and build adaptations.

## Workflow

1. **Choose your cards.** Apply the Zotero tag `card` to a native note or annotation, or mark one or more passages in a Markdown attachment. Each native item or marked passage produces one Anki note.
2. **Save and sync.** Click **Sync cards to Anki** and review the proposed additions, edits and deletions.
3. **Keep review history.** AnkiConnect looks up each note by `ZoteroCardID` and updates existing notes in place. The plugin creates missing decks and the note type as needed.
4. **Check coverage.** Use **Tools → Validate Cards in Anki** to find missing notes, including individual Markdown cards.
5. **Refresh everything.** Use **Tools → Update All Cards in Anki** to send all current cards again, even if they appear unchanged.

## Anki cards in Markdown attachments

Open a Markdown attachment in the bundled Scholar Sketch editor. Keep writing
ordinary research notes around the passages you want to study.

To mark a cloze, select text in Live Preview or Source mode and type `{{`.
For example, selecting `memory` and typing `{{` gives you `{{memory}}`.

1. Place the cursor in a question paragraph to include that paragraph and the
   following unordered list, including nested bullets. For a cloze, place the
   cursor in the paragraph containing `{{...}}`. For a custom range, select it.
2. Press **Ctrl+Shift+K** on Windows or Linux, or **Cmd+Shift+K** on macOS.
   You can also select text in a Markdown tab and click the **Anki icon** in
   the popup.
3. Check the passage in the dialog. Leave **Question** blank for Q&A or cloze.
   To use the entire passage as an answer, type a question. Click **Create**.
4. Save the attachment. Scholar Sketch adds the Zotero tag `card` when you add
   a card. All blocks in the attachment share its tags and deck routing.
   Use the normal manual or automatic Anki sync.

Hover over the **Anki icon** beside a card to see its stored question.
Click the icon or use the shortcut inside a card to edit the question.
Edit the passage directly in the note.

In Reading mode and on inactive lines in Live Preview, clozes show just their
text. Both `{{buy}}` and `{{c2::buy::verb}}` appear as “buy”. Edit the line or
switch to Source mode to see the full syntax. In Live Preview, press **Escape**
to render the line again.

**Remove card** keeps the passage and removes its markers and stored question.
The next sync deletes that Anki note, including its review history. Removing
the attachment's `card` tag deletes **all** its synced notes from Anki on the next sync.
Automatic sync applies deletions without a confirmation dialog.

### What the Markdown file stores

Switch to Source mode to see the comments. This example creates three
independent Anki notes. Short IDs are used here for readability.

```text
# Options

This introduction stays in my notes.

<!-- card:a3f2 -->
What does delta measure?
- The change in option price per unit change in the underlying price.
<!-- /card -->

<!-- card:b7e1 question="How does gamma relate to delta?" -->
Gamma measures how quickly delta changes as the underlying price moves.
<!-- /card -->

More research notes can go here.

<!-- card:c8d4 -->
A call option gives its holder the right to {{buy}} the underlying.
<!-- /card -->
```

Each block keeps its ID when you edit or reorder it. Move both comments with
the passage. When copying a card, create a new card from the body so it gets
a new ID. Cards cannot overlap or nest. If you author the comments externally,
give each ID 1–58 letters, digits or hyphens, starting with a letter or digit.
IDs are case-insensitive. Escape double quotes in a stored question as
`&quot;`. Add the Zotero tag `card` yourself when using an external editor.

With a blank **Question** field, the first Markdown block is the prompt.
The remaining blocks provide the answer, or extra context on a cloze.
For an answer containing paragraphs, a table, code or display math, select the
whole answer and type a question. The Anki renderer supports Markdown lists,
tables, links, fenced code, MathJax and local PNG, JPEG, GIF and WebP images
from the stored attachment's `assets/` directory. After replacing an image
under the same filename, use **Update All Cards in Anki** to resend it.
External images use their alternative text. If a reading-mode selection is ambiguous, select the passage
in the editor. Use Source mode to adjust exact boundaries around formatting.

### Returning to the passage from Anki

Click **➡️** on the Anki note to open the attachment in Zotero and briefly
highlight the marked text. The link identifies the block even if two passages
have identical wording. For example, the first card above in attachment
`ABCD1234` uses `zotero://open/library/items/ABCD1234?block=card-a3f2`.
Group links use `zotero://open/groups/42/items/ABCD1234?block=card-a3f2`.
The sync and validation dialogs also have an **Open source** link.
Opening a link uses the editor's current text. A missing or ambiguous block
leaves the attachment open without a highlight.

Each manual or [automatic sync](#automatic-sync) reads saved Markdown. The
plugin records a change fingerprint per block in `anki-sync-state.json`,
alongside native item timestamps. Edits to unrelated paragraphs or changes
in card order leave existing cards alone.
An unavailable file or malformed or duplicate card markers stop sync before
deletions. Download the file or repair the markers in Source mode, then retry.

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

With automatic sync on, the plugin checks for card changes **10 seconds after
the last relevant event**. All of these events share the same timer.

- Zotero starts with automatic sync enabled, or you turn it on.
- Relevant items, tags, or collection memberships change locally or through Zotero sync.
- Scholar Sketch saves a Markdown attachment tagged `card`.
- Zotero downloads a Markdown attachment tagged `card`. This catches WebDAV
  downloads that arrive after the item's metadata has already synced.
- Zotero finishes syncing. This checks saved Markdown even if Zotero sent no
  item change or file download notification.

If nothing changed, the check ends locally without contacting Anki. Otherwise,
the plugin updates local Anki, requests an AnkiWeb sync through AnkiConnect,
and saves `anki-sync-state.json` after both steps succeed. Failed automatic
syncs are logged silently and retried after 60 seconds while automatic sync
is on. A new event replaces a pending retry with the usual 10-second wait.

### Using an always-on server

Enable automatic Anki sync on one machine. Keep Zotero and Anki open there,
sign in to AnkiWeb, and make sure AnkiConnect is reachable on `localhost`
at the configured port (default `8765`). Set Zotero to download attachment
files **at sync time** so edits from other devices reach the server without
opening each file.

The plugin does not poll the filesystem. If you edit a file outside Zotero
and no notification follows, run **Sync cards to Anki** or wait for the next
Zotero sync to finish.

## Create a Card

In a native note or annotation, write the question first. Start an unordered list to begin the answer.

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

### Card Start Marker for Native Notes and Annotations

- A standalone `---` line starts card content for that note/annotation (three or more hyphens).
- Everything above the first marker, and the marker itself, is ignored during card extraction. Keep personal comments or scratch text above it and the question/answer below it.
- In notes, the horizontal rule Zotero creates from `---` also acts as the marker. In annotations, put `---` on its own unformatted line. Keep markers outside code blocks.
- Without a marker, the whole item is parsed as before. `===` is ordinary text and no longer stops parsing.

## Tips & Limitations

- Native notes and annotations each produce one Anki note. A Markdown attachment can contain multiple independent Q&A or cloze notes. Numbered clozes can produce multiple review cards from one Anki note.

- The Anki note type is “Zotero” and must be the plugin's cloze-backed model with fields `Text`, `Extra`, `ZoteroCardID`, and `ZoteroLink`. If you still have the old front/back `Zotero` note type, delete it in Anki before syncing. Decks are created automatically as needed, starting with `Default` unless a card or parent `deck/...` tag, a `1. Project` subcollection, or a `4. Archive` subcollection selects another deck. Customize styling in `src/modules/ankiConnector.ts` if you need different fonts/colors.

## Q&A

**What happens on a new computer without `anki-sync-state.json`?**

The first sync checks all tagged items and Markdown blocks. Matching
`ZoteroCardID` values update existing Anki notes. Only missing notes are added.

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
