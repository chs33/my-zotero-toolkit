
// src/modules/stateManager.ts

import { SyncState } from "./types";

export class StateManager {
    private stateFile: string;
    private state: SyncState;

    constructor() {
        this.stateFile = PathUtils.join(
            Zotero.DataDirectory.dir,
            "anki-sync-state.json"
        );
        this.state = { lastSyncTime: 0, cards: {} };
    }

    async load(): Promise<void> {
        try {
            if (await IOUtils.exists(this.stateFile)) {
                const content = await Zotero.File.getContentsAsync(this.stateFile);
                if (!content) {
                    Zotero.debug(`Sync state file is empty or unreadable: ${this.stateFile}`);
                    return;
                }

                // Ensure content is a string before parsing
                const text = typeof content === "string"
                    ? content
                    : new TextDecoder().decode(content);

                this.state = JSON.parse(text) as SyncState;
            }
        } catch (e) {
            Zotero.debug(`Failed to load sync state: ${e}`);
        }
    }


    async save(): Promise<void> {
        try {
            await Zotero.File.putContentsAsync(
                this.stateFile,
                JSON.stringify(this.state, null, 2)
            );
        } catch (e) {
            Zotero.debug(`Failed to save sync state: ${e}`);
        }
    }

    getState(): SyncState {
        return this.state;
    }

    updateState(cards: Map<string, number>, deleted: string[] = []): void {
        const mergedCards = { ...this.state.cards };

        for (const cardId of deleted) {
            delete mergedCards[cardId];
        }

        for (const [cardId, lastModified] of cards.entries()) {
            mergedCards[cardId] = lastModified;
        }

        this.state.lastSyncTime = Date.now();
        this.state.cards = mergedCards;
    }
}
