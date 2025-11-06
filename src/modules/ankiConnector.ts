// src/modules/ankiConnector.ts
import { CardData } from "./types";

interface AnkiResponse<T = any> {
    result: T;
    error: string | null;
}

export class AnkiConnector {
    private baseUrl = "http://localhost:8765";
    private deckName = "Zotero";

    /**
     * Test connection to AnkiConnect
     */
    async testConnection(): Promise<boolean> {
        try {
            const version = await this.invoke<number>("version");
            return version >= 6;
        } catch {
            return false;
        }
    }

    /**
     * Add a new card to Anki
     */

    async addCard(card: CardData): Promise<void> {
        const frontFormatted = this.formatMath(card.question);
        const backFormatted = this.formatMath(card.answer);

        // Add Zotero link to the FRONT (now async)
        const zoteroLink = await this.getZoteroLink(card.itemKey, card.itemId);
        const frontWithLink = frontFormatted + zoteroLink;

        await this.invoke("addNote", {
            note: {
                deckName: this.deckName,
                modelName: "Zotero",
                fields: {
                    Front: frontWithLink,
                    Back: backFormatted,
                    ZoteroCardID: card.id
                },
                tags: ["zotero"],
                options: {
                    allowDuplicate: false,
                },
            },
        });
    }
    /**
     * Update an existing card
     */
    async updateCard(card: CardData): Promise<void> {
        const noteIds = await this.invoke("findNotes", {
            query: `"note:Zotero" "ZoteroCardID:${card.id}"`
        });

        if (noteIds && noteIds.length > 0) {
            const frontFormatted = this.formatMath(card.question);
            const backFormatted = this.formatMath(card.answer);

            // Add Zotero link to the FRONT (now async)
            const zoteroLink = await this.getZoteroLink(card.itemKey, card.itemId);
            const frontWithLink = frontFormatted + zoteroLink;

            await this.invoke("updateNoteFields", {
                note: {
                    id: noteIds[0],
                    fields: {
                        Front: frontWithLink,
                        Back: backFormatted,
                        ZoteroCardID: card.id
                    },
                },
            });
        } else {
            await this.addCard(card);
        }
    }
    /**
     * Generate Zotero URI link for an item
     * For annotations: open-pdf link that jumps to the annotation
     * For notes: select link that opens the note
     */
    /**
     * Generate Zotero URI link for an item
     * For annotations: open-pdf link that jumps to the annotation
     * For notes: select link that opens the note
     */
    private async getZoteroLink(itemKey: string, itemId: string): Promise<string> {
        try {
            const item = await Zotero.Items.getAsync(itemId);

            if (!item) {
                return this.getSelectLink(itemKey);
            }

            if (item.isAnnotation()) {
                // For annotations: use open-pdf link
                const parentID = item.parentItemID;

                // Type guard: check if parentID is a valid number
                if (!parentID || typeof parentID !== 'number') {
                    return this.getSelectLink(itemKey);
                }

                const parentItem = Zotero.Items.get(parentID);
                if (!parentItem) {
                    return this.getSelectLink(itemKey);
                }

                const parentKey = parentItem.key;
                const page = item.annotationPageLabel || "";

                // Format: zotero://open-pdf/library/items/PARENTKEY?page=X&annotation=ANNOTATIONKEY
                let link = `zotero://open-pdf/library/items/${parentKey}?annotation=${itemKey}`;
                if (page) {
                    link += `&page=${page}`;
                }

                return `<hr style="margin-top: 15px; border: none; border-top: 1px solid #ddd;"><p style="font-size: 0.75em; color: #666; margin-top: 10px;"><a href="${link}">📄 Open PDF at annotation</a></p>`;

            } else if (item.isNote()) {
                // For notes: check if it has a parent (child note)
                const parentID = item.parentItemID;

                // Type guard: check if parentID is a valid number
                if (parentID && typeof parentID === 'number') {
                    const parentItem = Zotero.Items.get(parentID);

                    if (parentItem && parentItem.isPDFAttachment()) {
                        // Child note of a PDF - open the PDF
                        const parentKey = parentItem.key;
                        const link = `zotero://open-pdf/library/items/${parentKey}`;
                        return `<hr style="margin-top: 15px; border: none; border-top: 1px solid #ddd;"><p style="font-size: 0.75em; color: #666; margin-top: 10px;"><a href="${link}">📄 Open PDF</a> | <a href="zotero://select/library/items/${itemKey}">📝 Open note</a></p>`;
                    }
                }

                // Standalone note - use select link
                return this.getSelectLink(itemKey);

            } else {
                // Other item types
                return this.getSelectLink(itemKey);
            }
        } catch (e) {
            ztoolkit.log(`[AnkiConnector] Error generating link: ${e}`);
            return this.getSelectLink(itemKey);
        }
    }

