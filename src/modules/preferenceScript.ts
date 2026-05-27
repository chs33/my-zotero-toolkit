import { config } from "../../package.json";
import { getString } from "../utils/locale";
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
  return (
    addon.data.prefs?.window.document?.querySelector(
      `#zotero-prefpane-${config.addonRef}-anki-connect-port`,
    ) ?? null
  ) as HTMLInputElement | null;
}
