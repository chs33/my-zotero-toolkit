// src/modules/types.ts

export interface CardData {
    id: string;
    question: string;
    answer: string;
    itemId: string;
    itemKey: string;
    lastModified: number;
}

export interface SyncState {
    lastSyncTime: number;
    cards: { [cardId: string]: number }; // cardId -> lastModified
}

export interface DiffResult {
    new: CardData[];
    modified: CardData[];
    deleted: string[]; // card IDs
}

export interface ParseResult {
    cards: CardData[];
    itemUpdates: Map<string, string>; // itemKey -> updated content
}

export interface CardItemInfo {
    key: string;
    label: string;
    itemId: number;
}
