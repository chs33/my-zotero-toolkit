// src/modules/itemCollector.ts

import { CardData, ParseResult } from "./types";
import { CardParser } from "./cardParser";

export class ItemCollector {
    private parser: CardParser;

    constructor(parser: CardParser) {
        this.parser = parser;
    }

    /**
     * Get all items with #card tag and extract cards (one per item)
     * @param lastSyncTime - Only process items modified after this timestamp (0 = all)
     */
    async collectAllCards(lastSyncTime: number = 0): Promise<ParseResult> {
        const allCards: CardData[] = [];
        const itemUpdates = new Map<string, string>();

        const search = new Zotero.Search();
        search.addCondition("tag", "is", "card");

        // Performance optimization: only get items modified since last sync
        if (lastSyncTime > 0) {
            // Zotero stores dateModified in SQL datetime format
            const lastSyncDate = new Date(lastSyncTime).toISOString().replace('T', ' ').substring(0, 19);
            search.addCondition("dateModified", "isAfter", lastSyncDate);
            ztoolkit.log(`[ItemCollector] Incremental sync: only items modified after ${lastSyncDate}`);
        }

        const itemIds = await search.search();

        ztoolkit.log(`[ItemCollector] Found ${itemIds.length} items with #card tag`);

        for (const itemId of itemIds) {
            const item = await Zotero.Items.getAsync(itemId);
            if (!item) continue;

            const card = await this.processItem(item);
            if (card) {
                allCards.push(card);
            }
        }

        ztoolkit.log(`[ItemCollector] Total cards collected: ${allCards.length}`);
        return { cards: allCards, itemUpdates };
    }
    /**
     * Process a single item - one item = one card
     */
    private async processItem(item: any): Promise<CardData | null> {
        let content = "";
        const lastModified = item.dateModified || Date.now();

        if (item.isAnnotation()) {
            const raw = item.annotationComment || item.annotationText || "";
            content = this.parser.applyMarkdownFormatting(raw);
        } else if (item.isNote()) {
            const noteHTML = item.getNote();
            content = this.parser.stripHTML(noteHTML);
        } else {
            return null;
        }

        content = this.parser.normalizeDisplayMathBlocks(content);

        if (!content.trim()) {
            ztoolkit.log(`[ItemCollector] Item ${item.id} has no content`);
            return null;
        }

        // Parse as single card (no --- separators needed)
        const { question, answer } = this.parser.extractQuestionAnswer(content);

        if (!question) {
            ztoolkit.log(`[ItemCollector] Item ${item.id} has no valid question`);
            return null;
        }

        // Use item.key as the CardID!
        return {
            id: item.key,
            question,
            answer: answer || "", // Answer optional
            itemId: item.id,
            itemKey: item.key,
            lastModified,
        };
    }

    /**
     * No longer needed - we don't write back!
     */
    async updateItemContent(itemKey: string, content: string): Promise<void> {
        // Do nothing - we never modify the original content
        ztoolkit.log(`[ItemCollector] Skipping writeback (not needed with one-card-per-item)`);
    }
}
