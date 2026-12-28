# Scholar Sketch in MyToolkit

Adapted from [Scholar Sketch 0.2.34](https://github.com/l0o0/scholar-sketch/tree/fa9013e6dd6680746400194723cd87387bf09d80)
by l0o0 and contributors, licensed under AGPL-3.0-or-later. See LICENSE.

MyToolkit modifications, December 2026

- Embedded the runtime, editor, whiteboard, slides, renderer and assets as an
  npm workspace. Development demos and standalone release tooling are omitted.
- Used MyToolkit's plugin ID and bootstrap for registration and cleanup. Kept
  Scholar Sketch's API, preference keys, file formats and local storage paths.
- Applied the upstream Lezer patch during bundling. The example whiteboard
  remains available from Help and is no longer created on first launch.
- Added selection links and temporary passage navigation for PDF, EPUB,
  HTML and Markdown using the shared Zotero Agent citation module.
- Restored the Markdown editor when reselecting a library attachment, skipped
  unchanged sidebar saves, and made Escape and side margin clicks render
  the active block.
- Made it possible to continue writing below a final Markdown table by
  typing after a paste or clicking below the last row.
- Added Markdown Anki card authoring, reading and editing controls, attachment
  tagging on save and navigation to a specific card block.

Source for the combined plugin is available in the
[MyToolkit repository](https://github.com/chs33/my-zotero-toolkit).
