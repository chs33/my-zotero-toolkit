// src/modules/ankiConnector.ts
import { passageURL } from "../../vendor/zotero-passages/zotero/links";
import { renderCardMarkdown } from "./markdownCards";
import { CardData } from "./types";
import { getAnkiConnectUrl } from "./ankiConnectConfig";

function libraryScope(item: Zotero.Item) {
  return item.libraryID === Zotero.Libraries.userLibraryID
    ? "library"
    : `groups/${Zotero.Groups.getGroupIDFromLibraryID(item.libraryID)}`;
}

interface AnkiResponse<T = any> {
  result: T;
  error: string | null;
}

interface AnkiFieldValue {
  value: string;
  order: number;
}

interface AnkiNoteInfo {
  noteId: number;
  fields?: Record<string, AnkiFieldValue>;
  cards?: number[];
}

interface AnkiNoteMetadata {
  deckName: string;
  tags: string[];
}

interface FormattedClozeFields {
  text: string;
  extra: string;
}

interface AnkiAction {
  action: string;
  params?: any;
}

interface PreparedCardUpsert {
  blockId?: string;
  existingNoteId: number | null;
  fields: {
    Text: string;
    Extra: string;
    ZoteroLink: string;
    ZoteroCardID: string;
  };
  metadata: AnkiNoteMetadata;
}

