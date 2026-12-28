import { THEME_TOKENS, themeTokenCss } from "../modules/markdown/theme-tokens";

// The editor iframe has its own document, separate from the Markdown toolbar.
export function ankiDialogCSS(theme: keyof typeof THEME_TOKENS) {
  return `
${themeTokenCss(".zmd-anki-dialog", THEME_TOKENS[theme])}
.zmd-anki-dialog {
  color-scheme: ${theme};
  box-sizing: border-box;
  width: min(428px, 100vw - 24px);
  max-width: none;
  inset-block-start: var(--zmd-editor-top-inset, 0px);
  max-height: calc(100vh - var(--zmd-editor-top-inset, 0px) - 16px);
  padding: 0;
  border: 1px solid var(--zmd-border);
  border-radius: 12px;
  background: var(--zmd-surface);
  color: var(--zmd-text);
  font: 13px/1.5 var(--zmd-font-ui);
  box-shadow: var(--zmd-menu-shadow), var(--zmd-shadow);
  overflow: auto;
  scrollbar-color: color-mix(in srgb, var(--zmd-text) 32%, transparent) transparent;
}
.zmd-anki-dialog::backdrop { background: rgb(0 0 0 / ${theme === "dark" ? 32 : 14}%); }
.zmd-anki-dialog :is(header, footer) {
  display: flex;
  align-items: center;
  gap: 8px;
}
.zmd-anki-dialog header {
  padding: 8px 10px 8px 16px;
  border-block-end: 1px solid var(--zmd-border);
  font-size: 20px;
}
.zmd-anki-dialog h2 { margin: 0; font-size: 14px; font-weight: 600; }
.zmd-anki-dialog section { padding: 16px 18px; }
.zmd-anki-dialog :is(label, h3) {
  display: block;
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 600;
}
.zmd-anki-dialog label span { color: var(--zmd-text-muted); font-weight: 400; }
.zmd-anki-dialog :is(input, button) {
  appearance: none;
  box-sizing: border-box;
  margin: 0;
  border-radius: var(--zmd-radius);
  color: inherit;
  font: inherit;
}
.zmd-anki-dialog input {
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--zmd-border-strong);
  background: var(--zmd-surface);
  text-overflow: ellipsis;
}
.zmd-anki-dialog input::placeholder { color: var(--zmd-text-muted); opacity: 1; }
.zmd-anki-dialog input:focus {
  outline: none;
  border-color: var(--zmd-text-muted);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--zmd-text) 7%, transparent);
}
.zmd-anki-dialog h3 { margin-block-start: 14px; }
.zmd-anki-passage {
  max-height: 9em;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  padding-inline: 6px;
  border: solid var(--zmd-surface-2);
  border-width: 9px 5px;
  border-radius: var(--zmd-radius);
  background: var(--zmd-surface-2);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
.zmd-anki-dialog [role="alert"]:not(:empty) {
  margin-top: 10px;
  color: var(--zmd-code-invalid);
  font-size: 12px;
}
.zmd-anki-dialog footer {
  justify-content: flex-end;
  flex-wrap: wrap;
  padding: 0 18px 16px;
}
.zmd-anki-dialog button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
}
.zmd-anki-dialog button:hover { background: var(--zmd-surface-2); }
.zmd-anki-dialog :is(button, .zmd-anki-passage):focus-visible {
  outline: 2px solid var(--zmd-text-muted);
  outline-offset: 2px;
}
.zmd-anki-dialog .zmd-anki-close {
  margin-inline-start: auto;
  padding: 0;
  width: 32px;
  font-size: 20px;
  font-weight: 400;
  color: var(--zmd-text-muted);
}
.zmd-anki-dialog .zmd-anki-remove {
  margin-inline-end: auto;
  padding: 0 6px;
  color: var(--zmd-text-muted);
}
.zmd-anki-dialog .zmd-anki-remove:hover { color: var(--zmd-code-invalid); }
.zmd-anki-dialog button[type="submit"] {
  min-width: 74px;
  color: var(--zmd-surface);
  background: var(--zmd-text);
  font-weight: 600;
}
.zmd-anki-dialog button[type="submit"]:hover {
  background: color-mix(in srgb, var(--zmd-text) 86%, var(--zmd-surface));
}
@media (max-height: 450px) {
  .zmd-anki-passage { max-height: 6em; }
}
@media (max-width: 340px), (max-height: 410px) {
  .zmd-anki-dialog header { padding: 4px 6px 4px 12px; }
  .zmd-anki-dialog section { padding: 10px 12px; }
  .zmd-anki-dialog h3 { margin-block-start: 8px; }
  .zmd-anki-dialog footer { padding: 0 12px 10px; gap: 4px; }
  .zmd-anki-dialog footer button { padding: 0 8px; }
}
@media (max-height: 360px) {
  .zmd-anki-passage { max-height: 3em; }
  .zmd-anki-dialog section { padding-block: 6px; }
  .zmd-anki-dialog :is(label, h3) { margin-block-end: 3px; }
  .zmd-anki-dialog input { height: 32px; }
  .zmd-anki-passage { border-block-width: 6px; }
}
`;
}
