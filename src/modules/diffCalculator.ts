// src/modules/diffCalculator.ts

import { CardData, DiffResult, SyncState } from "./types";

export class DiffCalculator {
  /**
   * Calculate diff between current cards and last sync
   */
  calculate(
    currentCards: CardData[],
    syncState: SyncState,
    currentIds: ReadonlySet<string> = new Set(
      currentCards.map((card) => card.id),
    ),
  ): DiffResult {
    const diff: DiffResult = { new: [], modified: [], deleted: [] };

    // Find new and modified cards
    for (const card of currentCards) {
      const lastModified = syncState.cards[card.id];

      if (!lastModified) {
        // New card
        diff.new.push(card);
      } else if (
        card.blockId
          ? lastModified !== card.lastModified
          : lastModified < card.lastModified
      ) {
        // Modified card
        diff.modified.push(card);
      }
    }

    for (const cardId of Object.keys(syncState.cards)) {
      if (!currentIds.has(cardId)) diff.deleted.push(cardId);
    }

    return diff;
  }

  /**
   * Check if diff has any changes
   */
  hasChanges(diff: DiffResult): boolean {
    return (
      diff.new.length > 0 || diff.modified.length > 0 || diff.deleted.length > 0
    );
  }
}
