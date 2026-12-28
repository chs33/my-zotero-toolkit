// src/modules/itemCollector.ts

import { CardData, ParseResult } from "./types";
import { collectMarkdownCards, isMarkdownItem } from "./markdownCards";
import { CardParser } from "./cardParser";

export class ItemCollector {
  private parser: CardParser;

  constructor(parser: CardParser) {
    this.parser = parser;
  }

  /** Get all IDs and changed content from the same snapshot. A file can
   * change without updating the attachment's Zotero dateModified. */
  async collectAllCards(
    lastSyncTime = 0,
    onProgress?: (completed: number, total: number) => void,
  ): Promise<ParseResult> {
    const cards: CardData[] = [];
    const currentIds = new Set<string>();
    const search = new Zotero.Search();
    search.addCondition("tag", "is", "card");
    const itemIds = await search.search();
    const since = new Date(lastSyncTime)
      .toISOString()
      .slice(0, 19)
      .replace("T", " ");
    if (!itemIds.length) onProgress?.(0, 0);
    let completed = 0;
    for (const itemId of itemIds) {
      const item = await Zotero.Items.getAsync(itemId);
      if (!item) throw new Error(`Cannot read tagged Zotero item ${itemId}.`);
      if (isMarkdownItem(item)) {
        for (const card of await collectMarkdownCards(item)) {
          cards.push(card);
          currentIds.add(card.id);
        }
      } else if (item.isAnnotation() || item.isNote()) {
        currentIds.add(item.key);
        if (!lastSyncTime || !item.dateModified || item.dateModified >= since) {
          const card = await this.processItem(item);
          if (card) cards.push(card);
        }
      }
      onProgress?.(++completed, itemIds.length);
    }
    return { cards, currentIds };
  }

  /**
   * Native notes and annotations each produce a single Anki note.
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

    // Parse as a single card, respecting the content start marker.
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
}
