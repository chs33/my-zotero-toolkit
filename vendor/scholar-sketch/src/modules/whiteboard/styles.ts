export function injectWhiteboardStyles(win: Window) {
  const doc = win.document;
  const id = `${addon.data.config.addonRef}-whiteboard-styles`;
  doc.getElementById(id)?.remove();

  const style = doc.createElement("style");
  style.id = id;
  style.textContent = `
.zotero-whiteboard-tab-content {
  /* Contain the absolute positioning inherited from the Markdown theme root. */
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}
.zotero-whiteboard-root {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: 100%;
  background: var(--zmd-bg, #fbfbfc);
  color: var(--zmd-text, #111827);
  font-family: var(--zmd-font-ui, system-ui, sans-serif);
}
.zotero-whiteboard-toolbar {
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 4px 30px 4px 34px;
  border-bottom: 1px solid var(--zmd-border, #e5e7eb);
  box-sizing: border-box;
}
.zotero-whiteboard-title {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 500;
  color: var(--zmd-text-muted, #6b7280);
}
.zotero-whiteboard-actions {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
  margin-left: 12px;
}
.zotero-whiteboard-btn {
  appearance: none;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--zmd-border, #e5e7eb);
  border-radius: 6px;
  background: var(--zmd-surface, #fff);
  color: var(--zmd-text, #111827);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.zotero-whiteboard-btn:hover {
  background: var(--zmd-surface-2, #f3f4f6);
}
.zotero-whiteboard-host,
.zmd-whiteboard-wrap {
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  display: flex;
}
.zmd-whiteboard-iframe {
  flex: 1 1 auto;
  min-height: 0;
}
.zmd-board-note-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: none;
  box-sizing: border-box;
  width: var(--zmd-note-panel-width, clamp(320px, 38%, 560px));
  max-width: 85%;
  min-height: 0;
  border-inline-start: 1px solid var(--zmd-border, #8885);
  background: var(--zmd-surface, Canvas);
  color: var(--zmd-text, CanvasText);
  font: 13px system-ui, sans-serif;
}
.zmd-board-note-panel > header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px 6px 14px;
  border-bottom: 1px solid var(--zmd-border, #8885);
}
.zmd-board-note-panel > header strong {
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.zmd-board-note-panel > header small {
  color: var(--zmd-muted, inherit);
  max-width: 50%;
}
.zmd-board-note-panel > header button {
  appearance: none;
  border: none;
  background: transparent;
  color: inherit;
  font-size: 18px;
  border-radius: 5px;
  cursor: pointer;
  width: 26px;
  height: 26px;
  padding: 0;
}
.zmd-board-note-panel > header button:hover {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.zmd-board-note-divider {
  position: absolute;
  inset: 0 auto 0 -4px;
  width: 8px;
  z-index: 2;
  cursor: col-resize;
  touch-action: none;
}
.zmd-board-note-divider:is(:hover, :active, :focus-visible) {
  background: linear-gradient(90deg, transparent 3px, var(--zmd-accent, #477dde) 3px 5px, transparent 5px);
}
.zmd-board-note-panel-body,
.zmd-board-note-panel-body > .zmd-native-note-editor,
.zmd-board-note-panel-body > .zmd-sidebar,
.zmd-board-note-panel-body .zmd-sidebar-editor-host {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1 1 auto;
  min-block-size: 0;
  max-block-size: none;
  block-size: auto;
}
.zmd-board-note-panel-body, .zmd-board-note-panel-body > .zmd-native-note-editor {
  overflow: hidden;
}
`;
  doc.documentElement.appendChild(style);
}
