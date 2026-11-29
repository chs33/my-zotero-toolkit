import { config } from "../../package.json";
import { getString } from "../utils/locale";
import { getPref, setPref } from "../utils/prefs";
import {
  DEFAULT_ANKI_CONNECT_PORT,
  getAnkiConnectPort,
  isValidAnkiConnectPort,
  setAnkiConnectPort,
} from "./ankiConnectConfig";

export async function registerPrefsScripts(_window: Window) {
  addon.data.prefs = { window: _window };
  updatePrefsUI();
  bindPrefEvents();
  bindLogseqPrefs(_window);
}

function bindLogseqPrefs(win: Window) {
  const keys = [
    "logseqEnabled",
    "logseqGraph",
    "logseqProperty",
    "logseqCLIPath",
  ] as const;
  for (const key of keys) {
    const input = win.document.getElementById(
      `zotero-prefpane-${config.addonRef}-${key}`,
    ) as HTMLInputElement | null;
    if (!input) continue;
    if (key === "logseqEnabled") input.checked = getPref(key);
    else input.value = getPref(key);
    if (input.dataset.logseqBound === "true") continue;
    input.dataset.logseqBound = "true";
    input.addEventListener("change", () => {
      if (key === "logseqEnabled") setPref(key, input.checked);
      else setPref(key, input.value.trim());
      addon.data.logseqCollectionPanel?.refresh();
    });
  }
}

function updatePrefsUI() {
  const input = getPortInput();
  if (!input) {
    return;
  }

  input.value = String(getAnkiConnectPort());
}

function bindPrefEvents() {
  const input = getPortInput();
  if (!input || input.dataset.ankiConnectPortBound === "true") {
    return;
  }

  input.dataset.ankiConnectPortBound = "true";
  input.addEventListener("change", () => {
    if (!isValidAnkiConnectPort(input.value)) {
      input.value = String(setAnkiConnectPort(DEFAULT_ANKI_CONNECT_PORT));
      addon.data.prefs?.window.alert(
        getString("pref-anki-connect-port-invalid"),
      );
      return;
    }

    input.value = String(setAnkiConnectPort(input.value));
  });
}

function getPortInput(): HTMLInputElement | null {
  return (addon.data.prefs?.window.document?.querySelector(
    `#zotero-prefpane-${config.addonRef}-anki-connect-port`,
  ) ?? null) as HTMLInputElement | null;
}
