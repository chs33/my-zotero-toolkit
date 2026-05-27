// src/modules/confirmDialog.ts

import { CardData, DiffResult } from "./types";
import { getAnkiConnectUrl } from "./ankiConnectConfig";
declare const ztoolkit: any;

interface ConfirmDialogData {
    diff: DiffResult;
    cardMap: Map<string, CardData>;
    _lastButtonId?: string;
    unloadLock?: {
        promise: Promise<void>;
        resolve: () => void;
    };
}

export class ConfirmDialog {
    /**
     * Show confirmation dialog with clickable links
     */
    async show(diff: DiffResult, allCards: CardData[]): Promise<boolean> {
        ztoolkit.log("[ConfirmDialog] Building dialog with clickable links...");

        const cardMap = new Map(allCards.map((c) => [c.id, c]));
        const dialogData: ConfirmDialogData = { diff, cardMap };

        // Build HTML content
        const htmlContent = this.buildHTMLContent(diff, cardMap);

        // Create dialog
        const dialogHelper = new ztoolkit.Dialog(2, 1)
            .setDialogData(dialogData)
            .addCell(0, 0, {
                tag: "div",
                id: "sync-dialog-content",
                properties: { innerHTML: htmlContent },
                styles: {
                    maxHeight: "450px",
                    overflow: "auto",
                    padding: "10px",
                },
                listeners: [{
                    type: "click",
                    listener: (e: Event) => {
                        const target = e.target as HTMLElement;
                        if (target.classList.contains("card-link")) {
                            e.preventDefault();
                            if (target.classList.contains("anki-link")) {
                                const cardId = target.getAttribute("data-card-id");
                                if (cardId) this.openAnkiBrowser(cardId);
                            } else {
                                const itemId = target.getAttribute("data-item-id");
                                if (itemId) this.jumpToItem(parseInt(itemId));
                            }
                        }
                    },
                }],
            });

        // Add buttons
        dialogHelper
            .addButton("Cancel", "cancel", {
                callback: () => {
                    ztoolkit.log("[ConfirmDialog] Cancel clicked.");
                },
            })
            .addButton("Sync to Anki", "confirm", {
                callback: () => {
                    ztoolkit.log("[ConfirmDialog] 'Sync to Anki' button clicked.");
                },
            });

        // Open dialog
        dialogHelper.open("Confirm Anki Sync", {
            centerscreen: true,
            resizable: true,
            fitContent: true,
            noDialogMode: true,
            alwaysRaised: false,
        });

        if (dialogData.unloadLock?.promise) {
            await dialogData.unloadLock.promise;
        } else {
            ztoolkit.log("[ConfirmDialog] Warning: unload lock missing; dialog result may be unreliable.");
        }

        const result = dialogData._lastButtonId;
        ztoolkit.log(`[ConfirmDialog] Dialog result: ${result}`);
        return result === "confirm";
    }




