// src/modules/ankiSync.ts

import { CardData, CardItemInfo, DiffResult, ParseResult } from "./types";
import { CardParser } from "./cardParser";
import { ItemCollector } from "./itemCollector";
import { DiffCalculator } from "./diffCalculator";
import { StateManager } from "./stateManager";
import { AnkiConnector } from "./ankiConnector";
import { ConfirmDialog } from "./confirmDialog";
import { ValidationDialog } from "./validationDialog";

interface SyncStats {
    newCardsUpdated: number;
}

export class AnkiSyncManager {
    private parser: CardParser;
    private collector: ItemCollector;
    private diffCalculator: DiffCalculator;
    private stateManager: StateManager;
    private ankiConnector: AnkiConnector;
    private confirmDialog: ConfirmDialog;
    private validationDialog: ValidationDialog;

    constructor() {
        this.parser = new CardParser();
        this.collector = new ItemCollector(this.parser);
        this.diffCalculator = new DiffCalculator();
        this.stateManager = new StateManager();
        this.ankiConnector = new AnkiConnector();
        this.confirmDialog = new ConfirmDialog();
        this.validationDialog = new ValidationDialog();
    }

    async initialize(): Promise<void> {
        await this.stateManager.load();
    }

    /**
     * Main sync function
     */

    async sync(): Promise<void> {
        try {
            // Test Anki connection
            const connected = await this.ankiConnector.testConnection();
            if (!connected) {
                throw new Error(
                    "Cannot connect to Anki. Make sure Anki is running with AnkiConnect installed."
                );
            }

            // Ensure deck and note type exist
            await this.ankiConnector.ensureDeck();
            await this.ankiConnector.ensureNoteType();

            // Collect cards (incremental if possible)
            const lastSyncTime = this.stateManager.getState().lastSyncTime;
            const parseResult = await this.collector.collectAllCards(lastSyncTime);

            // Also need to check for deleted items
            const allCardsMap = await this.getAllCardsMap();


            // Calculate diff
            const diff = this.diffCalculator.calculate(
                parseResult.cards,
                this.stateManager.getState(),
                allCardsMap
            );

            // Check if there are any changes
            if (!this.diffCalculator.hasChanges(diff)) {
                const win = Zotero.getMainWindow();
                Zotero.alert(win, "Sync Complete", "No changes to sync.");
                return;
            }

            // Show confirmation dialog
            const confirmed = await this.confirmDialog.show(diff, parseResult.cards);
            if (!confirmed) {
                return;
            }

            // NO MORE WRITEBACK TO ZOTERO!
            // Just sync with Anki
            const syncStats = await this.syncToAnki(diff);

            // Update sync state
            const cardMap = new Map(
                parseResult.cards.map((c) => [c.id, c.lastModified])
            );
            this.stateManager.updateState(cardMap, diff.deleted);
            await this.stateManager.save();
            const win = Zotero.getMainWindow();
            const existingNotice = syncStats.newCardsUpdated > 0
                ? ` (${syncStats.newCardsUpdated} already existed in Anki and were updated instead)`
                : "";
            Zotero.alert(
                win,
                "Sync Complete",
                `Synced ${diff.new.length} new${existingNotice}, ${diff.modified.length} modified, ${diff.deleted.length} deleted cards.`
            );
        } catch (e) {
            const win = Zotero.getMainWindow();
            Zotero.alert(win, "Sync Error", `Failed to sync: ${e}`);
            Zotero.debug(`Sync error: ${e}`);
            throw e;
        }
    }

    async validateCardsInAnki(): Promise<void> {
        try {
            const connected = await this.ankiConnector.testConnection();
            if (!connected) {
                throw new Error(
                    "Cannot connect to Anki. Make sure Anki is running with AnkiConnect installed."
                );
            }

            const cardItems = await this.collectCardItemsForValidation();
            const total = cardItems.length;
            const win = Zotero.getMainWindow();

            if (total === 0) {
                Zotero.alert(
                    win,
                    "Validation Complete",
                    "No annotations or notes tagged with #card were found."
                );
                return;
            }

            const existingIds = await this.ankiConnector.getExistingCardIds();
            const missing = cardItems.filter((item) => !existingIds.has(item.key));

            if (missing.length === 0) {
                Zotero.alert(
                    win,
                    "Validation Complete",
                    `All ${total} card-tagged annotations/notes have cards in Anki.`
                );
                return;
            }

            await this.validationDialog.showMissing(missing, total);
        } catch (e) {
            const win = Zotero.getMainWindow();
            Zotero.alert(win, "Validation Error", `Failed to validate cards: ${e}`);
            Zotero.debug(`Validation error: ${e}`);
            throw e;
        }
    }

