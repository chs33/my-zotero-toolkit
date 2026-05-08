// src/modules/ui.ts

import { AnkiSyncManager } from "./ankiSync";
import { config } from "../../package.json";

export class UIManager {
    private syncManager: AnkiSyncManager;

    constructor(syncManager: AnkiSyncManager) {
        this.syncManager = syncManager;
    }

    /**
     * Register UI elements
     */
    register() {
        this.addToolbarButton();
        this.addMenuItems();
    }

    /**
     * Unregister UI elements
     */
    unregister() {
        ztoolkit.unregisterAll();
    }

    /**
     * Add sync button to item toolbar using ztoolkit
     */
    private addToolbarButton() {
        const doc = ztoolkit.getGlobal("document");
        const buttonId = `${config.addonRef}-sync-button`;
        const autoButtonId = `${config.addonRef}-auto-sync-button`;

        // Utility: try to find a target insert point among several known IDs/selectors
        const findInsertPoint = () => {
            // 1) Prefer inserting right next to the New Note button if it exists
            const newNote = doc.getElementById("zotero-tb-note-add") ||
                doc.querySelector('toolbarbutton[id$="note-add"]') ||
                doc.querySelector('[tooltiptext="New Note"]'); // defensive

            if (newNote && newNote.parentNode) {
                return { parent: newNote.parentNode, ref: newNote.nextSibling };
            }

            // 2) Try a list of likely toolbars (different Zotero versions / contexts)
            const toolbarIds = [
                "zotero-item-pane-toolbar",
                "zotero-items-toolbar",
                "zotero-main-toolbar",
                "zotero-toolbar",
                "zotero-tb-item-add",
                "zotero-tb-toolbar" // keep adding if you know other ids
            ];
            for (const id of toolbarIds) {
                const tb = doc.getElementById(id);
                if (tb) return { parent: tb, ref: null };
            }

            // 3) Generic fallback: first toolbar element in the document
            const generic = doc.querySelector("toolbar, hbox[role='toolbar'], #toolbar");
            if (generic) return { parent: generic, ref: null };

            return null;
        };

        // Create XUL toolbarbutton
        const makeSyncButton = () => {
            // If button already exists, just return it
            const existing = doc.getElementById(buttonId);
            if (existing) return existing;

            const btn = doc.createXULElement
                ? doc.createXULElement("toolbarbutton")
                : doc.createElement("toolbarbutton"); // defensive fallback
            btn.id = buttonId;
            btn.classList.add("zotero-tb-button");
            btn.setAttribute("tooltiptext", "Sync cards to Anki");
            btn.setAttribute("image", `chrome://${config.addonRef}/content/icons/anki.png`);
            btn.addEventListener("command", () => this.handleSyncClick());
            return btn;
        };

        const makeAutoSyncButton = () => {
            const existing = doc.getElementById(autoButtonId);
            if (existing) {
                this.updateAutoSyncButton(existing);
                return existing;
            }

            const btn = doc.createXULElement
                ? doc.createXULElement("toolbarbutton")
                : doc.createElement("toolbarbutton");
            btn.id = autoButtonId;
            btn.classList.add("zotero-tb-button");
            btn.setAttribute("type", "checkbox");
            btn.addEventListener("command", () => this.handleAutoSyncToggle(btn));
            this.updateAutoSyncButton(btn);
            return btn;
        };

        // Diagnostics: log what document we got (helps debug whether we are in the right window)
        try {
            const docHref = (doc && (doc.location?.href || (doc.documentElement && doc.documentElement.baseURI))) || "<no-doc-href>";
            ztoolkit.log(`[UIManager] addToolbarButton running. doc href: ${docHref}`);
            // Also log root element name / namespace if available
            const rootName = doc?.documentElement?.nodeName || "<no-root>";
            const ns = doc?.documentElement?.namespaceURI || "<no-namespace>";
            ztoolkit.log(`[UIManager] doc root: ${rootName}, ns: ${ns}`);
        } catch (e) {
            ztoolkit.log(`[UIManager] doc diagnostics failed: ${e}`);
        }

        // Retry loop with capped tries
        let tries = 0;
        const maxTries = 40; // try up to 40 times (40 * 300ms = 12s)
        const intervalMs = 300;

        const attemptInsert = () => {
            tries++;
            // avoid duplicates
            if (doc.getElementById(buttonId) && doc.getElementById(autoButtonId)) {
                this.updateAutoSyncButton(doc.getElementById(autoButtonId));
                ztoolkit.log("[UIManager] Toolbar buttons already present; skipping insert.");
                return;
            }

            const target = findInsertPoint();
            if (!target) {
                if (tries >= maxTries) {
                    ztoolkit.log("[UIManager] Toolbar not found after retries — giving up.");
                    return;
                }
                if (tries % 5 === 0) {
                    // periodic log to reduce spam but still informative
                    ztoolkit.log(`[UIManager] Toolbar not found, retrying... (try ${tries}/${maxTries})`);
                }
                setTimeout(attemptInsert, intervalMs);
                return;
            }

            // Insert
            const syncButton = makeSyncButton();
            const autoSyncButton = makeAutoSyncButton();
            try {
                if (!syncButton.parentNode) {
                    if (target.ref) {
                        target.parent.insertBefore(syncButton, target.ref);
                    } else {
                        target.parent.appendChild(syncButton);
                    }
                }

                const parent = syncButton.parentNode || target.parent;
                if (!autoSyncButton.parentNode) {
                    parent.insertBefore(autoSyncButton, syncButton.nextSibling);
                }

                this.updateAutoSyncButton(autoSyncButton);

                if (target.ref) {
                    ztoolkit.log("[UIManager] Toolbar button inserted next to New Note button (preferred).");
                } else {
                    ztoolkit.log("[UIManager] Toolbar button appended to found toolbar.");
                }
            } catch (e) {
                ztoolkit.log(`[UIManager] Insertion failed: ${e}`);
            }
        };

        attemptInsert();
    }

