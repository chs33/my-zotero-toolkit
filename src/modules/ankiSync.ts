// src/modules/ankiSync.ts

import { CardData, CardItemInfo, DiffResult, ParseResult } from "./types";
import { CardParser } from "./cardParser";
import { ItemCollector } from "./itemCollector";
import { DiffCalculator } from "./diffCalculator";
import { StateManager } from "./stateManager";
import { AnkiConnector } from "./ankiConnector";
import { ConfirmDialog } from "./confirmDialog";
import { ValidationDialog } from "./validationDialog";
import { config } from "../../package.json";
import { getPref, setPref } from "../utils/prefs";

interface SyncStats {
  newCardsUpdated: number;
}

interface SyncOptions {
  confirm: boolean;
  showAlerts: boolean;
  syncAnkiWeb: boolean;
  source: "manual" | "auto";
  progress?: ProgressReporter;
}

interface ProgressReporter {
  update(text: string, progress: number): void;
  finish(text: string): void;
  fail(text: string): void;
  close(): void;
}

export class AnkiSyncManager {
  private parser: CardParser;
  private collector: ItemCollector;
  private diffCalculator: DiffCalculator;
  private stateManager: StateManager;
  private ankiConnector: AnkiConnector;
  private confirmDialog: ConfirmDialog;
  private validationDialog: ValidationDialog;
  private autoSyncEnabled = false;
  private autoSyncNotifierID: string | null = null;
  private autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSyncPending = false;
  private syncInProgress = false;
  private readonly autoSyncDebounceMs = 10000;
  private readonly autoSyncRetryMs = 60000;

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
    this.autoSyncEnabled = Boolean(getPref("autoSyncEnabled"));
    this.registerAutoSyncNotifier();

