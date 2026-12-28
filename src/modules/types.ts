// src/modules/types.ts

export interface CardData {
  id: string;
  question: string;
  answer: string;
  itemId: string;
  itemKey: string;
  blockId?: string;
  storedQuestion?: boolean;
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
  currentIds: Set<string>; // includes unchanged native notes and annotations
}

export interface CardItemInfo {
  blockId?: string;
  key: string;
  label: string;
  itemId: number;
}
