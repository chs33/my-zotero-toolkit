import { config } from "../package.json";
import { DialogHelper } from "zotero-plugin-toolkit";
import hooks from "./hooks";
import { createZToolkit } from "./utils/ztoolkit";
import { AnkiSyncManager } from "./modules/ankiSync";
import { UIManager } from "./modules/ui";
import { CollectionLinkCopier } from "./modules/collectionLinkCopier";
import { ItemLinkCopier } from "./modules/itemLinkCopier";
import { DefaultAttachment } from "./modules/defaultAttachment";
import { LogseqCollectionPanel } from "./modules/logseqCollectionPanel";

class Addon {
  public data: {
    alive: boolean;
    config: typeof config;
    // Env type, see build.js
    env: "development" | "production";
    initialized?: boolean;
    ztoolkit: ZToolkit;
    locale?: {
      current: any;
    };
    prefs?: {
      window: Window;
    };
    dialog?: DialogHelper;
    // Anki Sync components
    syncManager?: AnkiSyncManager;
    uiManager?: UIManager;
    collectionLinkCopier?: CollectionLinkCopier;
    itemLinkCopier?: ItemLinkCopier;
    defaultAttachment?: DefaultAttachment;
    logseqCollectionPanel?: LogseqCollectionPanel;
  };
  // Lifecycle hooks
  public hooks: typeof hooks;
  // APIs
  public api: object;

  constructor() {
    this.data = {
      alive: true,
      config,
      env: __env__,
      initialized: false,
      ztoolkit: createZToolkit(),
    };
    this.hooks = hooks;
    this.api = {};
  }
}

export default Addon;
