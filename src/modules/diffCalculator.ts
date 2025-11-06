// src/modules/diffCalculator.ts

import { CardData, DiffResult, SyncState } from "./types";

export class DiffCalculator {
    /**
     * Calculate diff between current cards and last sync
     */
    calculate(
        currentCards: CardData[],
        syncState: SyncState,
        allCardsMap?: Map<string, boolean>
    ): DiffResult {
        const diff: DiffResult = { new: [], modified: [], deleted: [] };
        const currentCardIds = new Set(currentCards.map((c) => c.id));

        // Find new and modified cards
        for (const card of currentCards) {
            const lastModified = syncState.cards[card.id];

            if (!lastModified) {
                // New card
                diff.new.push(card);
            } else if (lastModified < card.lastModified) {
                // Modified card
                diff.modified.push(card);
            }
        }

        // Find deleted cards
        if (allCardsMap) {
            // Use the full card map to detect deletions
            for (const cardId in syncState.cards) {
                if (!allCardsMap.has(cardId)) {
                    diff.deleted.push(cardId);
                }
            }
        } else {
            // Fallback: check against current cards (less accurate for incremental sync)
            for (const cardId in syncState.cards) {
                if (!currentCardIds.has(cardId)) {
                    diff.deleted.push(cardId);
                }
            }
        }

        return diff;
    }

    /**
     * Check if diff has any changes
     */
    hasChanges(diff: DiffResult): boolean {
        return (
            diff.new.length > 0 ||
            diff.modified.length > 0 ||
            diff.deleted.length > 0
        );
    }
}