export class AnkiConnector {
  private deckName = "Default";
  private deckTagPrefix = "deck/";
  private projectCollectionName = "1. Project";
  private projectDeckName = "1.Project";
  private archiveCollectionName = "4. Archive";
  private archiveDeckName = "~archived";
  private noteTypeName = "Zotero";
  private noteTypeFields = ["Text", "Extra", "ZoteroCardID", "ZoteroLink"];
  private knownDeckNames: Set<string> | null = null;
  private allowedLinkProtocols = [
    "http:",
    "https:",
    "mailto:",
    "zotero:",
    "zotero-select:",
    "zotero-open-pdf:",
  ];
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
        padding: 16px 20px;
        box-sizing: border-box;
    }

    a:link {
        color: purple;
    }

    .text {
        font-size: 20px !important;
    }

    .cloze {
        font-weight: normal !important;
        color: blue !important;
        font-size: 20px;
    }

    b {
        color: red !important;
    }

    i {
        color: green !important;
    }

    .anki-line {
        margin-bottom: 10px;
        line-height: 1.45;
    }

    .anki-line--spacer {
        margin-bottom: 16px;
    }

    .anki-line--math {
        margin: 12px 0;
        text-align: center;
        font-size: 22px;
    }

    .anki-answer-list {
        margin: 12px 0 0 1.2em;
        padding: 0;
        list-style-type: disc;
    }

    .anki-answer-list li {
        margin-bottom: 8px;
        line-height: 1.45;
    }

    .anki-answer-text {
        font-size: 20px;
        color: blue;
    }

    .anki-answer-text--math {
        display: block;
        text-align: center;
        font-size: 22px;
        color: inherit;
    }

    .anki-answer-cloze {
        margin-top: 12px;
    }

    .anki-answer-placeholder {
        display: none;
    }

    .card code {
        background-color: #f1f3f5;
        border-radius: 6px;
        padding: 2px 6px;
        font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
        font-size: 0.9em;
    }

    .anki-line--code,
    .anki-answer-item--code {
        list-style: none;
        margin-left: 0;
        display: block;
        background-color: #f5f5f5;
        border-radius: 14px;
        padding: 12px 16px;
        border: 1px solid rgba(0, 0, 0, 0.05);
    }

    .anki-line--code {
        margin-bottom: 12px;
    }

    .anki-line--code + .anki-line--code,
    .anki-answer-item--code + .anki-answer-item--code {
        margin-top: 12px;
    }

    .anki-line--code pre,
    .anki-line--code code,
    .anki-answer-item--code pre,
    .anki-answer-item--code code {
        background: transparent;
        border: none;
        padding: 0;
        margin: 0;
        font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;
        font-size: 0.9em;
        line-height: 1.5;
        overflow-x: auto;
        white-space: pre-wrap;
        display: block;
    }

    .anki-bubble {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background-color: #e6e8ff;
        color: #7f1aa3 !important;
        border-radius: 999px;
        padding: 4px 12px;
        font-size: 0.85em;
        font-weight: 500;
    }

    .anki-bubble a {
        color: #7f1aa3 !important;
        text-decoration: none;
    }

    .zotero-link {
        margin-top: 20px;
        padding-top: 10px;
        border-top: 1px solid #ddd;
        font-size: 0.8em;
        color: #666;
    }

    .mobile .card {
        font-family: arial;
        font-size: 20px;
        color: black;
        text-align: left;
        background-color: white;
        padding: 16px 20px;
        box-sizing: border-box;
    }

    .mobile .cloze {
        font-weight: normal !important;
        color: blue !important;
    }

    .mobile b {
        color: red;
    }

    .mobile .anki-line {
        margin-bottom: 10px;
    }

    .mobile .anki-answer-list li {
        margin-bottom: 8px;
    }`;

  /**
   * Test connection to AnkiConnect
   */
  async testConnection(): Promise<boolean> {
    try {
      const version = await this.invoke<number>("version");
      return version >= 6;
    } catch (e) {
      Zotero.debug(
        `[AnkiConnector] Connection test failed for ${getAnkiConnectUrl()}: ${e}`,
      );
      return false;
    }
  }

  /**
   * Add a new card to Anki
   */

  async addCard(card: CardData): Promise<void> {
    const formattedFields = await this.formatCard(card);

    this.linkStylesInjected = false;
    const zoteroLink = await this.getZoteroLink(
      card.itemKey,
      card.itemId,
      card.blockId,
    );
    const metadata = await this.getAnkiNoteMetadata(card.itemId);

    await this.ensureDeck(metadata.deckName);

    await this.invoke("addNote", {
      note: {
        deckName: metadata.deckName,
        modelName: this.noteTypeName,
        fields: {
          Text: formattedFields.text,
          Extra: formattedFields.extra,
          ZoteroLink: zoteroLink,
          ZoteroCardID: card.id,
        },
        tags: metadata.tags,
        options: {
          allowDuplicate: !!card.blockId,
        },
      },
    });
  }

  /**
   * Update an existing card
   */
  async updateCard(card: CardData, existingNoteId?: number): Promise<void> {
    const noteId = existingNoteId ?? (await this.findExistingNoteId(card.id));

    if (!noteId) {
      await this.addCard(card);
      return;
    }

    const formattedFields = await this.formatCard(card);

    this.linkStylesInjected = false;
    const zoteroLink = await this.getZoteroLink(
      card.itemKey,
      card.itemId,
      card.blockId,
    );
    const metadata = await this.getAnkiNoteMetadata(card.itemId);

    await this.ensureDeck(metadata.deckName);

    await this.invoke("updateNote", {
      note: {
        id: noteId,
        fields: {
          Text: formattedFields.text,
          Extra: formattedFields.extra,
          ZoteroLink: zoteroLink,
          ZoteroCardID: card.id,
        },
        tags: metadata.tags,
      },
    });

    await this.moveNoteToDeck(noteId, metadata.deckName);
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

  async upsertCards(
    cards: CardData[],
    onProgress?: (completed: number, total: number) => void,
  ): Promise<{ added: number; updated: number }> {
    const chunkSize = 25;
    let added = 0;
    let updated = 0;
    let completed = 0;

    for (let start = 0; start < cards.length; start += chunkSize) {
      const chunk = cards.slice(start, start + chunkSize);
      const noteIdLists = await this.invokeMulti<number[]>(
        "lookup-card-notes",
        chunk.map((card) => ({
          action: "findNotes",
          params: {
            query: `"note:${this.noteTypeName}" "ZoteroCardID:${card.id}"`,
          },
        })),
      );
      const preparedCards: PreparedCardUpsert[] = [];

      for (let index = 0; index < chunk.length; index++) {
        preparedCards.push(
          await this.prepareCardUpsert(chunk[index], noteIdLists[index]?.[0]),
        );
      }

      const writeActions: AnkiAction[] = [];
      for (const prepared of preparedCards) {
        if (prepared.existingNoteId) {
          writeActions.push(
            {
              action: "updateNote",
              params: {
                note: {
                  id: prepared.existingNoteId,
                  fields: prepared.fields,
                  tags: prepared.metadata.tags,
                },
              },
            },
            {
              action: "notesInfo",
              params: { notes: [prepared.existingNoteId] },
            },
          );
          updated++;
        } else {
          writeActions.push({
            action: "addNote",
            params: {
              note: {
                deckName: prepared.metadata.deckName,
                modelName: this.noteTypeName,
                fields: prepared.fields,
                tags: prepared.metadata.tags,
                options: {
                  allowDuplicate: !!prepared.blockId,
                },
              },
            },
          });
          added++;
        }
      }

      const writeResults = await this.invokeMulti<any>(
        "write-cards-and-read-card-ids",
        writeActions,
      );
      const moveActions: AnkiAction[] = [];
      let resultIndex = 0;

      for (const prepared of preparedCards) {
        if (prepared.existingNoteId) {
          resultIndex++;
          const notes = writeResults[resultIndex++] as AnkiNoteInfo[];
          const cardIds = notes[0]?.cards ?? [];

          if (cardIds.length > 0) {
            moveActions.push({
              action: "changeDeck",
              params: {
                cards: cardIds,
                deck: prepared.metadata.deckName,
              },
            });
          }
        } else {
          resultIndex++;
        }
      }

      await this.invokeMulti("move-cards-to-decks", moveActions);

      for (let index = 0; index < preparedCards.length; index++) {
        completed++;
        onProgress?.(completed, cards.length);
      }
    }

    return { added, updated };
  }

  async deleteCards(
    cardIds: string[],
    onProgress?: (completed: number, total: number) => void,
  ): Promise<void> {
    const chunkSize = 25;
    let completed = 0;

    for (let start = 0; start < cardIds.length; start += chunkSize) {
      const chunk = cardIds.slice(start, start + chunkSize);
      const noteIdLists = await this.invokeMulti<number[]>(
        "lookup-deleted-card-notes",
        chunk.map((cardId) => ({
          action: "findNotes",
          params: {
            query: `"note:${this.noteTypeName}" "ZoteroCardID:${cardId}"`,
          },
        })),
      );
      const deleteActions = noteIdLists
        .filter((noteIds) => noteIds.length > 0)
        .map((noteIds) => ({
          action: "deleteNotes",
          params: { notes: noteIds },
        }));

      await this.invokeMulti("delete-cards", deleteActions);

      for (let index = 0; index < chunk.length; index++) {
        completed++;
        onProgress?.(completed, cardIds.length);
      }
    }
  }

  private async prepareCardUpsert(
    card: CardData,
    existingNoteId?: number,
  ): Promise<PreparedCardUpsert> {
    const formattedFields = await this.formatCard(card);

    this.linkStylesInjected = false;
    const zoteroLink = await this.getZoteroLink(
      card.itemKey,
      card.itemId,
      card.blockId,
    );
    const metadata = await this.getAnkiNoteMetadata(card.itemId);

    await this.ensureDeck(metadata.deckName);

    return {
      existingNoteId: existingNoteId ?? null,
      blockId: card.blockId,
      fields: {
        Text: formattedFields.text,
        Extra: formattedFields.extra,
        ZoteroLink: zoteroLink,
        ZoteroCardID: card.id,
      },
      metadata,
    };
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
  private async getZoteroLink(
    itemKey: string,
    itemId: string,
    blockId?: string,
  ): Promise<string> {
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

      if (blockId) {
        const link = passageURL("md", {
          scope: libraryScope(item),
          key: itemKey,
          block: blockId,
        });
        return this.wrapLinkContent({
          left: this.buildLinkedTitle((await this.resolveParent(item)) ?? item),
          right: `<a href="${link}" title="Open Markdown card in Zotero">➡️</a>`,
        });
      }

      if (item.isAnnotation()) {
        // For annotations: use open-pdf link
        const parentID = item.parentItemID;

        // Type guard: check if parentID is a valid number
        if (!parentID || typeof parentID !== "number") {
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
        // A printed page label may differ from its physical page. The key suffices.
        const link = `zotero://open-pdf/${libraryScope(parentItem)}/items/${parentKey}?annotation=${itemKey}`;

        const parentForDisplay =
          (await this.resolveParent(parentItem)) ?? parentItem;
        const parentLinkHtml = this.buildLinkedTitle(parentForDisplay);

        return this.wrapLinkContent({
          left: parentLinkHtml,
          right: `<a href="${link}">➡️</a>`,
        });
      } else if (item.isNote()) {
        // For notes: check if it has a parent (child note)
        const parentID = item.parentItemID;

        // Type guard: check if parentID is a valid number
        if (parentID && typeof parentID === "number") {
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
            const link = `zotero://open-pdf/${libraryScope(parentItem)}/items/${parentKey}`;
            const parentForDisplay =
              (await this.resolveParent(parentItem)) ?? parentItem;
            const parentLinkHtml = this.buildLinkedTitle(parentForDisplay);
            return this.wrapLinkContent({
              left: parentLinkHtml,
              right: `<span style="display: inline-flex; gap: 6px;"><a href="${link}">📄</a><a href="zotero://select/${libraryScope(item)}/items/${itemKey}">📝</a></span>`,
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
    const link = `zotero://select/${item ? libraryScope(item) : "library"}/items/${itemKey}`;
    const parentForDisplay = item ? await this.resolveParent(item) : null;
    const parentLinkHtml = this.buildLinkedTitle(parentForDisplay);

    return this.wrapLinkContent({
      left: parentLinkHtml,
      right: `<a href="${link}">➡️</a>`,
    });
  }

  private async formatCard(card: CardData): Promise<FormattedClozeFields> {
    if (!card.blockId)
      return this.formatClozeFields(card.question, card.answer);

    // Only load local assets when writing a confirmed card. No remote fetches
    // and no local paths in Anki fields. Names are stable across retries.
    const images = new Map<string, string>();
    const media = {
      imageName: (path: string) => {
        const ext = /\.(png|gif|jpe?g|webp)$/i.exec(path)?.[1];
        if (!ext) throw new Error(`Unsupported Markdown image: ${path}`);
        const name = `zotero-${card.itemKey}-${Zotero.Utilities.Internal.md5(path)}.${ext.toLowerCase()}`;
        images.set(path, name);
        return name;
      },
    };
    const question = renderCardMarkdown(card.question, media);
    const answer = renderCardMarkdown(card.answer, media);
    if (images.size) {
      const item = await Zotero.Items.getAsync(card.itemId);
      const api = (Zotero as any).ScholarSketch?.api?.markdown;
      if (!api?.resolveImageAsset)
        throw new Error("Markdown images require bundled Scholar Sketch.");
      for (const [path, filename] of images) {
        const url = await api.resolveImageAsset(item, path);
        const data =
          /^data:image\/(?:png|gif|jpeg|webp);base64,([a-z0-9+/=]+)$/i.exec(
            url,
          )?.[1];
        if (!data) throw new Error(`Cannot load Markdown image: ${path}`);
        await this.invoke("storeMediaFile", { filename, data });
      }
    }
    return this.formatClozeFields(question, answer, true, card.storedQuestion);
  }

  private formatClozeFields(
    question: string,
    answer: string,
    markdown = false,
    storedQuestion = false,
  ): FormattedClozeFields {
    const questionText = question ?? "";
    const answerText = answer ?? "";

    const answerFormatted = markdown
      ? answerText
      : this.formatAnswerField(answerText);
    if (!storedQuestion && this.hasClozeSyntax(questionText)) {
      const normalized = this.normalizeClozeSyntax(questionText);
      return {
        text: markdown ? normalized : this.formatQuestionField(normalized),
        extra: answerFormatted,
      };
    }

    const questionFormatted = markdown
      ? this.escapeClozeDeletionContent(questionText)
      : this.formatQuestionField(
          this.escapeClozeSyntaxInIgnoredSegments(questionText),
        );
    const clozeAnswer = answerFormatted || "&nbsp;";

    if (answerFormatted && this.containsNestedClozeDelimiter(answerFormatted)) {
      return {
        text: `${questionFormatted}<div class="anki-answer-cloze">{{c1::<span class="anki-answer-placeholder"></span>}}</div>`,
        extra: answerFormatted,
      };
    }

    return {
      text: `${questionFormatted}<div class="anki-answer-cloze">{{c1::${this.escapeClozeDeletionContent(clozeAnswer)}}}</div>`,
      extra: "",
    };
  }

  private hasClozeSyntax(text: string): boolean {
    const { processed } = this.protectClozeIgnoredSegments(text);
    return /\{\{\s*(?:c\d+::)?[^{}\n]+?\}\}/i.test(processed);
  }

  private normalizeClozeSyntax(text: string): string {
    const { processed, segments } = this.protectClozeIgnoredSegments(text);
    const normalized = processed.replace(
      /\{\{([^{}\n]+?)\}\}/g,
      (match, inner: string) => {
        const content = inner.trim();
        if (!content) {
          return match;
        }

        const explicit = content.match(/^c([1-9]\d*)::([\s\S]+)$/i);
        if (explicit) {
          return `{{c${explicit[1]}::${explicit[2].trim()}}}`;
        }

        return `{{c1::${content}}}`;
      },
    );

    return this.restoreClozeIgnoredSegments(normalized, segments, true);
  }

  private protectClozeIgnoredSegments(text: string): {
    processed: string;
    segments: string[];
  } {
    const segments: string[] = [];
    const processed = text.replace(
      /```[\s\S]*?```|<pre><code>[\s\S]*?<\/code><\/pre>|<code>[\s\S]*?<\/code>/gi,
      (match) => {
        const token = `__CLOZE_IGNORED_${segments.length}__`;
        segments.push(match);
        return token;
      },
    );

    return { processed, segments };
  }

  private restoreClozeIgnoredSegments(
    text: string,
    segments: string[],
    escapeBraces = false,
  ): string {
    let restored = text;
    segments.forEach((segment, index) => {
      const restoredSegment = escapeBraces
        ? this.escapeClozeDeletionContent(segment)
        : segment;
      restored = restored
        .split(`__CLOZE_IGNORED_${index}__`)
        .join(restoredSegment);
    });
    return restored;
  }

  private escapeClozeSyntaxInIgnoredSegments(text: string): string {
    const { processed, segments } = this.protectClozeIgnoredSegments(text);
    return this.restoreClozeIgnoredSegments(processed, segments, true);
  }

  private escapeClozeDeletionContent(html: string): string {
    return html.replace(/\{\{/g, "&#123;&#123;");
  }

  private containsNestedClozeDelimiter(text: string): boolean {
    return text.includes("{{") || text.includes("}}");
  }

  private formatQuestionField(question: string): string {
    const formatted = this.formatMath(question ?? "");
    return this.renderLineBlocks(formatted);
  }

  private formatAnswerField(answer: string): string {
    const formatted = this.formatMath(answer ?? "");
    const { processed: mathProtected, blocks: mathBlocks } =
      this.extractMathBlocks(formatted);
    const normalized = mathProtected
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/\r\n/g, "\n");
    const { processed, blocks } = this.extractCodeBlocks(normalized);
    const lines = processed
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length === 0) {
      return "";
    }

    const items = lines
      .map((line) => {
        if (blocks.has(line)) {
          const blockHtml = this.sanitizeAllowedHtml(blocks.get(line) ?? "");
          return `<li class="anki-answer-item anki-answer-item--code">${blockHtml}</li>`;
        }
        if (mathBlocks.has(line)) {
          const mathHtml = this.escapeHtml(mathBlocks.get(line) ?? "");
          return `<li><span class="anki-answer-text anki-answer-text--math">${mathHtml}</span></li>`;
        }

        return `<li><span class="anki-answer-text">${this.sanitizeAllowedHtml(line)}</span></li>`;
      })
      .join("");

    return `<ul class="anki-answer-list">${items}</ul>`;
  }

  private renderLineBlocks(text: string): string {
    if (!text) {
      return "";
    }

    const { processed: mathProtected, blocks: mathBlocks } =
      this.extractMathBlocks(text);
    const normalized = mathProtected
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/\r\n/g, "\n");
    const { processed, blocks } = this.extractCodeBlocks(normalized);
    const lines = processed.split("\n");
    return lines
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return `<div class="anki-line anki-line--spacer"></div>`;
        }

        if (blocks.has(trimmed)) {
          const blockHtml = this.sanitizeAllowedHtml(blocks.get(trimmed) ?? "");
          return `<div class="anki-line anki-line--code">${blockHtml}</div>`;
        }
        if (mathBlocks.has(trimmed)) {
          const mathHtml = this.escapeHtml(mathBlocks.get(trimmed) ?? "");
          return `<div class="anki-line anki-line--math">${mathHtml}</div>`;
        }

        return `<div class="anki-line">${this.sanitizeAllowedHtml(trimmed)}</div>`;
      })
      .join("");
  }

  private extractCodeBlocks(text: string): {
    processed: string;
    blocks: Map<string, string>;
  } {
    const blocks = new Map<string, string>();
    let counter = 0;
    const replaceBlock = (match: string) => {
      const token = `__CODE_BLOCK_${counter++}__`;
      blocks.set(token, match);
      return `\n${token}\n`;
    };

    let processed = text.replace(/```[\s\S]*?```/g, replaceBlock);
    processed = processed.replace(
      /<pre><code>[\s\S]*?<\/code><\/pre>/gi,
      replaceBlock,
    );
    processed = processed.replace(
      /<code>([\s\S]*?)<\/code>/gi,
      (match, inner) => {
        const trimmedInner = inner.trim();
        if (!trimmedInner.includes("\n")) {
          return match;
        }
        const block = `<pre><code>${trimmedInner}</code></pre>`;
        return replaceBlock(block);
      },
    );
    return { processed, blocks };
  }

  private extractMathBlocks(text: string): {
    processed: string;
    blocks: Map<string, string>;
  } {
    const blocks = new Map<string, string>();
    let counter = 0;
    let processed = text.replace(/\\\[[\s\S]*?\\\]/g, (match) => {
      const token = `__MATH_BLOCK_${counter++}__`;
      blocks.set(token, match);
      return `\n${token}\n`;
    });

    if (blocks.size === 0) {
      return { processed, blocks };
    }

    const mathTokenRegex =
      /<pre[^>]*>\s*(?:<code[^>]*>)?\s*(__MATH_BLOCK_\d+__)\s*(?:<\/code>)?\s*<\/pre>/gi;
    processed = processed.replace(mathTokenRegex, "\n$1\n");

    const fencedMathRegex =
      /```[ \t]*[\w+-]*[ \t]*\n\s*(__MATH_BLOCK_\d+__)\s*```/g;
    processed = processed.replace(fencedMathRegex, "\n$1\n");

    const inlineCodeMathRegex =
      /<code[^>]*>\s*(__MATH_BLOCK_\d+__)\s*<\/code>/gi;
    processed = processed.replace(inlineCodeMathRegex, "\n$1\n");

    return { processed, blocks };
  }

  private sanitizeAllowedHtml(text: string): string {
    if (!text) {
      return "";
    }

    const placeholders: string[] = [];
    let result = text.replace(
      /<(\/?)(b|i|code|pre|a)([^>]*)?>/gi,
      (_, slash, tag, attrs = "") => {
        const normalizedTag = (tag as string).toLowerCase();
        const token = `__ALLOWED_TAG_${placeholders.length}__`;
        if (slash) {
          placeholders.push(`</${normalizedTag}>`);
          return token;
        }

        if (normalizedTag === "a") {
          const hrefMatch = attrs.match(
            /href\s*=\s*("([^"]+)"|'([^']+)'|([^\s>]+))/i,
          );
          const href = hrefMatch
            ? (hrefMatch[2] ?? hrefMatch[3] ?? hrefMatch[4] ?? "")
            : "";
          if (!this.isAllowedHref(href)) {
            placeholders.push("");
            return token;
          }
          const safeHref = this.escapeHtmlAttribute(href.trim());
          placeholders.push(`<a href="${safeHref}">`);
          return token;
        }

        placeholders.push(`<${normalizedTag}>`);
        return token;
      },
    );

    result = this.escapeHtml(result);

    placeholders.forEach((tag, idx) => {
      const token = `__ALLOWED_TAG_${idx}__`;
      result = result.split(token).join(tag);
    });

    return result
      .replace(/&amp;#123;/g, "&#123;")
      .replace(/&amp;#125;/g, "&#125;");
  }

  private escapeHtml(text: string): string {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  private escapeHtmlAttribute(text: string): string {
    return text
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  private isAllowedHref(href: string): boolean {
    if (!href) {
      return false;
    }

    const lower = href.trim().toLowerCase();
    return this.allowedLinkProtocols.some((protocol) =>
      lower.startsWith(protocol),
    );
  }

  private wrapLinkContent(content: {
    left?: string | null;
    right: string;
  }): string {
    const styleSnippet = this.linkStylesInjected
      ? ""
      : `<style>
                body{margin:0!important;}
                #qa{margin:0!important;padding:0!important;}
                .card{font-family:arial;font-size:20px;text-align:left;color:#000;background:#fff;padding:16px 20px;box-sizing:border-box;}
                .mobile .card{font-family:arial;font-size:20px;text-align:left;color:#000;background:#fff;padding:16px 20px;box-sizing:border-box;}
                a:link{color:purple;}
                .text{font-size:20px!important;}
                .cloze{font-weight:normal!important;color:blue!important;font-size:20px;}
                b{color:red!important;}
                i{color:green!important;}
                .anki-line{margin-bottom:10px;line-height:1.45;}
                .anki-line--spacer{margin-bottom:16px;}
                .anki-line--math{margin:12px 0;text-align:center;font-size:22px;}
                .card code{background:#f1f3f5;border-radius:6px;padding:2px 6px;font-family:"SFMono-Regular",Consolas,"Liberation Mono",Menlo,monospace;font-size:0.9em;}
                .anki-line--code,.anki-answer-item--code{list-style:none;margin-left:0;display:block;background:#f5f5f5;border-radius:14px;padding:12px 16px;border:1px solid rgba(0,0,0,0.05);}
                .anki-line--code{margin-bottom:12px;}
                .anki-line--code + .anki-line--code,.anki-answer-item--code + .anki-answer-item--code{margin-top:12px;}
                .anki-line--code pre,.anki-line--code code,.anki-answer-item--code pre,.anki-answer-item--code code{background:transparent;border:none;padding:0;margin:0;font-family:"SFMono-Regular",Consolas,"Liberation Mono",Menlo,monospace;font-size:0.9em;line-height:1.5;overflow-x:auto;white-space:pre-wrap;display:block;}
                .anki-answer-list{margin:12px 0 0 1.2em;padding:0;list-style-type:disc;}
                .anki-answer-list li{margin-bottom:8px;line-height:1.45;}
                .anki-answer-text{font-size:20px;color:blue;}
                .anki-answer-text--math{display:block;text-align:center;font-size:22px;color:inherit;}
                .anki-answer-cloze{margin-top:12px;}
                .anki-bubble{display:inline-flex;align-items:center;gap:6px;background:#e6e8ff;color:#7f1aa3 !important;border-radius:999px;padding:4px 12px;font-size:0.85em;font-weight:500;}
                .anki-bubble a{color:#7f1aa3 !important;text-decoration:none;}
                .mobile .anki-answer-list li{margin-bottom:8px;}
                .zotero-link{border-top:none!important;padding-top:0!important;margin-top:0!important;}
                .zotero-link-bar{border-bottom:1px solid rgba(0,0,0,0.08);padding-bottom:8px;margin-bottom:12px;}
            </style>`;
    this.linkStylesInjected = true;

    const leftContent = content.left
      ? `<span class="anki-bubble" style="color: #8f77ff;">${content.left}</span>`
      : "";
    const left = `<span style="flex: 1 1 auto; min-width: 0;">${leftContent}</span>`;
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

          if (
            parentItem.topLevelItem &&
            parentItem.topLevelItem !== parentItem
          ) {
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
    const parentLink = `zotero://select/${libraryScope(parentItem)}/items/${parentKey}`;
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

  private async getAnkiNoteMetadata(itemId: string): Promise<AnkiNoteMetadata> {
    const tags = new Set<string>();
    let deckName = this.deckName;
    let hasDeckTag = false;

    try {
      const item = await Zotero.Items.getAsync(itemId);
      if (item && typeof item.getTags === "function") {
        const zoteroTags = item.getTags();
        for (const tag of zoteroTags) {
          const tagName = (tag?.tag ?? "").trim();
          if (!tagName) {
            continue;
          }

          const normalizedTagName = tagName.toLowerCase();

          if (normalizedTagName === "card") {
            continue;
          }

          if (normalizedTagName.startsWith(this.deckTagPrefix)) {
            const tagDeckName = this.getDeckNameFromTag(tagName);
            if (tagDeckName) {
              deckName = tagDeckName;
              hasDeckTag = true;
            }
            continue;
          }

          tags.add(tagName);
        }
      }

      if (item && !hasDeckTag) {
        const parentDeckName = await this.getParentDeckName(item);
        if (parentDeckName) {
          deckName = parentDeckName;
          hasDeckTag = true;
        }
      }

      if (item && !hasDeckTag) {
        const collectionDeckName =
          await this.getCollectionDeckNameFromRoutes(item);
        if (collectionDeckName) {
          deckName = collectionDeckName;
        }
      }
    } catch (err) {
      ztoolkit.log(
        `[AnkiConnector] Failed to retrieve tags for item ${itemId}: ${err}`,
      );
    }

    return {
      deckName,
      tags: Array.from(tags),
    };
  }

  private getDeckNameFromTag(tagName: string): string | null {
    if (!tagName.toLowerCase().startsWith(this.deckTagPrefix)) {
      return null;
    }

    const deckName = tagName.slice(this.deckTagPrefix.length).trim();
    return deckName || null;
  }

  private async getParentDeckName(item: Zotero.Item): Promise<string | null> {
    const parentItems = await this.getParentCandidateItems(item);

    for (const parentItem of parentItems) {
      const deckName = this.getItemDeckNameFromTags(parentItem);
      if (deckName) {
        return deckName;
      }
    }

    return null;
  }

  private getItemDeckNameFromTags(item: Zotero.Item): string | null {
    if (typeof item.getTags !== "function") {
      return null;
    }

    try {
      for (const tag of item.getTags()) {
        const deckName = this.getDeckNameFromTag((tag?.tag ?? "").trim());
        if (deckName) {
          return deckName;
        }
      }
    } catch (err) {
      ztoolkit.log(
        `[AnkiConnector] Failed to retrieve parent tags for item ${item.id}: ${err}`,
      );
    }

    return null;
  }

  private async getCollectionDeckNameFromRoutes(
    item: Zotero.Item,
  ): Promise<string | null> {
    const projectDeckName = await this.getProjectCollectionDeckName(item);
    if (projectDeckName) {
      return projectDeckName;
    }

    return await this.getArchiveCollectionDeckName(item);
  }

  private async getProjectCollectionDeckName(
    item: Zotero.Item,
  ): Promise<string | null> {
    return await this.getCollectionDeckName(
      item,
      this.projectCollectionName,
      this.projectDeckName,
    );
  }

  private async getArchiveCollectionDeckName(
    item: Zotero.Item,
  ): Promise<string | null> {
    return await this.getCollectionDeckName(
      item,
      this.archiveCollectionName,
      this.archiveDeckName,
    );
  }

  private async getCollectionDeckName(
    item: Zotero.Item,
    rootCollectionName: string,
    rootDeckName: string,
  ): Promise<string | null> {
    const candidateItems = await this.getCollectionCandidateItems(item);

    for (const candidateItem of candidateItems) {
      const collectionIds = this.getSortedCollectionIds(candidateItem);
      for (const collectionId of collectionIds) {
        const deckName = await this.getCollectionDeckNameById(
          collectionId,
          rootCollectionName,
          rootDeckName,
        );
        if (deckName) {
          return deckName;
        }
      }
    }

    return null;
  }

  private async getCollectionCandidateItems(
    item: Zotero.Item,
  ): Promise<Zotero.Item[]> {
    const candidates: Zotero.Item[] = [];
    const seenItemIds = new Set<number>();

    this.addCollectionCandidate(candidates, seenItemIds, item);
    await this.addParentCandidateItems(candidates, seenItemIds, item);

    return candidates;
  }

  private async getParentCandidateItems(
    item: Zotero.Item,
  ): Promise<Zotero.Item[]> {
    const candidates: Zotero.Item[] = [];
    const seenItemIds = new Set<number>();

    await this.addParentCandidateItems(candidates, seenItemIds, item);

    return candidates;
  }

  private async addParentCandidateItems(
    candidates: Zotero.Item[],
    seenItemIds: Set<number>,
    item: Zotero.Item,
  ): Promise<void> {
    const directParent = await this.getDirectParentItem(item);
    this.addCollectionCandidate(candidates, seenItemIds, directParent);

    const topLevelParent = await this.resolveParent(item);
    this.addCollectionCandidate(candidates, seenItemIds, topLevelParent);

    if (directParent) {
      const directParentTopLevel = await this.resolveParent(directParent);
      this.addCollectionCandidate(
        candidates,
        seenItemIds,
        directParentTopLevel,
      );
    }
  }

  private addCollectionCandidate(
    candidates: Zotero.Item[],
    seenItemIds: Set<number>,
    item: Zotero.Item | null | undefined,
  ): void {
    if (!item || !item.id || seenItemIds.has(item.id)) {
      return;
    }

    candidates.push(item);
    seenItemIds.add(item.id);
  }

  private async getDirectParentItem(
    item: Zotero.Item,
  ): Promise<Zotero.Item | null> {
    const parentID = item.parentItemID;
    if (!parentID || typeof parentID !== "number") {
      return null;
    }

    try {
      return await Zotero.Items.getAsync(parentID);
    } catch (err) {
      ztoolkit.log(
        `[AnkiConnector] Failed to retrieve parent item ${parentID}: ${err}`,
      );
      return null;
    }
  }

  private getSortedCollectionIds(item: Zotero.Item): number[] {
    if (typeof item.getCollections !== "function") {
      return [];
    }

    try {
      return [...item.getCollections()].sort((a, b) => a - b);
    } catch (err) {
      ztoolkit.log(
        `[AnkiConnector] Failed to retrieve collections for item ${item.id}: ${err}`,
      );
      return [];
    }
  }

  private getDeckName(rootDeckName: string, collectionName: string): string {
    return `${rootDeckName}::${collectionName}`;
  }

  private async getCollectionDeckNameById(
    collectionId: number,
    rootCollectionName: string,
    rootDeckName: string,
  ): Promise<string | null> {
    let deckName: string | null = null;

    try {
      const collection = await Zotero.Collections.getAsync(collectionId);
      const collectionName = (collection?.name ?? "").trim();

      if (collectionName) {
        let parentID = collection.parentID;
        const seenParentIds = new Set<number>();

        while (parentID && typeof parentID === "number") {
          if (seenParentIds.has(parentID)) {
            break;
          }
          seenParentIds.add(parentID);

          const parentCollection = await Zotero.Collections.getAsync(parentID);
          const parentName = (parentCollection?.name ?? "").trim();

          if (parentName === rootCollectionName) {
            deckName = this.getDeckName(rootDeckName, collectionName);
            break;
          }

          parentID = parentCollection?.parentID;
        }
      }
    } catch (err) {
      ztoolkit.log(
        `[AnkiConnector] Failed to resolve collection ${collectionId}: ${err}`,
      );
    }

    return deckName;
  }

  private async findNotesByCardId(cardId: string): Promise<number[]> {
    return await this.invoke<number[]>("findNotes", {
      query: `"note:${this.noteTypeName}" "ZoteroCardID:${cardId}"`,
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
   * Ensure the target deck exists
   */
  async ensureDeck(deckName = this.deckName): Promise<void> {
    if (!this.knownDeckNames) {
      this.knownDeckNames = new Set(await this.invoke<string[]>("deckNames"));
    }

    if (!this.knownDeckNames.has(deckName)) {
      await this.invoke("createDeck", { deck: deckName });
      this.knownDeckNames.add(deckName);
    }
  }

  private async moveNoteToDeck(
    noteId: number,
    deckName: string,
  ): Promise<void> {
    const notes = await this.invoke<AnkiNoteInfo[]>("notesInfo", {
      notes: [noteId],
    });
    const cardIds = notes[0]?.cards ?? [];

    if (cardIds.length === 0) {
      return;
    }

    await this.invoke("changeDeck", {
      cards: cardIds,
      deck: deckName,
    });
  }

  /**
   * Ensure the Zotero cloze note type exists with sync fields
   */
  async ensureNoteType(): Promise<void> {
    const modelNames = await this.invoke("modelNames");

    if (!modelNames.includes(this.noteTypeName)) {
      ztoolkit.log("[AnkiConnector] Creating Zotero cloze note type...");

      await this.invoke("createModel", {
        modelName: this.noteTypeName,
        inOrderFields: this.noteTypeFields,
        css: this.noteTypeCss,
        isCloze: true,
        cardTemplates: [
          {
            Name: "Cloze",
            Front: "{{ZoteroLink}}\n\n{{cloze:Text}}",
            Back: "{{ZoteroLink}}\n\n{{cloze:Text}}\n\n{{Extra}}",
          },
        ],
      });

      ztoolkit.log("[AnkiConnector] Zotero cloze note type created");
    } else {
      await this.ensureCompatibleNoteType();
    }

    await this.updateNoteTypeStyling();
  }

  private async ensureCompatibleNoteType(): Promise<void> {
    const fieldNames = await this.invoke<string[]>("modelFieldNames", {
      modelName: this.noteTypeName,
    });
    const missingFields = this.noteTypeFields.filter(
      (fieldName) => !fieldNames.includes(fieldName),
    );

    if (missingFields.length > 0) {
      throw new Error(
        `Existing Anki note type "${this.noteTypeName}" is not the cloze-backed version. Delete the old "${this.noteTypeName}" note type in Anki, then run sync again. Missing fields: ${missingFields.join(", ")}.`,
      );
    }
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
   * Return all ZoteroCardID values currently stored in Anki
   */
  async getExistingCardIds(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<Set<string>> {
    const noteIds = await this.invoke<number[]>("findNotes", {
      query: `"note:${this.noteTypeName}"`,
    });

    if (!noteIds || noteIds.length === 0) {
      onProgress?.(0, 0);
      return new Set();
    }

    const cardIds = new Set<string>();
    const chunkSize = 250;

    for (let i = 0; i < noteIds.length; i += chunkSize) {
      const chunk = noteIds.slice(i, i + chunkSize);
      const notes = await this.invoke<AnkiNoteInfo[]>("notesInfo", {
        notes: chunk,
      });

      for (const note of notes) {
        const rawValue = note.fields?.ZoteroCardID?.value ?? "";
        const trimmed = rawValue.trim();
        if (trimmed) {
          cardIds.add(trimmed);
        }
      }

      onProgress?.(Math.min(i + chunkSize, noteIds.length), noteIds.length);
    }

    return cardIds;
  }

  async syncWithAnkiWeb(): Promise<void> {
    await this.invoke("sync");
  }

  private async invokeMulti<T = any>(
    operation: string,
    actions: AnkiAction[],
  ): Promise<T[]> {
    if (actions.length === 0) {
      return [];
    }

    const responses = await this.invoke<AnkiResponse<T>[]>("multi", {
      actions: actions.map((action) => ({
        ...action,
        version: 6,
      })),
    });

    return responses.map((response, index) => {
      if (response.error) {
        throw new Error(
          `AnkiConnect ${operation} ${actions[index].action} failed: ${response.error}`,
        );
      }

      return response.result;
    });
  }

  /**
   * Invoke AnkiConnect API
   */
  private async invoke<T = any>(action: string, params: any = {}): Promise<T> {
    const response = await fetch(getAnkiConnectUrl(), {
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

    ztoolkit.log(`[AnkiConnector] formatMath input: "${text}"`);

    const result = text
      .replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) => {
        const normalizedInner = inner
          .replace(/\r\n/g, "\n")
          .trim()
          .replace(/\n[ \t]*\n+/g, "\n");
        return `\\[${normalizedInner}\\]`;
      })
      .replace(/\$([^$\n]+)\$/g, "\\($1\\)");

    ztoolkit.log(`[AnkiConnector] formatMath output: "${result}"`);

    return result;
  }
}
