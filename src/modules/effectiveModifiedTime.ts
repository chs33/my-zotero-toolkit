/**
 * Module for adding an "Effective Modified Time" column to Zotero
 * This shows the latest modification time including child items (notes, attachments)
 * SIMPLIFIED VERSION FOR DEBUGGING
 */

import { config } from "../../package.json";

export class EffectiveModifiedTimeColumn {
    private registeredDataKey: string | boolean = false;
    private notifierID: string | boolean = false;

    /**
     * Register the custom column when the plugin starts
     */
    async register() {
        try {
            ztoolkit.log("Starting column registration...");

            const columnOptions: _ZoteroTypes.ItemTreeManager.ItemTreeCustomColumnOptions = {
                dataKey: "effectiveModified",
                label: "Effective Modified",
                pluginID: config.addonID,
                dataProvider: (item: Zotero.Item, dataKey: string) => {
                    // ULTRA defensive - catch absolutely everything
                    try {
                        if (!item) return "";
                        if (typeof item !== 'object') return "";
                        if (!item.id) return "";

                        // Get the effective modified time with children
                        return this.getEffectiveModifiedTime(item);
                    } catch (e) {
                        ztoolkit.log("Error in dataProvider:", e);
                        return "";
                    }
                },
                // Make the column sortable
                zoteroPersist: ["width", "hidden", "sortDirection"],
            };

            // Register the custom column with Zotero's ItemTreeManager.
            this.registeredDataKey = await this.registerColumn(columnOptions);

            ztoolkit.log("Column registered successfully with key:", this.registeredDataKey);

            // Register a notifier to refresh the column when items are modified
            this.notifierID = Zotero.Notifier.registerObserver(
                {
                    notify: async (event: string, type: string, ids: string[] | number[], extraData: any) => {
                        if (type === 'item' && (event === 'modify' || event === 'add' || event === 'delete')) {
                            try {
                                // Add a small delay to ensure database updates are complete
                                await Zotero.Promise.delay(50);

                                // Try multiple methods to force a refresh
                                for (const win of Zotero.getMainWindows()) {
                                    try {
                                        // Method 1: Invalidate through ZoteroPane
                                        const zoteroPane = win.ZoteroPane;
                                        if (zoteroPane && zoteroPane.itemsView) {
                                            const itemsView = zoteroPane.itemsView;

                                            // Try to refresh the tree
                                            if (itemsView.tree) {
                                                itemsView.tree.invalidate();
                                            }

                                            // Also try calling refresh on the view itself
                                            if (typeof itemsView.refresh === 'function') {
                                                itemsView.refresh();
                                            }
                                        }
                                    } catch (e) {
                                        ztoolkit.log("Error refreshing window:", e);
                                    }
                                }
                            } catch (e) {
                                ztoolkit.log("Error in notifier:", e);
                            }
                        }
                    }
                },
                ['item']
            );

            ztoolkit.log("Notifier registered with ID:", this.notifierID);
        } catch (error) {
            ztoolkit.log("Error registering column:", error);
            // Re-throw to see if this is causing the red screen
            throw error;
        }
    }

    /**
     * Unregister the column when the plugin is disabled/unloaded
     */
    async unregister() {
        // Unregister the notifier first
        if (this.notifierID) {
            try {
                Zotero.Notifier.unregisterObserver(this.notifierID as string);
                ztoolkit.log("Notifier unregistered");
            } catch (error) {
                ztoolkit.log("Error unregistering notifier:", error);
            }
        }

        // Then unregister the column
        if (this.registeredDataKey) {
            try {
                await this.unregisterColumn(
                    this.registeredDataKey as string
                );
                ztoolkit.log("Effective Modified Time column unregistered");
            } catch (error) {
                ztoolkit.log("Error unregistering column:", error);
            }
        }
    }

    /**
     * Get the effective modified time for an item
     * Returns the most recent modification time among the item and all its children
     */
    private getEffectiveModifiedTime(item: Zotero.Item): string {
        try {
            // Safety check - if item is invalid, return empty
            if (!item || typeof item !== 'object') {
                return "";
            }

            // Initialize with current item's time
            let latestTime: Date;

            try {
                latestTime = this.getItemModifiedTime(item);
            } catch (e) {
                // If we can't get the item's own time, just return empty
                return "";
            }

            // Check what type of item this is
            const isNote = typeof item.isNote === 'function' ? item.isNote() : false;
            const isAttachment = typeof item.isAttachment === 'function' ? item.isAttachment() : false;

            // For attachments, check for annotations (which are children of attachments)
            if (isAttachment) {
                try {
                    if (typeof item.getAnnotations === 'function') {
                        const annotations = item.getAnnotations();
                        if (Array.isArray(annotations)) {
                            for (const annotation of annotations) {
                                try {
                                    const annotTime = this.getItemModifiedTime(annotation);
                                    if (annotTime && annotTime > latestTime) {
                                        latestTime = annotTime;
                                    }
                                } catch (e) {
                                    // Skip this annotation on error
                                    continue;
                                }
                            }
                        }
                    }
                } catch (e) {
                    // If getting annotations fails, just use attachment's own time
                }
            }

            // For regular items (not notes or attachments), check for children
            if (!isNote && !isAttachment) {
                // This is a regular item, check for children
                try {
                    let children: number[] = [];

                    // Safely get attachments
                    if (typeof item.getAttachments === 'function') {
                        try {
                            const attachments = item.getAttachments();
                            if (Array.isArray(attachments)) {
                                children = children.concat(attachments);
                            }
                        } catch (e) {
                            // Ignore errors getting attachments
                        }
                    }

                    // Safely get notes
                    if (typeof item.getNotes === 'function') {
                        try {
                            const notes = item.getNotes();
                            if (Array.isArray(notes)) {
                                children = children.concat(notes);
                            }
                        } catch (e) {
                            // Ignore errors getting notes
                        }
                    }

                    // Process children (attachments and notes)
                    for (const childID of children) {
                        try {
                            const childItem = Zotero.Items.get(childID);
                            if (childItem) {
                                // Recursively get effective time for child
                                // (this will handle annotations within attachments)
                                const childTimeStr = this.getEffectiveModifiedTime(childItem);
                                if (childTimeStr) {
                                    // Parse the formatted date string back to Date for comparison
                                    const childTime = this.parseFormattedDate(childTimeStr);
                                    if (childTime && childTime > latestTime) {
                                        latestTime = childTime;
                                    }
                                }
                            }
                        } catch (e) {
                            // Skip this child on error
                            continue;
                        }
                    }
                } catch (e) {
                    // If anything fails with children, just use parent's time
                }
            }

            // Format and return
            return this.formatDate(latestTime);
        } catch (error) {
            // On any error, return empty string
            ztoolkit.log("Error in getEffectiveModifiedTime:", error);
            return "";
        }
    }