    /**
     * Build HTML content with clickable links
     */
    private buildHTMLContent(
        diff: DiffResult,
        cardMap: Map<string, CardData>
    ): string {
        const parts: string[] = [];

        // Add styles
        parts.push(`
      <style>
        .sync-dialog {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
          font-size: 12px;
          color: #1f1f1f;
        }
        .sync-dialog h2 {
          margin: 0 0 12px 0;
          font-size: 16px;
          font-weight: 600;
        }
        .sync-dialog h3 {
          margin: 16px 0 6px 0;
          font-size: 13px;
          font-weight: 600;
          color: #2a2a2a;
        }
        .sync-dialog ul {
          list-style: none;
          padding: 0;
          margin: 0;
        }
        .sync-dialog li {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 4px;
          padding: 5px 6px;
          border-radius: 4px;
        }
        .sync-dialog .card-new {
          background: #eef7ee;
          border-left: 3px solid #4CAF50;
        }
        .sync-dialog .card-modified {
          background: #fef4e3;
          border-left: 3px solid #FF9800;
        }
        .sync-dialog .card-deleted {
          background: #ffe9ea;
          border-left: 3px solid #f44336;
          opacity: 0.85;
        }
        .sync-dialog .card-question {
          flex: 1;
          min-width: 0;
          font-weight: 500;
          color: #1f1f1f;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .sync-dialog .card-deleted .card-question {
          text-decoration: line-through;
        }
        .sync-dialog .card-link {
          color: #1976d2;
          text-decoration: none;
          font-size: 12px;
          cursor: pointer;
          white-space: nowrap;
        }
        .sync-dialog .card-link:hover {
          text-decoration: underline;
        }
        .sync-dialog .more-text {
          color: #666;
          font-style: italic;
          padding: 6px 0;
          font-size: 12px;
        }
      </style>
    `);

        // Start content
        parts.push('<div class="sync-dialog">');

        const total = diff.new.length + diff.modified.length + diff.deleted.length;
        parts.push(`<h2>Sync ${total} changes to Anki</h2>`);

        // New cards
        if (diff.new.length > 0) {
            parts.push(`<h3>✨ New Cards (${diff.new.length})</h3>`);
            parts.push('<ul>');

            const preview = diff.new.slice(0, 8);
            preview.forEach((card) => {
                const question = this.escapeHtml(this.truncate(card.question, 65));
                parts.push(`
          <li class="card-new">
            <span class="card-question">${question}</span>
            <a href="#" class="card-link" data-item-id="${card.itemId}">Jump to item</a>
          </li>
        `);
            });

            if (diff.new.length > 8) {
                parts.push(`<div class="more-text">... and ${diff.new.length - 8} more</div>`);
            }

            parts.push('</ul>');
        }

        // Modified cards
        if (diff.modified.length > 0) {
            parts.push(`<h3>✏️ Modified Cards (${diff.modified.length})</h3>`);
            parts.push('<ul>');

            const preview = diff.modified.slice(0, 8);
            preview.forEach((card) => {
                const question = this.escapeHtml(this.truncate(card.question, 65));
                parts.push(`
          <li class="card-modified">
            <span class="card-question">${question}</span>
            <a href="#" class="card-link" data-item-id="${card.itemId}">Jump to item</a>
          </li>
        `);
            });

            if (diff.modified.length > 8) {
                parts.push(`<div class="more-text">... and ${diff.modified.length - 8} more</div>`);
            }

            parts.push('</ul>');
        }

        // Deleted cards
        if (diff.deleted.length > 0) {
            parts.push(`<h3>🗑️ Deleted Cards (${diff.deleted.length})</h3>`);
            parts.push('<ul>');

            // For deleted cards, we only have the cardId (which is the Zotero item key)
            // We can't get the card details since the item was deleted from Zotero
            const preview = diff.deleted.slice(0, 8);
            preview.forEach((cardId) => {
                parts.push(`
          <li class="card-deleted">
            <span class="card-question">Card ID: ${this.escapeHtml(cardId)}</span>
            <a href="#" class="card-link anki-link" data-card-id="${cardId}">View in Anki</a>
          </li>
        `);
            });

            if (diff.deleted.length > 8) {
                parts.push(`<div class="more-text">... and ${diff.deleted.length - 8} more</div>`);
            }

            parts.push('</ul>');
        }

        parts.push('</div>');

        return parts.join('\n');
    }

    /**
     * Jump to item in Zotero
     */
    private jumpToItem(itemId: number) {
        try {
            ztoolkit.log(`[ConfirmDialog] Jumping to item ${itemId}`);
            const zoteroPane = Zotero.getActiveZoteroPane();
            if (zoteroPane) {
                zoteroPane.selectItem(itemId);
                ztoolkit.log(`[ConfirmDialog] Successfully jumped to item ${itemId}`);
            } else {
                ztoolkit.log("[ConfirmDialog] Could not get Zotero pane");
            }
        } catch (e) {
            ztoolkit.log(`[ConfirmDialog] Error jumping to item: ${e}`);
        }
    }

    /**
     * Open Anki browser for a specific card
     */
    private openAnkiBrowser(cardId: string) {
        try {
            ztoolkit.log(`[ConfirmDialog] Opening Anki browser for card ${cardId}`);

            // Use Anki's guiBrowse action to open browser with the card
            const query = `"ZoteroCardID:${cardId}"`;

            // Call AnkiConnect
            this.ankiInvoke("guiBrowse", { query })
                .then(() => {
                    ztoolkit.log(`[ConfirmDialog] Opened Anki browser for card ${cardId}`);
                })
                .catch((e: Error) => {
                    ztoolkit.log(`[ConfirmDialog] Failed to open Anki browser: ${e}`);
                    ztoolkit.getGlobal("alert")(`Failed to open Anki browser: ${e.message}\n\nMake sure Anki is running.`);
                });
        } catch (e) {
            ztoolkit.log(`[ConfirmDialog] Error opening Anki browser: ${e}`);
        }
    }

    /**
     * Call AnkiConnect API
     */
    private async ankiInvoke(action: string, params: any = {}): Promise<any> {
        const response = await fetch(getAnkiConnectUrl(), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action,
                version: 6,
                params,
            }),
        });

        const result = (await response.json()) as unknown as { result: any; error: string | null };
        if (result.error) {
            throw new Error(result.error);
        }

        return result.result;
    }

    /**
     * Truncate text
     */
    private truncate(text: string, maxLength: number): string {
        if (text.length <= maxLength) return text;
        return text.substring(0, maxLength) + "...";
    }

    /**
     * Escape HTML special characters
     */
    private escapeHtml(text: string): string {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
}
