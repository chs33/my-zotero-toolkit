import { PatchHelper } from "zotero-plugin-toolkit";
import { getString } from "../utils/locale";
import { getPref } from "../utils/prefs";
import { buildCollectionSelectURL } from "./collectionLinkCopier";
import {
  getLogseqConfig,
  LogseqConfig,
  LogseqConnector,
} from "./logseqConnector";
import {
  buildLogseqPageURL,
  LogseqCollectionLink,
  pagesForCollections,
} from "./logseqCollectionLinks";

export interface LogseqLinkSource {
  getLinks(
    config: LogseqConfig,
    refresh?: boolean,
  ): Promise<LogseqCollectionLink[]>;
  shutdown(): void;
}

type ItemPaneElement = HTMLElement & {
  data?: unknown[];
  mode: string;
  collectionTreeRows?: Zotero.CollectionTreeRow[];
  collectionTreeRow?: Zotero.CollectionTreeRow;
  render(): boolean;
};

interface PaneState {
  root: HTMLElement;
  key: string;
  request: number;
}

interface WindowRegistration {
  active: boolean;
  patch: PatchHelper;
  style: HTMLElement;
  states: WeakMap<ItemPaneElement, PaneState>;
}

const PANEL_CLASS = "myutil-logseq-pages";
const HTML_NS = "http://www.w3.org/1999/xhtml";

function html<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K) {
  return doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
}

export class LogseqCollectionPanel {
  private windows = new Map<_ZoteroTypes.MainWindow, WindowRegistration>();

  constructor(private connector: LogseqLinkSource = new LogseqConnector()) {}

  register(win: _ZoteroTypes.MainWindow) {
    this.unregister(win);
    const prototype = win.customElements.get("item-pane")?.prototype as
      | ItemPaneElement
      | undefined;
    if (!prototype?.render) {
      ztoolkit.log("[Logseq] Item pane unavailable");
      return;
    }

    const style = html(win.document, "style");
    style.textContent = `
      .${PANEL_CLASS} { box-sizing: border-box; width: 100%; min-width: 220px;
        max-width: 420px; padding: 16px 8px 0; text-align: start; color: inherit; }
      .${PANEL_CLASS} header { display: flex; align-items: center; gap: 16px;
        justify-content: space-between; margin-bottom: 8px; }
      .${PANEL_CLASS} h3 { margin: 0; font-size: 1em; }
      .${PANEL_CLASS} p { white-space: normal; overflow-wrap: anywhere; }
      .${PANEL_CLASS} ul { margin: 0; padding-inline-start: 20px;
        max-height: 45vh; overflow: auto; }
      .${PANEL_CLASS} li { margin: 8px 0; overflow-wrap: anywhere; }
      .${PANEL_CLASS} a { color: var(--fill-primary, LinkText); }
    `;
    win.document.documentElement?.append(style);
    const registration: WindowRegistration = {
      active: true,
      style,
      states: new WeakMap(),
      patch: new PatchHelper(),
    };
    this.windows.set(win, registration);
    const update = (pane: ItemPaneElement) => this.update(win, pane);
    registration.patch.setData({
      target: prototype,
      funcSign: "render",
      enabled: true,
      patcher: (original) =>
        function (this: ItemPaneElement) {
          const result = original.call(this);
          update(this);
          return result;
        },
    });
    for (const pane of win.document.querySelectorAll("item-pane")) {
      this.update(win, pane as ItemPaneElement);
    }
  }

  unregister(win: _ZoteroTypes.MainWindow) {
    const registration = this.windows.get(win);
    if (!registration) return;
    registration.active = false;
    registration.patch.disable();
    registration.style.remove();
    for (const root of win.document.querySelectorAll(`.${PANEL_CLASS}`)) {
      root.remove();
    }
    this.windows.delete(win);
  }

  shutdown() {
    for (const win of this.windows.keys()) this.unregister(win);
    this.connector.shutdown();
  }

