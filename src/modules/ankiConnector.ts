// src/modules/ankiConnector.ts
import { CardData } from "./types";

interface AnkiResponse<T = any> {
    result: T;
    error: string | null;
}

export class AnkiConnector {
    private baseUrl = "http://localhost:8765";
    private deckName = "Zotero";
    private noteTypeName = "Zotero";
    private linkStylesInjected = false;
    private noteTypeCss = `body {
        margin: 0;
    }

    #qa {
        margin: 0;
        padding: 0;
    }

    .card {
        font-family: arial;
        font-size: 20px;
        text-align: left;
        color: black;
        background-color: white;
        padding: 12px 16px;
        box-sizing: border-box;
    }

    .zotero-link {
        margin-top: 20px;
        padding-top: 10px;
        border-top: 1px solid #ddd;
        font-size: 0.8em;
        color: #666;
    }`;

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
        this.linkStylesInjected = false;
        const zoteroLink = await this.getZoteroLink(card.itemKey, card.itemId);
        const frontWithLink = zoteroLink + frontFormatted;
        const noteTags = await this.getAnkiTags(card.itemId);

        await this.invoke("addNote", {
            note: {
                deckName: this.deckName,
                modelName: this.noteTypeName,
                fields: {
                    Front: frontWithLink,
                    Back: backFormatted,
                    ZoteroCardID: card.id
                },
                tags: noteTags,
                options: {
                    allowDuplicate: false,
                },
            },
        });
    }

    /**
     * Update an existing card
     */
    async updateCard(card: CardData, existingNoteId?: number): Promise<void> {
        const noteId = existingNoteId ?? await this.findExistingNoteId(card.id);

        if (!noteId) {
            await this.addCard(card);
            return;
        }

        const frontFormatted = this.formatMath(card.question);
        const backFormatted = this.formatMath(card.answer);

        // Add Zotero link to the FRONT (now async)
        this.linkStylesInjected = false;
        const zoteroLink = await this.getZoteroLink(card.itemKey, card.itemId);
        const frontWithLink = zoteroLink + frontFormatted;
        const noteTags = await this.getAnkiTags(card.itemId);

        await this.invoke("updateNote", {
            note: {
                id: noteId,
                fields: {
                    Front: frontWithLink,
                    Back: backFormatted,
                    ZoteroCardID: card.id
                },
                tags: noteTags,
            },
        });
    }

    /**
     * Add or update depending on whether the note already exists
     * @returns true if the card existed and was updated, false if a new note was added
     */
    async upsertCard(card: CardData): Promise<boolean> {
        const existingNoteId = await this.findExistingNoteId(card.id);
        if (existingNoteId) {
            await this.updateCard(card, existingNoteId);
            return true;
        }

        await this.addCard(card);
        return false;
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
                return await this.getSelectLink(itemKey);
            }

            if (typeof item.loadAllData === "function") {
                try {
                    await item.loadAllData(true);
                } catch (err) {
                    ztoolkit.log(
                        `[AnkiConnector] Failed to load item data for ${itemId}: ${err}`,
                    );
                }
            }

            if (item.isAnnotation()) {
                // For annotations: use open-pdf link
                const parentID = item.parentItemID;

                // Type guard: check if parentID is a valid number
                if (!parentID || typeof parentID !== 'number') {
                    return await this.getSelectLink(itemKey, item);
                }

                const parentItem = await Zotero.Items.getAsync(parentID);
                if (!parentItem) {
                    return await this.getSelectLink(itemKey, item);
                }

                if (typeof parentItem.loadAllData === "function") {
                    try {
                        await parentItem.loadAllData(true);
                    } catch (err) {
                        ztoolkit.log(
                            `[AnkiConnector] Failed to load parent item data for ${parentID}: ${err}`,
                        );
                    }
                }

                const parentKey = parentItem.key;
                const page = item.annotationPageLabel || "";

                // Format: zotero://open-pdf/library/items/PARENTKEY?page=X&annotation=ANNOTATIONKEY
                let link = `zotero://open-pdf/library/items/${parentKey}?annotation=${itemKey}`;
                if (page) {
                    link += `&page=${page}`;
                }

                const parentForDisplay =
                    (await this.resolveParent(parentItem)) ?? parentItem;
                const parentLinkHtml = this.buildLinkedTitle(parentForDisplay);

                return this.wrapLinkContent({
                    left: parentLinkHtml,
                    right: `<a href="${link}">⏬</a>`,
                });

            } else if (item.isNote()) {
                // For notes: check if it has a parent (child note)
                const parentID = item.parentItemID;

                // Type guard: check if parentID is a valid number
                if (parentID && typeof parentID === 'number') {
                    const parentItem = await Zotero.Items.getAsync(parentID);

                    if (parentItem && parentItem.isPDFAttachment()) {
                        // Child note of a PDF - open the PDF
                        if (typeof parentItem.loadAllData === "function") {
                            try {
                                await parentItem.loadAllData(true);
                            } catch (err) {
                                ztoolkit.log(
                                    `[AnkiConnector] Failed to load parent PDF data for ${parentID}: ${err}`,
                                );
                            }
                        }

                        const parentKey = parentItem.key;
                        const link = `zotero://open-pdf/library/items/${parentKey}`;
                        const parentForDisplay =
                            (await this.resolveParent(parentItem)) ?? parentItem;
                        const parentLinkHtml = this.buildLinkedTitle(parentForDisplay);
                        return this.wrapLinkContent({
                            left: parentLinkHtml,
                            right: `<span style="display: inline-flex; gap: 6px;"><a href="${link}">📄</a><a href="zotero://select/library/items/${itemKey}">📝</a></span>`,
                        });
                    }
                }

                // Standalone note - use select link
                return this.getSelectLink(itemKey, item);

            } else {
                // Other item types
                return this.getSelectLink(itemKey, item);
            }
        } catch (e) {
            ztoolkit.log(`[AnkiConnector] Error generating link: ${e}`);
            return this.getSelectLink(itemKey);
        }
    }

    /**
     * Generate simple select link
     */
    private async getSelectLink(
        itemKey: string,
        item?: Zotero.Item | null,
    ): Promise<string> {
        const link = `zotero://select/library/items/${itemKey}`;
        const parentForDisplay = item ? await this.resolveParent(item) : null;
        const parentLinkHtml = this.buildLinkedTitle(parentForDisplay);

        return this.wrapLinkContent({
            left: parentLinkHtml,
            right: `<a href="${link}">⏬</a>`,
        });
    }

    private escapeHtml(text: string): string {
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    private wrapLinkContent(content: {
        left?: string | null;
        right: string;
    }): string {
        const styleSnippet = this.linkStylesInjected
            ? ""
            : `<style>body{margin:0 !important;}#qa{margin:0 !important;padding:0 !important;} .card{padding:12px 16px !important;box-sizing:border-box;} .zotero-link{border-top:none !important;padding-top:0 !important;margin-top:0 !important;} .zotero-link-bar{border-bottom:1px solid rgba(0,0,0,0.08);padding-bottom:8px;margin-bottom:12px;}</style>`;
        this.linkStylesInjected = true;

        const leftContent = content.left ?? "";
        const left =
            `<span style="flex: 1 1 auto; min-width: 0;">${leftContent}</span>`;
        const right = `<span style="display: inline-flex; gap: 6px; align-items: center; justify-content: flex-end;">${content.right}</span>`;
        return `${styleSnippet}<div class="zotero-link-bar" style="margin-bottom: 12px; padding-bottom: 8px; font-size: 0.7em; color: #666; display: flex; align-items: center; gap: 6px; justify-content: space-between;">${left}${right}</div>`;
    }

    private async resolveParent(
        item: Zotero.Item | null | undefined,
    ): Promise<Zotero.Item | null> {
        if (!item) {
            return null;
        }

        try {
            if (typeof item.loadAllData === "function") {
                await item.loadAllData(true);
            }
        } catch (err) {
            ztoolkit.log(
                `[AnkiConnector] Failed to fully load item ${item.id}: ${err}`,
            );
        }

        if (item.parentItem && item.parentItem !== item) {
            return item.parentItem;
        }

        const topLevel = item.topLevelItem;
        if (topLevel && topLevel !== item) {
            return topLevel;
        }

        const parentID = item.parentItemID;
        if (parentID && typeof parentID === "number") {
            try {
                const parentItem = await Zotero.Items.getAsync(parentID);
                if (parentItem) {
                    if (typeof parentItem.loadAllData === "function") {
                        await parentItem.loadAllData(true);
                    }

                    if (parentItem.parentItem && parentItem.parentItem !== parentItem) {
                        return parentItem.parentItem;
                    }

                    if (parentItem.topLevelItem && parentItem.topLevelItem !== parentItem) {
                        return parentItem.topLevelItem;
                    }

                    return parentItem;
                }
            } catch (err) {
                ztoolkit.log(
                    `[AnkiConnector] Failed to resolve parent item ${parentID}: ${err}`,
                );
            }
        }

        return null;
    }

    private buildLinkedTitle(parentItem: Zotero.Item | null | undefined): string {
        if (!parentItem) {
            return "";
        }

        const parentKey = parentItem.key;
        const parentLink = `zotero://select/library/items/${parentKey}`;
        let parentTitle = "";

        if (typeof parentItem.getDisplayTitle === "function") {
            parentTitle = parentItem.getDisplayTitle();
        } else if (typeof parentItem.getField === "function") {
            parentTitle = parentItem.getField("title", false, true) ?? "";
        }

        parentTitle = parentTitle ? this.escapeHtml(String(parentTitle)) : "";

        if (!parentTitle) {
            return "";
        }

        return `<a href="${parentLink}" style="font-weight: 500;">${parentTitle}</a>`;
    }

    private async getAnkiTags(itemId: string): Promise<string[]> {
        const tags = new Set<string>();

        try {
            const item = await Zotero.Items.getAsync(itemId);
            if (item && typeof item.getTags === "function") {
                const zoteroTags = item.getTags();
                for (const tag of zoteroTags) {
                    const tagName = (tag?.tag ?? "").trim();
                    if (!tagName) {
                        continue;
                    }

                    if (tagName.toLowerCase() === "card") {
                        continue;
                    }

                    tags.add(tagName);
                }
            }
        } catch (err) {
            ztoolkit.log(
                `[AnkiConnector] Failed to retrieve tags for item ${itemId}: ${err}`,
            );
        }

        return Array.from(tags);
    }

    private async findNotesByCardId(cardId: string): Promise<number[]> {
        return await this.invoke<number[]>("findNotes", {
            query: `"note:${this.noteTypeName}" "ZoteroCardID:${cardId}"`
        });
    }

    private async findExistingNoteId(cardId: string): Promise<number | null> {
        const noteIds = await this.findNotesByCardId(cardId);
        if (noteIds && noteIds.length > 0) {
            return noteIds[0];
        }
        return null;
    }


    /**
     * Delete a card from Anki
     */
    async deleteCard(cardId: string): Promise<void> {
        const noteIds = await this.findNotesByCardId(cardId);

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

        if (!modelNames.includes(this.noteTypeName)) {
            ztoolkit.log("[AnkiConnector] Creating Zotero note type...");

            await this.invoke("createModel", {
                modelName: this.noteTypeName,
                inOrderFields: ["Front", "Back", "ZoteroCardID", "ZoteroLink"],
                css: this.noteTypeCss,
                cardTemplates: [
                    {
                        Name: "Card 1",
                        Front: "{{Front}}",
                        Back: "{{FrontSide}}\n\n{{Back}}\n\n<div class='zotero-link'>{{ZoteroLink}}</div>"
                    }
                ]
            });

            ztoolkit.log("[AnkiConnector] Zotero note type created");
        }

        await this.updateNoteTypeStyling();
    }

    private async updateNoteTypeStyling(): Promise<void> {
        try {
            await this.invoke("updateModelStyling", {
                model: {
                    name: this.noteTypeName,
                    css: this.noteTypeCss,
                },
            });
        } catch (err) {
            ztoolkit.log(
                `[AnkiConnector] Failed to update note type styling: ${err}`,
            );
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