    async updateAllCardsInAnki(): Promise<void> {
        try {
            const connected = await this.ankiConnector.testConnection();
            if (!connected) {
                throw new Error(
                    "Cannot connect to Anki. Make sure Anki is running with AnkiConnect installed."
                );
            }

            await this.ankiConnector.ensureDeck();
            await this.ankiConnector.ensureNoteType();

            const parseResult = await this.collector.collectAllCards(0);
            const cards = parseResult.cards;
            const win = Zotero.getMainWindow();

            if (cards.length === 0) {
                Zotero.alert(
                    win,
                    "Update Complete",
                    "No annotations or notes tagged with #card were found."
                );
                return;
            }

            const stats = await this.upsertAllCards(cards);
            const cardMap = new Map(cards.map((c) => [c.id, c.lastModified]));

            this.stateManager.updateState(cardMap);
            await this.stateManager.save();

            Zotero.alert(
                win,
                "Update Complete",
                `Updated all ${cards.length} card-tagged annotations/notes in Anki (${stats.added} added, ${stats.updated} updated).`
            );
        } catch (e) {
            const win = Zotero.getMainWindow();
            Zotero.alert(win, "Update Error", `Failed to update all cards: ${e}`);
            Zotero.debug(`Update all cards error: ${e}`);
            throw e;
        }
    }

    /**
     * Get all current card IDs (to detect deletions)
     */
    private async getAllCardsMap(): Promise<Map<string, boolean>> {
        const search = new Zotero.Search();
        search.addCondition("tag", "is", "card");
        const itemIds = await search.search();

        const cardMap = new Map<string, boolean>();
        for (const itemId of itemIds) {
            const item = await Zotero.Items.getAsync(itemId);
            if (item) {
                cardMap.set(item.key, true);
            }
        }

        return cardMap;
    }

    private async collectCardItemsForValidation(): Promise<CardItemInfo[]> {
        const search = new Zotero.Search();
        search.addCondition("tag", "is", "card");
        const itemIds = await search.search();
        const items: CardItemInfo[] = [];

        for (const itemId of itemIds) {
            const item = await Zotero.Items.getAsync(itemId);
            if (!item) {
                continue;
            }

            items.push({
                key: item.key,
                label: this.describeCardItem(item),
                itemId: item.id,
            });
        }

        return items;
    }

    private describeCardItem(item: any): string {
        const displayTitle =
            typeof item.getDisplayTitle === "function"
                ? item.getDisplayTitle()
                : "";

        if (displayTitle) {
            return displayTitle;
        }

        if (typeof item.isAnnotation === "function" && item.isAnnotation()) {
            const snippet = (item.annotationComment || item.annotationText || "").toString().trim();
            if (snippet) {
                return this.truncateLabel(snippet);
            }
            return `Annotation ${item.key}`;
        }

        if (typeof item.isNote === "function" && item.isNote()) {
            if (typeof item.getNoteTitle === "function") {
                const noteTitle = item.getNoteTitle();
                if (noteTitle) {
                    return this.truncateLabel(noteTitle);
                }
            }

            if (typeof item.getNote === "function") {
                const note = item.getNote();
                if (note) {
                    const plain = note.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
                    if (plain) {
                        return this.truncateLabel(plain);
                    }
                }
            }

            return `Note ${item.key}`;
        }

        return item.key;
    }

    private truncateLabel(text: string, maxLength = 80): string {
        if (text.length <= maxLength) {
            return text;
        }

        return `${text.slice(0, maxLength - 3)}...`;
    }

    private async upsertAllCards(
        cards: CardData[],
    ): Promise<{ added: number; updated: number }> {
        let added = 0;
        let updated = 0;

        for (const card of cards) {
            const existed = await this.ankiConnector.upsertCard(card);
            if (existed) {
                updated++;
            } else {
                added++;
            }
        }

        return { added, updated };
    }


    /**
     * Sync changes to Anki
     */
    private async syncToAnki(diff: DiffResult): Promise<SyncStats> {
        let newCardsUpdated = 0;

        // Add new cards
        for (const card of diff.new) {
            const existed = await this.ankiConnector.upsertCard(card);
            if (existed) {
                newCardsUpdated++;
            }
        }

        // Update modified cards
        for (const card of diff.modified) {
            await this.ankiConnector.updateCard(card);
        }

        // Delete removed cards
        for (const cardId of diff.deleted) {
            await this.ankiConnector.deleteCard(cardId);
        }

        return { newCardsUpdated };
    }
}
