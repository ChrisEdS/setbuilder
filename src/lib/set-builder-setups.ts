import {
  readLocal,
  SETUPS_EVENT,
  SETUPS_STORAGE_KEY as SETUPS_KEY,
  SETUPS_STORAGE_KEY_LEGACY,
  writeLocal,
} from "@/lib/storage-keys";
import type { SetDraft } from "@/lib/set";

export type SavedSetup = {
  id: string;
  name: string;
  savedAt: string;
  draft: SetDraft;
};

export const EMPTY_SETUPS: SavedSetup[] = [];
let setupsRaw: string | null = null;
let setupsSnap: SavedSetup[] = EMPTY_SETUPS;

export function readSetupsSnapshot(): SavedSetup[] {
  let raw = "[]";
  try {
    raw = readLocal(SETUPS_KEY, SETUPS_STORAGE_KEY_LEGACY) || "[]";
  } catch {
    // storage blocked: no saved setups
  }
  if (raw === setupsRaw) return setupsSnap;
  setupsRaw = raw;
  try {
    const parsed = JSON.parse(raw) as SavedSetup[];
    setupsSnap = Array.isArray(parsed) ? parsed : [];
  } catch {
    setupsSnap = [];
  }
  return setupsSnap;
}

export function subscribeSetups(onStoreChange: () => void) {
  window.addEventListener(SETUPS_EVENT, onStoreChange);
  return () => window.removeEventListener(SETUPS_EVENT, onStoreChange);
}

export function writeSetups(setups: SavedSetup[]): boolean {
  const raw = JSON.stringify(setups);
  let stored = true;
  try {
    writeLocal(SETUPS_KEY, raw);
  } catch {
    stored = false;
  }
  // The list follows the change either way; the caller says when it did not persist.
  setupsRaw = raw;
  setupsSnap = setups;
  window.dispatchEvent(new Event(SETUPS_EVENT));
  return stored;
}
