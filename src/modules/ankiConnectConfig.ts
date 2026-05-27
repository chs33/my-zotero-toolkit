import { getPref, setPref } from "../utils/prefs";

export const DEFAULT_ANKI_CONNECT_PORT = 8765;
const MIN_PORT = 1;
const MAX_PORT = 65535;

function parseAnkiConnectPort(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  const normalizedValue = typeof value === "string" ? value.trim() : value;
  if (normalizedValue === "") {
    return null;
  }

  const port =
    typeof normalizedValue === "number"
      ? normalizedValue
      : Number(normalizedValue);

  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return null;
  }

  return port;
}

export function isValidAnkiConnectPort(value: unknown): boolean {
  return parseAnkiConnectPort(value) !== null;
}

export function normalizeAnkiConnectPort(value: unknown): number {
  return parseAnkiConnectPort(value) ?? DEFAULT_ANKI_CONNECT_PORT;
}

export function getAnkiConnectPort(): number {
  return normalizeAnkiConnectPort(getPref("ankiConnectPort"));
}

export function setAnkiConnectPort(value: unknown): number {
  const port = normalizeAnkiConnectPort(value);
  setPref("ankiConnectPort", port);
  return port;
}

export function getAnkiConnectUrl(): string {
  return `http://localhost:${getAnkiConnectPort()}`;
}
