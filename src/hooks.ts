import { registerPassages, unregisterPassages } from "./modules/passages";
// src/hooks.ts

import { getString, initLocale } from "./utils/locale";
import { createZToolkit } from "./utils/ztoolkit";
import { effectiveModifiedTimeColumn } from "./modules/effectiveModifiedTime";
import { config } from "../package.json";
import { registerPrefsScripts } from "./modules/preferenceScript";
import { AnkiSyncManager } from "./modules/ankiSync";
import { UIManager } from "./modules/ui";
import { CollectionLinkCopier } from "./modules/collectionLinkCopier";
import { ItemLinkCopier } from "./modules/itemLinkCopier";
import { DefaultAttachment } from "./modules/defaultAttachment";
import { LogseqCollectionPanel } from "./modules/logseqCollectionPanel";

async function onStartup(handler?: unknown, readersReady?: Promise<void>) {
  registerPassages(handler, readersReady);
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ]);
  initLocale();
  registerPrefsPane();

  // Register Effective Modified Time column
  ztoolkit.log("Registering Effective Modified Time column...");
  await effectiveModifiedTimeColumn.register();
  ztoolkit.log("Column registration complete");

  // Initialize Anki Sync Manager
  ztoolkit.log("Initializing Anki Sync Manager...");
  addon.data.syncManager = new AnkiSyncManager();
  await addon.data.syncManager.initialize();
  ztoolkit.log("Anki Sync Manager initialized");

  // Initialize UI Manager for Anki Sync
  ztoolkit.log("Initializing Anki Sync UI...");
  addon.data.uiManager = new UIManager(addon.data.syncManager);
  addon.data.uiManager.register();
  ztoolkit.log("Anki Sync UI registered");

  addon.data.collectionLinkCopier = new CollectionLinkCopier();
  addon.data.itemLinkCopier = new ItemLinkCopier();
  addon.data.defaultAttachment = new DefaultAttachment();
  addon.data.logseqCollectionPanel = new LogseqCollectionPanel();

  // Load main windows
  await Promise.all(
    Zotero.getMainWindows().map((win) => onMainWindowLoad(win)),
  );

  addon.data.initialized = true;
  ztoolkit.log("Plugin fully initialized");
}

async function onMainWindowLoad(win: _ZoteroTypes.MainWindow): Promise<void> {
  addon.data.ztoolkit = createZToolkit();

  addon.data.collectionLinkCopier?.register(win);
  addon.data.itemLinkCopier?.register(win);
  addon.data.defaultAttachment?.register(win);
  addon.data.logseqCollectionPanel?.register(win);

  // Re-register UI for new windows if needed
  // The UI manager handles this internally, but we can add window-specific setup here if needed
  ztoolkit.log("Main window loaded");
}

async function onMainWindowUnload(win: Window): Promise<void> {
  addon.data.collectionLinkCopier?.unregister(win as _ZoteroTypes.MainWindow);
  addon.data.itemLinkCopier?.unregister(win as _ZoteroTypes.MainWindow);
  addon.data.defaultAttachment?.unregister(win as _ZoteroTypes.MainWindow);
  addon.data.logseqCollectionPanel?.unregister(win as _ZoteroTypes.MainWindow);
  ztoolkit.unregisterAll();
  addon.data.dialog?.window?.close();
  ztoolkit.log("Main window unloaded");
}

function registerPrefsPane(): void {
  try {
    Zotero.PreferencePanes.register({
      pluginID: config.addonID,
      src: rootURI + "content/preferences.xhtml",
      label: getString("prefs-title"),
      image: `chrome://${config.addonRef}/content/icons/favicon.png`,
    });
    ztoolkit.log("Preferences pane registered");
  } catch (e) {
    ztoolkit.log(`Failed to register preferences pane: ${e}`);
  }
}

async function onShutdown(): Promise<void> {
  unregisterPassages();
  ztoolkit.log("Plugin shutting down...");

  // Unregister Anki Sync UI
  if (addon.data.uiManager) {
    addon.data.uiManager.unregister();
    ztoolkit.log("Anki Sync UI unregistered");
  }

  if (addon.data.syncManager) {
    addon.data.syncManager.shutdown();
    ztoolkit.log("Anki Sync Manager shut down");
  }

  addon.data.collectionLinkCopier?.unregisterAll();
  addon.data.itemLinkCopier?.unregisterAll();
  addon.data.defaultAttachment?.unregisterAll();
  addon.data.logseqCollectionPanel?.shutdown();

  // Unregister Effective Modified Time column
  ztoolkit.log("Unregistering Effective Modified Time column...");
  await effectiveModifiedTimeColumn.unregister();

  // Clean up
  ztoolkit.unregisterAll();
  addon.data.dialog?.window?.close();

  // Clear references
  addon.data.syncManager = undefined;
  addon.data.uiManager = undefined;
  addon.data.collectionLinkCopier = undefined;
  addon.data.itemLinkCopier = undefined;
  addon.data.defaultAttachment = undefined;
  addon.data.logseqCollectionPanel = undefined;

  ztoolkit.log("Plugin shut down complete");
  addon.data.alive = false;
  addon.data.initialized = false;
  // Do not leave an obsolete instance available to the next bootstrap load.
  // @ts-expect-error - Plugin instance is not typed
  if (Zotero[config.addonInstance] === addon) {
    // @ts-expect-error - Plugin instance is not typed
    delete Zotero[config.addonInstance];
  }
}

// Empty stub functions for the example modules to call
async function onNotify(
  event: string,
  type: string,
  ids: Array<string | number>,
  extraData: { [key: string]: any },
) {
  // Do nothing - examples disabled
}

function onShortcuts(type: string) {
  // Do nothing - examples disabled
}

function onDialogEvents(type: string) {
  // Do nothing - examples disabled
}

function onPrefsEvent(type: string, data: { window: Window }) {
  switch (type) {
    case "load":
      registerPrefsScripts(data.window);
      break;
    default:
      break;
  }
}

export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onNotify,
  onShortcuts,
  onDialogEvents,
  onPrefsEvent,
};