    private updateAutoSyncButton(button: Element | null) {
        if (!button) {
            return;
        }

        const enabled = this.syncManager.isAutoSyncEnabled();
        if (enabled) {
            button.setAttribute("checked", "true");
        } else {
            button.removeAttribute("checked");
        }
        button.setAttribute(
            "tooltiptext",
            enabled ? "Automatic Anki sync is on" : "Automatic Anki sync is off",
        );
        button.setAttribute(
            "image",
            `chrome://${config.addonRef}/content/icons/${enabled ? "auto-sync-on.svg" : "auto-sync-off.svg"}`,
        );
        button.classList.toggle("checked", enabled);
    }

    private handleAutoSyncToggle(button: Element) {
        const enabled = !this.syncManager.isAutoSyncEnabled();
        this.syncManager.setAutoSyncEnabled(enabled);
        this.updateAutoSyncButton(button);
        ztoolkit.log(`[UIManager] Auto-sync toggled ${enabled ? "on" : "off"}`);
    }





    /**
     * Add menu items
     */
    private addMenuItems() {
        const doc = ztoolkit.getGlobal("document");

        ztoolkit.UI.appendElement(
            {
                tag: "menuitem",
                id: `${config.addonRef}-validate-menuitem`,
                attributes: {
                    label: "Validate Cards in Anki",
                },
                listeners: [
                    {
                        type: "command",
                        listener: () => this.handleValidateClick(),
                    },
                ],
            },
            doc.getElementById("menu_ToolsPopup")
        );

        ztoolkit.UI.appendElement(
            {
                tag: "menuitem",
                id: `${config.addonRef}-update-all-menuitem`,
                attributes: {
                    label: "Update All Cards in Anki",
                },
                listeners: [
                    {
                        type: "command",
                        listener: () => this.handleUpdateAllClick(),
                    },
                ],
            },
            doc.getElementById("menu_ToolsPopup")
        );

        ztoolkit.log("[UIManager] Menu items registered");
    }

    /**
     * Handle sync button click
     */
    private async handleSyncClick() {
        try {
            ztoolkit.log("[UIManager] Sync button clicked");
            await this.syncManager.sync();
        } catch (e) {
            ztoolkit.log(`[UIManager] Sync error: ${e}`);
            ztoolkit.getGlobal("alert")(`Failed to sync with Anki: ${e}\n\nMake sure Anki is running with AnkiConnect installed.`);
        }
    }

    private async handleValidateClick() {
        try {
            ztoolkit.log("[UIManager] Validate cards clicked");
            await this.syncManager.validateCardsInAnki();
        } catch (e) {
            ztoolkit.log(`[UIManager] Validation error: ${e}`);
            ztoolkit.getGlobal("alert")(`Failed to validate cards with Anki: ${e}\n\nMake sure Anki is running with AnkiConnect installed.`);
        }
    }

    private async handleUpdateAllClick() {
        try {
            ztoolkit.log("[UIManager] Update all cards clicked");
            await this.syncManager.updateAllCardsInAnki();
        } catch (e) {
            ztoolkit.log(`[UIManager] Update all cards error: ${e}`);
            ztoolkit.getGlobal("alert")(`Failed to update all cards with Anki: ${e}\n\nMake sure Anki is running with AnkiConnect installed.`);
        }
    }
}
