// src/modules/validationDialog.ts

import { CardItemInfo } from "./types";

declare const ztoolkit: any;

interface ValidationDialogData {
    missing: CardItemInfo[];
    _lastButtonId?: string;
    unloadLock?: {
        promise: Promise<void>;
        resolve: () => void;
    };
}

export class ValidationDialog {
    async showMissing(missing: CardItemInfo[], total: number): Promise<void> {
        const dialogData: ValidationDialogData = { missing };
        const htmlContent = this.buildHtmlContent(missing, total);

        const dialogHelper = new ztoolkit.Dialog(2, 1)
            .setDialogData(dialogData)
            .addCell(0, 0, {
                tag: "div",
                id: "validation-dialog-content",
                properties: { innerHTML: htmlContent },
                styles: {
                    maxHeight: "450px",
                    overflow: "auto",
                    padding: "10px",
                    minWidth: "420px",
                },
                listeners: [{
                    type: "click",
                    listener: (e: Event) => {
                        const target = e.target as HTMLElement;
                        if (target.classList.contains("card-link")) {
                            e.preventDefault();
                            const itemId = target.getAttribute("data-item-id");
                            if (itemId) {
                                this.jumpToItem(Number(itemId));
                            }
                        }
                    },
                }],
            });

        dialogHelper.addButton("Close", "close");

        dialogHelper.open("Missing Anki Cards", {
            centerscreen: true,
            resizable: true,
            fitContent: true,
            noDialogMode: true,
            alwaysRaised: false,
        });

        if (dialogData.unloadLock?.promise) {
            await dialogData.unloadLock.promise;
        }
    }

    private buildHtmlContent(missing: CardItemInfo[], total: number): string {
        const parts: string[] = [];

        parts.push(`
      <style>
        .validation-dialog {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
          font-size: 12px;
          color: #1f1f1f;
        }
        .validation-dialog h2 {
          margin: 0 0 12px 0;
          font-size: 16px;
          font-weight: 600;
        }
        .validation-dialog p {
          margin: 0 0 12px 0;
          color: #444;
          line-height: 1.4;
        }
        .validation-dialog ul {
          list-style: none;
          padding: 0;
          margin: 0;
        }
        .validation-dialog li {
          display: flex;
          flex-direction: column;
          gap: 4px;
          margin-bottom: 8px;
          padding: 6px 8px;
          border-radius: 6px;
          border: 1px solid #e1e5ea;
          background: #fdf8f0;
        }
        .validation-dialog .item-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .validation-dialog .item-label {
          flex: 1;
          font-weight: 500;
          min-width: 0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .validation-dialog .item-key {
          font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
          font-size: 11px;
          color: #666;
        }
        .validation-dialog .card-link {
          color: #1976d2;
          text-decoration: none;
          font-size: 12px;
          cursor: pointer;
          white-space: nowrap;
        }
        .validation-dialog .card-link:hover {
          text-decoration: underline;
        }
      </style>
    `);

        parts.push('<div class="validation-dialog">');
        parts.push(`<h2>${missing.length} of ${total} card-tagged annotations/notes are missing in Anki</h2>`);
        parts.push("<p>Select a row to jump to the Zotero item and fix the card before re-running validation.</p>");

        parts.push("<ul>");
        missing.forEach((item) => {
            const label = this.escapeHtml(item.label || item.key);
            const key = this.escapeHtml(item.key);
            parts.push(`
        <li>
          <div class="item-row">
            <span class="item-label" title="${label}">${label}</span>
            <span class="item-key">${key}</span>
          </div>
          <div class="item-row">
            <a href="#" class="card-link" data-item-id="${item.itemId}">Jump to item</a>
          </div>
        </li>
      `);
        });
        parts.push("</ul>");
        parts.push("</div>");

        return parts.join("\n");
    }

    private jumpToItem(itemId: number) {
        try {
            const zoteroPane = Zotero.getActiveZoteroPane();
            if (zoteroPane) {
                zoteroPane.selectItem(itemId);
            } else {
                ztoolkit.log("[ValidationDialog] Could not get Zotero pane");
            }
        } catch (e) {
            ztoolkit.log(`[ValidationDialog] Error jumping to item: ${e}`);
        }
    }

    private escapeHtml(text: string): string {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
}