    /**
     * Generate simple select link
     */
    private getSelectLink(itemKey: string): string {
        const link = `zotero://select/library/items/${itemKey}`;
        return `<hr style="margin-top: 15px; border: none; border-top: 1px solid #ddd;"><p style="font-size: 0.75em; color: #666; margin-top: 10px;"><a href="${link}">📎 Open in Zotero</a></p>`;
    }



    /**
     * Delete a card from Anki
     */
    async deleteCard(cardId: string): Promise<void> {
        const noteIds = await this.invoke("findNotes", {
            query: `"note:Zotero" "ZoteroCardID:${cardId}"`
        });

        if (noteIds && noteIds.length > 0) {
            await this.invoke("deleteNotes", {
                notes: noteIds,
            });
        }
    }

    /**
     * Ensure the Zotero deck exists
     */
    async ensureDeck(): Promise<void> {
        const decks = await this.invoke<string[]>("deckNames");
        if (!decks.includes(this.deckName)) {
            await this.invoke("createDeck", { deck: this.deckName });
        }
    }

    /**
     * Ensure the Zotero note type exists with CardID field
     */
    async ensureNoteType(): Promise<void> {
        const modelNames = await this.invoke("modelNames");

        if (!modelNames.includes("Zotero")) {
            ztoolkit.log("[AnkiConnector] Creating Zotero note type...");

            await this.invoke("createModel", {
                modelName: "Zotero",
                inOrderFields: ["Front", "Back", "ZoteroCardID", "ZoteroLink"],
                css: `.card {
                    font-family: arial;
                    font-size: 20px;
                    text-align: left;
                    color: black;
                    background-color: white;
                    padding: 20px;
                    }

                    .zotero-link {
                    margin-top: 20px;
                    padding-top: 10px;
                    border-top: 1px solid #ddd;
                    font-size: 0.8em;
                    color: #666;
                    }`,
                cardTemplates: [
                    {
                        Name: "Card 1",
                        Front: "{{Front}}",
                        Back: "{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}\n\n<div class='zotero-link'>{{ZoteroLink}}</div>"
                    }
                ]
            });

            ztoolkit.log("[AnkiConnector] Zotero note type created");
        }
    }

    /**
     * Invoke AnkiConnect API
     */
    private async invoke<T = any>(action: string, params: any = {}): Promise<T> {
        const response = await fetch(this.baseUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                action,
                version: 6,
                params,
            }),
        });

        const result = (await response.json()) as unknown as AnkiResponse<T>;
        if (result.error) {
            throw new Error(result.error);
        }

        return result.result;
    }

    /**
     * Convert math notation to Anki-compatible format
     */
    /**
     * Convert math notation to Anki-compatible MathJax format
     * $...$ -> \(...\)
     * $$...$$ -> \[...\]
     */
    private formatMath(text: string): string {
        if (!text) return text;

        let result = text;

        ztoolkit.log(`[AnkiConnector] formatMath input: "${text}"`);

        // First handle display math $$...$$ (must do this before inline)
        // Match $$....$$ (non-greedy)
        while (result.includes('$$')) {
            result = result.replace(/\$\$(.+?)\$\$/s, '\\[$1\\]');
        }

        // Then handle inline math $...$
        // Match $...$ but not $$
        while (result.match(/\$[^$]+\$/)) {
            result = result.replace(/\$([^$]+)\$/, '\\($1\\)');
        }

        ztoolkit.log(`[AnkiConnector] formatMath output: "${result}"`);

        return result;
    }
}