    if (this.autoSyncEnabled) {
      this.scheduleAutoSync("startup");
    }
  }

  shutdown(): void {
    this.clearAutoSyncTimer();
    this.clearRetryTimer();

    if (this.autoSyncNotifierID) {
      try {
        Zotero.Notifier.unregisterObserver(this.autoSyncNotifierID);
        ztoolkit.log("[AnkiSyncManager] Auto-sync notifier unregistered");
      } catch (e) {
        ztoolkit.log(
          `[AnkiSyncManager] Failed to unregister auto-sync notifier: ${e}`,
        );
      }
      this.autoSyncNotifierID = null;
    }
  }

  isAutoSyncEnabled(): boolean {
    return this.autoSyncEnabled;
  }

  setAutoSyncEnabled(enabled: boolean): void {
    this.autoSyncEnabled = enabled;
    setPref("autoSyncEnabled", enabled);

    if (enabled) {
      ztoolkit.log("[AnkiSyncManager] Auto-sync enabled");
      this.scheduleAutoSync("toggle-on");
      return;
    }

    ztoolkit.log("[AnkiSyncManager] Auto-sync disabled");
    this.autoSyncPending = false;
    this.clearAutoSyncTimer();
    this.clearRetryTimer();
  }

  /**
   * Main sync function
   */

  async sync(): Promise<void> {
    const progress = this.createProgressReporter(
      "Anki Sync",
      "Starting sync...",
    );

    try {
      await this.runSync({
        confirm: true,
        showAlerts: true,
        syncAnkiWeb: false,
        source: "manual",
        progress,
      });
    } finally {
      progress.close();
    }
  }

  private async runSync(options: SyncOptions): Promise<boolean> {
    if (this.syncInProgress) {
      if (options.source === "auto") {
        this.autoSyncPending = true;
        this.scheduleRetry();
        return false;
      }

      const message = "A sync is already in progress.";
      const win = Zotero.getMainWindow();
      if (options.showAlerts) {
        Zotero.alert(win, "Sync Error", message);
      }
      throw new Error(message);
    }

    this.syncInProgress = true;

    try {
      // Test Anki connection
      options.progress?.update("Checking Anki connection...", 5);
      const connected = await this.ankiConnector.testConnection();
      if (!connected) {
        throw new Error(
          "Cannot connect to Anki. Make sure Anki is running with AnkiConnect installed.",
        );
      }

      // Ensure deck and note type exist
      options.progress?.update("Preparing Anki deck...", 10);
      await this.ankiConnector.ensureDeck();
      options.progress?.update("Preparing Anki note type...", 15);
      await this.ankiConnector.ensureNoteType();

      // Collect cards (incremental if possible)
      options.progress?.update("Collecting changed Zotero cards...", 20);
      const lastSyncTime = this.stateManager.getState().lastSyncTime;
      const parseResult = await this.collector.collectAllCards(
        lastSyncTime,
        (completed, total) => {
          options.progress?.update(
            `Collecting changed Zotero cards (${completed}/${total})...`,
            this.scaleProgress(20, 40, completed, total),
          );
        },
      );

      // Also need to check for deleted items
      options.progress?.update("Checking for removed Zotero cards...", 42);
      const allCardsMap = await this.getAllCardsMap((completed, total) => {
        options.progress?.update(
          `Checking current Zotero cards (${completed}/${total})...`,
          this.scaleProgress(42, 52, completed, total),
        );
      });

      // Calculate diff
      options.progress?.update("Calculating sync changes...", 55);
      const diff = this.diffCalculator.calculate(
        parseResult.cards,
        this.stateManager.getState(),
        allCardsMap,
      );

      // Check if there are any changes
      if (!this.diffCalculator.hasChanges(diff)) {
        options.progress?.finish("No changes to sync.");
        if (options.showAlerts) {
          const win = Zotero.getMainWindow();
          Zotero.alert(win, "Sync Complete", "No changes to sync.");
        }
        return true;
      }

      // Show confirmation dialog
      if (options.confirm) {
        options.progress?.update("Waiting for sync confirmation...", 58);
        const confirmed = await this.confirmDialog.show(
          diff,
          parseResult.cards,
        );
        if (!confirmed) {
          options.progress?.finish("Sync cancelled.");
          return true;
        }
      }

      // NO MORE WRITEBACK TO ZOTERO!
      // Just sync with Anki
      const totalChanges =
        diff.new.length + diff.modified.length + diff.deleted.length;
      options.progress?.update(
        `Syncing cards to Anki (0/${totalChanges})...`,
        60,
      );
      const syncStats = await this.syncToAnki(diff, (completed, total) => {
        options.progress?.update(
          `Syncing cards to Anki (${completed}/${total})...`,
          this.scaleProgress(60, 92, completed, total),
        );
      });

      if (options.syncAnkiWeb) {
        await this.ankiConnector.syncWithAnkiWeb();
      }

      // Update sync state
      options.progress?.update("Saving sync state...", 95);
      const cardMap = new Map(
        parseResult.cards.map((c) => [c.id, c.lastModified]),
      );
      this.stateManager.updateState(cardMap, diff.deleted);
      await this.stateManager.save();
      options.progress?.finish("Sync complete.");

      if (options.showAlerts) {
        const win = Zotero.getMainWindow();
        const existingNotice =
          syncStats.newCardsUpdated > 0
            ? ` (${syncStats.newCardsUpdated} already existed in Anki and were updated instead)`
            : "";
        Zotero.alert(
          win,
          "Sync Complete",
          `Synced ${diff.new.length} new${existingNotice}, ${diff.modified.length} modified, ${diff.deleted.length} deleted cards.`,
        );
      }

      return true;
    } catch (e) {
      options.progress?.fail("Sync failed.");
      if (options.showAlerts) {
        const win = Zotero.getMainWindow();
        Zotero.alert(win, "Sync Error", `Failed to sync: ${e}`);
      }
      Zotero.debug(
        `${options.source === "auto" ? "Auto sync" : "Sync"} error: ${e}`,
      );
      throw e;
    } finally {
      this.syncInProgress = false;
    }
  }

  private registerAutoSyncNotifier(): void {
    if (this.autoSyncNotifierID) {
      return;
    }

    this.autoSyncNotifierID = Zotero.Notifier.registerObserver(
      {
        notify: async (
          event: _ZoteroTypes.Notifier.Event,
          type: _ZoteroTypes.Notifier.Type,
          ids: string[] | number[],
          extraData: { [key: string]: any },
        ) => {
          await this.handleAutoSyncNotification(event, type, ids, extraData);
        },
      },
      ["item", "item-tag", "collection-item"],
      `${config.addonRef}-auto-sync`,
    );

    ztoolkit.log("[AnkiSyncManager] Auto-sync notifier registered");
  }

  private async handleAutoSyncNotification(
    event: _ZoteroTypes.Notifier.Event,
    type: _ZoteroTypes.Notifier.Type,
    ids: string[] | number[],
    _extraData: { [key: string]: any },
  ): Promise<void> {
    if (!this.autoSyncEnabled) {
      return;
    }

    if (!this.isRelevantAutoSyncEvent(event, type)) {
      return;
    }

    if (!(await this.shouldScheduleAutoSync(event, type, ids))) {
      ztoolkit.log(`[AnkiSyncManager] Auto-sync skipped (${type}:${event})`);
      return;
    }

    this.scheduleAutoSync(`${type}:${event}`);
  }

  private isRelevantAutoSyncEvent(
    event: _ZoteroTypes.Notifier.Event,
    type: _ZoteroTypes.Notifier.Type,
  ): boolean {
    if (type === "item") {
      return (
        event === "add" ||
        event === "modify" ||
        event === "delete" ||
        event === "trash"
      );
    }

    if (type === "item-tag") {
      return (
        event === "add" ||
        event === "modify" ||
        event === "delete" ||
        event === "remove"
      );
    }

    if (type === "collection-item") {
      return (
        event === "add" ||
        event === "delete" ||
        event === "move" ||
        event === "remove"
      );
    }

    return false;
  }

  private async shouldScheduleAutoSync(
    event: _ZoteroTypes.Notifier.Event,
    type: _ZoteroTypes.Notifier.Type,
    ids: string[] | number[],
  ): Promise<boolean> {
    if (type === "item" && (event === "add" || event === "modify")) {
      return await this.idsContainCardItems(ids);
    }

    return true;
  }

  private async idsContainCardItems(
    ids: string[] | number[],
  ): Promise<boolean> {
    for (const id of ids) {
      const itemID = typeof id === "number" ? id : Number(id);
      if (!Number.isFinite(itemID)) {
        continue;
      }

      const item = await Zotero.Items.getAsync(itemID);
      if (!item) {
        continue;
      }

      if (!this.isCardProducingItem(item)) {
        continue;
      }

      if (this.itemHasCardTag(item)) {
        return true;
      }
    }

    return false;
  }

  private isCardProducingItem(item: any): boolean {
    return (
      (typeof item.isAnnotation === "function" && item.isAnnotation()) ||
      (typeof item.isNote === "function" && item.isNote())
    );
  }

  private itemHasCardTag(item: any): boolean {
    if (typeof item.hasTag === "function") {
      return item.hasTag("card");
    }

    if (typeof item.getTags === "function") {
      return item.getTags().some((tag: any) => {
        if (typeof tag === "string") {
          return tag === "card";
        }
        return tag?.tag === "card";
      });
    }

    return false;
  }

  private scheduleAutoSync(reason: string): void {
    if (!this.autoSyncEnabled) {
      return;
    }

    this.autoSyncPending = true;
    this.clearAutoSyncTimer();
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = null;
      this.runAutoSync(reason).catch((e) => {
        ztoolkit.log(`[AnkiSyncManager] Auto-sync runner failed: ${e}`);
      });
    }, this.autoSyncDebounceMs);

    ztoolkit.log(`[AnkiSyncManager] Auto-sync scheduled (${reason})`);
  }

  private async runAutoSync(reason: string): Promise<void> {
    if (!this.autoSyncEnabled) {
      return;
    }

    if (this.syncInProgress) {
      this.autoSyncPending = true;
      this.scheduleRetry();
      return;
    }

    this.autoSyncPending = false;

    try {
      await this.runSync({
        confirm: false,
        showAlerts: false,
        syncAnkiWeb: true,
        source: "auto",
      });

      if (this.autoSyncPending) {
        this.scheduleAutoSync("pending-after-sync");
      } else {
        this.clearRetryTimer();
      }
    } catch (e) {
      this.autoSyncPending = true;
      this.scheduleRetry();
      ztoolkit.log(`[AnkiSyncManager] Auto-sync failed (${reason}): ${e}`);
    }
  }

  private scheduleRetry(): void {
    if (!this.autoSyncEnabled || this.retryTimer) {
      return;
    }

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.autoSyncPending && this.autoSyncEnabled) {
        this.runAutoSync("retry").catch((e) => {
          ztoolkit.log(`[AnkiSyncManager] Auto-sync retry failed: ${e}`);
        });
      }
    }, this.autoSyncRetryMs);

    ztoolkit.log("[AnkiSyncManager] Auto-sync retry scheduled");
  }

  private clearAutoSyncTimer(): void {
    if (this.autoSyncTimer) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private createProgressReporter(
    header: string,
    initialText: string,
  ): ProgressReporter {
    try {
      const progressWindow = new ztoolkit.ProgressWindow(header, {
        closeOnClick: false,
      })
        .createLine({ text: initialText, progress: 0 })
        .show(-1);
      const changeLine = (options: {
        text: string;
        progress: number;
        type?: string;
      }) => {
        try {
          progressWindow.changeLine({
            ...options,
            progress: this.clampProgress(options.progress),
          });
        } catch (e) {
          ztoolkit.log(`[AnkiSyncManager] Failed to update progress: ${e}`);
        }
      };

      return {
        update: (text, progress) => changeLine({ text, progress }),
        finish: (text) => changeLine({ type: "success", text, progress: 100 }),
        fail: (text) => changeLine({ type: "fail", text, progress: 100 }),
        close: () => {
          try {
            progressWindow.close();
          } catch (e) {
            ztoolkit.log(`[AnkiSyncManager] Failed to close progress: ${e}`);
          }
        },
      };
    } catch (e) {
      ztoolkit.log(`[AnkiSyncManager] Failed to show progress: ${e}`);
      return {
        update: () => {},
        finish: () => {},
        fail: () => {},
        close: () => {},
      };
    }
  }

  private scaleProgress(
    start: number,
    end: number,
    completed: number,
    total: number,
  ): number {
    if (total === 0) {
      return end;
    }

    return start + ((end - start) * completed) / total;
  }

  private clampProgress(progress: number): number {
    return Math.max(0, Math.min(100, Math.round(progress)));
  }

  async validateCardsInAnki(): Promise<void> {
    const progress = this.createProgressReporter(
      "Validate Cards in Anki",
      "Starting validation...",
    );

    try {
      progress.update("Checking Anki connection...", 5);
      const connected = await this.ankiConnector.testConnection();
      if (!connected) {
        throw new Error(
          "Cannot connect to Anki. Make sure Anki is running with AnkiConnect installed.",
        );
      }

      progress.update("Collecting Zotero cards...", 15);
      const cardItems = await this.collectCardItemsForValidation(
        (completed, total) => {
          progress.update(
            `Collecting Zotero cards (${completed}/${total})...`,
            this.scaleProgress(15, 50, completed, total),
          );
        },
      );
      const total = cardItems.length;
      const win = Zotero.getMainWindow();

      if (total === 0) {
        progress.finish("No Zotero cards found.");
        Zotero.alert(
          win,
          "Validation Complete",
          "No annotations or notes tagged with #card were found.",
        );
        return;
      }

      progress.update("Loading existing Anki cards...", 55);
      const existingIds = await this.ankiConnector.getExistingCardIds(
        (completed, totalNotes) => {
          progress.update(
            `Loading existing Anki cards (${completed}/${totalNotes})...`,
            this.scaleProgress(55, 85, completed, totalNotes),
          );
        },
      );
      progress.update("Comparing Zotero and Anki cards...", 90);
      const missing = cardItems.filter((item) => !existingIds.has(item.key));

      if (missing.length === 0) {
        progress.finish("Validation complete.");
        Zotero.alert(
          win,
          "Validation Complete",
          `All ${total} card-tagged annotations/notes have cards in Anki.`,
        );
        return;
      }

      progress.finish(`Validation found ${missing.length} missing cards.`);
      await this.validationDialog.showMissing(missing, total);
    } catch (e) {
      progress.fail("Validation failed.");
      const win = Zotero.getMainWindow();
      Zotero.alert(win, "Validation Error", `Failed to validate cards: ${e}`);
      Zotero.debug(`Validation error: ${e}`);
      throw e;
    } finally {
      progress.close();
    }
  }

  async updateAllCardsInAnki(): Promise<void> {
    const progress = this.createProgressReporter(
      "Update All Cards in Anki",
      "Starting full update...",
    );

    try {
      progress.update("Checking Anki connection...", 5);
      const connected = await this.ankiConnector.testConnection();
      if (!connected) {
        throw new Error(
          "Cannot connect to Anki. Make sure Anki is running with AnkiConnect installed.",
        );
      }

      progress.update("Preparing Anki deck...", 10);
      await this.ankiConnector.ensureDeck();
      progress.update("Preparing Anki note type...", 15);
      await this.ankiConnector.ensureNoteType();

      progress.update("Collecting Zotero cards...", 20);
      const parseResult = await this.collector.collectAllCards(
        0,
        (completed, total) => {
          progress.update(
            `Collecting Zotero cards (${completed}/${total})...`,
            this.scaleProgress(20, 50, completed, total),
          );
        },
      );
      const cards = parseResult.cards;
      const win = Zotero.getMainWindow();

      if (cards.length === 0) {
        progress.finish("No Zotero cards found.");
        Zotero.alert(
          win,
          "Update Complete",
          "No annotations or notes tagged with #card were found.",
        );
        return;
      }

      progress.update(`Updating cards in Anki (0/${cards.length})...`, 55);
      const stats = await this.upsertAllCards(cards, (completed, total) => {
        progress.update(
          `Updating cards in Anki (${completed}/${total})...`,
          this.scaleProgress(55, 92, completed, total),
        );
      });
      const cardMap = new Map(cards.map((c) => [c.id, c.lastModified]));

      progress.update("Saving sync state...", 95);
      this.stateManager.updateState(cardMap);
      await this.stateManager.save();
      progress.finish("Full update complete.");

      Zotero.alert(
        win,
        "Update Complete",
        `Updated all ${cards.length} card-tagged annotations/notes in Anki (${stats.added} added, ${stats.updated} updated).`,
      );
    } catch (e) {
      progress.fail("Full update failed.");
      const win = Zotero.getMainWindow();
      Zotero.alert(win, "Update Error", `Failed to update all cards: ${e}`);
      Zotero.debug(`Update all cards error: ${e}`);
      throw e;
    } finally {
      progress.close();
    }
  }

  /**
   * Get all current card IDs (to detect deletions)
   */
  private async getAllCardsMap(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<Map<string, boolean>> {
    const search = new Zotero.Search();
    search.addCondition("tag", "is", "card");
    const itemIds = await search.search();

    const cardMap = new Map<string, boolean>();
    if (itemIds.length === 0) {
      onProgress?.(0, 0);
    }

    let completed = 0;
    for (const itemId of itemIds) {
      const item = await Zotero.Items.getAsync(itemId);
      if (item) {
        cardMap.set(item.key, true);
      }

      completed++;
      onProgress?.(completed, itemIds.length);
    }

    return cardMap;
  }

  private async collectCardItemsForValidation(
    onProgress?: (completed: number, total: number) => void,
  ): Promise<CardItemInfo[]> {
    const search = new Zotero.Search();
    search.addCondition("tag", "is", "card");
    const itemIds = await search.search();
    const items: CardItemInfo[] = [];

    if (itemIds.length === 0) {
      onProgress?.(0, 0);
    }

    let completed = 0;
    for (const itemId of itemIds) {
      const item = await Zotero.Items.getAsync(itemId);
      if (item) {
        items.push({
          key: item.key,
          label: this.describeCardItem(item),
          itemId: item.id,
        });
      }

      completed++;
      onProgress?.(completed, itemIds.length);
    }

    return items;
  }

  private describeCardItem(item: any): string {
    const displayTitle =
      typeof item.getDisplayTitle === "function" ? item.getDisplayTitle() : "";

    if (displayTitle) {
      return displayTitle;
    }

    if (typeof item.isAnnotation === "function" && item.isAnnotation()) {
      const snippet = (item.annotationComment || item.annotationText || "")
        .toString()
        .trim();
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
          const plain = note
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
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
    onProgress?: (completed: number, total: number) => void,
  ): Promise<{ added: number; updated: number }> {
    let added = 0;
    let updated = 0;
    let completed = 0;

    for (const card of cards) {
      const existed = await this.ankiConnector.upsertCard(card);
      if (existed) {
        updated++;
      } else {
        added++;
      }

      completed++;
      onProgress?.(completed, cards.length);
    }

    return { added, updated };
  }

  /**
   * Sync changes to Anki
   */
  private async syncToAnki(
    diff: DiffResult,
    onProgress?: (completed: number, total: number) => void,
  ): Promise<SyncStats> {
    let newCardsUpdated = 0;
    let completed = 0;
    const total = diff.new.length + diff.modified.length + diff.deleted.length;

    // Add new cards
    for (const card of diff.new) {
      const existed = await this.ankiConnector.upsertCard(card);
      if (existed) {
        newCardsUpdated++;
      }

      completed++;
      onProgress?.(completed, total);
    }

    // Update modified cards
    for (const card of diff.modified) {
      await this.ankiConnector.updateCard(card);
      completed++;
      onProgress?.(completed, total);
    }

    // Delete removed cards
    for (const cardId of diff.deleted) {
      await this.ankiConnector.deleteCard(cardId);
      completed++;
      onProgress?.(completed, total);
    }

    return { newCardsUpdated };
  }
}