    /**
     * Get the modification time for a single item
     */
    private getItemModifiedTime(item: Zotero.Item): Date {
        if (!item) {
            return new Date();
        }

        try {
            // Use getField method instead of direct property access
            // This is the proper Zotero API way to get item fields
            let dateModified = null;
            try {
                dateModified = item.getField('dateModified');
            } catch (e) {
                // Field doesn't exist or can't be accessed
            }

            if (dateModified) {
                const date = new Date(dateModified);
                if (date && !isNaN(date.getTime())) {
                    return date;
                }
            }

            // Try dateAdded as fallback
            let dateAdded = null;
            try {
                dateAdded = item.getField('dateAdded');
            } catch (e) {
                // Field doesn't exist or can't be accessed
            }

            if (dateAdded) {
                const date = new Date(dateAdded);
                if (date && !isNaN(date.getTime())) {
                    return date;
                }
            }

            // Last resort
            return new Date();
        } catch (error) {
            ztoolkit.log("Error getting item modified time:", error);
            return new Date();
        }
    }

    /**
     * Format a date for display in the column
     */
    private formatDate(date: Date): string {
        try {
            if (!date || !(date instanceof Date) || isNaN(date.getTime())) {
                return "";
            }

            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, "0");
            const day = String(date.getDate()).padStart(2, "0");
            const hours = String(date.getHours()).padStart(2, "0");
            const minutes = String(date.getMinutes()).padStart(2, "0");
            const seconds = String(date.getSeconds()).padStart(2, "0");

            return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
        } catch (error) {
            return "";
        }
    }

    /**
     * Parse a formatted date string back to a Date object
     * Used for comparing dates from recursive calls
     */
    private parseFormattedDate(dateStr: string): Date | null {
        try {
            if (!dateStr) return null;
            // Format is YYYY-MM-DD HH:MM:SS
            const date = new Date(dateStr);
            if (isNaN(date.getTime())) return null;
            return date;
        } catch (e) {
            return null;
        }
    }

    private async registerColumn(
        options: _ZoteroTypes.ItemTreeManager.ItemTreeCustomColumnOptions,
    ): Promise<string> {
        const itemTreeManager = Zotero.ItemTreeManager as typeof Zotero.ItemTreeManager & {
            registerColumns?: (
                options:
                    | _ZoteroTypes.ItemTreeManager.ItemTreeCustomColumnOptions
                    | _ZoteroTypes.ItemTreeManager.ItemTreeCustomColumnOptions[],
            ) => Promise<string | string[]>;
        };

        if (typeof itemTreeManager.registerColumn === "function") {
            const registeredDataKey = itemTreeManager.registerColumn(options);
            if (!registeredDataKey) {
                throw new Error("Zotero.ItemTreeManager did not register the column");
            }
            return registeredDataKey;
        }

        if (typeof itemTreeManager.registerColumns === "function") {
            const registeredDataKey = await itemTreeManager.registerColumns(options);
            if (!registeredDataKey) {
                throw new Error("Zotero.ItemTreeManager did not register the column");
            }
            return Array.isArray(registeredDataKey)
                ? registeredDataKey[0]
                : registeredDataKey;
        }

        throw new Error("Zotero.ItemTreeManager column registration is unavailable");
    }

    private async unregisterColumn(dataKey: string): Promise<void> {
        const itemTreeManager = Zotero.ItemTreeManager as typeof Zotero.ItemTreeManager & {
            unregisterColumns?: (dataKeys: string | string[]) => Promise<boolean>;
        };

        if (typeof itemTreeManager.unregisterColumn === "function") {
            await itemTreeManager.unregisterColumn(dataKey);
            return;
        }

        if (typeof itemTreeManager.unregisterColumns === "function") {
            await itemTreeManager.unregisterColumns(dataKey);
        }
    }
}

// Export a singleton instance
export const effectiveModifiedTimeColumn = new EffectiveModifiedTimeColumn();