  refresh() {
    for (const win of this.windows.keys()) {
      for (const pane of win.document.querySelectorAll("item-pane")) {
        this.update(win, pane as ItemPaneElement, true);
      }
    }
  }

  private update(
    win: _ZoteroTypes.MainWindow,
    pane: ItemPaneElement,
    refresh = false,
  ) {
    try {
      const registration = this.windows.get(win);
      if (!registration?.active) return;
      const previous = registration.states.get(pane);
      const urls = this.collectionURLs(pane);
      const messageBox = pane.querySelector("#zotero-item-pane-message-box");
      if (!getPref("logseqEnabled") || !urls.length || !messageBox) {
        if (previous) {
          previous.key = "";
          previous.request++;
          previous.root.remove();
        }
        return;
      }
      const config = getLogseqConfig();
      const key = JSON.stringify([config, urls.sort()]);
      const state = previous ?? {
        root: html(win.document, "section"),
        key: "",
        request: 0,
      };
      registration.states.set(pane, state);
      state.root.className = PANEL_CLASS;
      // Zotero replaces the native message's children on every render.
      // Reattach our section after the item count, keeping the count intact.
      if (state.root.parentElement !== messageBox)
        messageBox.append(state.root);
      if (!refresh && state.key === key) return;
      state.key = key;
      const request = ++state.request;
      const doc = win.document;
      const header = html(doc, "header");
      const title = html(doc, "h3");
      title.textContent = getString("logseq-pages-title");
      const button = html(doc, "button");
      button.type = "button";
      button.textContent = getString("logseq-refresh");
      button.disabled = true;
      button.addEventListener("click", () => this.update(win, pane, true));
      header.append(title, button);
      const body = html(doc, "div");
      body.setAttribute("aria-live", "polite");
      const status = html(doc, "p");
      status.textContent = getString("logseq-loading");
      body.append(status);
      state.root.replaceChildren(header, body);

      const current = () =>
        registration.active &&
        pane.isConnected &&
        state.key === key &&
        state.request === request;
      void this.connector
        .getLinks(config, refresh)
        .then((links) => {
          if (!current()) return;
          const pages = pagesForCollections(links, urls);
          title.textContent = `${getString("logseq-pages-title")} (${pages.length})`;
          if (!pages.length) {
            status.textContent = getString("logseq-no-pages");
          } else {
            const list = html(doc, "ul");
            for (const page of pages) {
              const row = html(doc, "li");
              const link = html(doc, "a");
              const url = buildLogseqPageURL(config.graph, page.uuid);
              link.textContent = page.title;
              link.href = url;
              link.addEventListener("click", (event) => {
                event.preventDefault();
                Zotero.launchURL(url);
              });
              row.append(link);
              list.append(row);
            }
            body.replaceChildren(list);
          }
          button.disabled = false;
        })
        .catch((error) => {
          if (!current()) return;
          status.textContent = getString("logseq-error");
          status.title = String(error);
          button.disabled = false;
          ztoolkit.log(`[Logseq] ${error}`);
        });
    } catch (error) {
      // A failed integration must never interrupt Zotero's native rendering.
      ztoolkit.log(`[Logseq] Could not update collection panel: ${error}`);
    }
  }

  private collectionURLs(pane: ItemPaneElement): string[] {
    if (pane.mode !== "message" || !pane.data || pane.data.length) return [];
    const rows =
      pane.collectionTreeRows ??
      (pane.collectionTreeRow ? [pane.collectionTreeRow] : []);
    if (!rows.length || rows.some((row) => !row.isCollection())) return [];
    const urls: string[] = [];
    for (const row of rows) {
      const collection = row.ref as Zotero.Collection;
      const library = Zotero.Libraries.get(collection.libraryID);
      if (!library || !["user", "group"].includes(library.libraryType))
        continue;
      urls.push(
        buildCollectionSelectURL(
          collection.key,
          library.libraryType as "user" | "group",
          library.libraryTypeID,
        ),
      );
    }
    return urls;
  }
}
