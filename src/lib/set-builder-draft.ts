import {
  decodeStoredDraft,
  encodeStoredDraft,
  normalizeDraftTrack,
  normalizeStoredDraft,
} from "@/lib/draft-codec";
import {
  DRAFT_EVENT,
  DRAFT_STORAGE_KEY as STORAGE_KEY,
  DRAFT_STORAGE_KEY_LEGACY,
  DRAFT_STORAGE_KEY_V3_LEGACY,
  readLocal,
  writeLocal,
} from "@/lib/storage-keys";
import { DEFAULT_SET, withClampedSlot, type SetDraft, type SetTrack } from "@/lib/set";

let cachedRaw: string | null | undefined;
let cachedDraft: SetDraft = DEFAULT_SET;
/** Whether the last draft write reached storage (quota, private mode …). */
let draftPersisted = true;

export function normalizeTrack(track: SetTrack): SetTrack {
  return normalizeDraftTrack(track) ?? track;
}

/** Load a setup or uploaded JSON through the same repair path as localStorage. */
export function hydrateDraft(value: unknown): SetDraft | null {
  return normalizeStoredDraft(value);
}

export function isDraftPersisted(): boolean {
  return draftPersisted;
}

/** Tests only: drop session copy and storage-failure flag. */
export function resetDraftSession() {
  cachedRaw = undefined;
  cachedDraft = DEFAULT_SET;
  draftPersisted = true;
}

export function readStoredDraft(): SetDraft {
  // Storage refused the last write: the session copy is the truth.
  if (!draftPersisted) return cachedDraft;
  try {
    const raw =
      readLocal(STORAGE_KEY, DRAFT_STORAGE_KEY_LEGACY) ??
      localStorage.getItem(DRAFT_STORAGE_KEY_V3_LEGACY);
    if (raw === cachedRaw) return cachedDraft;
    cachedRaw = raw;
    if (!raw) {
      cachedDraft = DEFAULT_SET;
      return cachedDraft;
    }
    const parsed = decodeStoredDraft(raw);
    if (!parsed) {
      cachedDraft = DEFAULT_SET;
      return cachedDraft;
    }
    cachedDraft = parsed;
    const cleanRaw = JSON.stringify(cachedDraft);
    if (cleanRaw !== raw) {
      writeLocal(STORAGE_KEY, cleanRaw);
      cachedRaw = cleanRaw;
    }
    return cachedDraft;
  } catch {
    cachedDraft = DEFAULT_SET;
    return cachedDraft;
  }
}

export function subscribeDraft(onStoreChange: () => void) {
  const handler = () => onStoreChange();
  window.addEventListener("storage", handler);
  window.addEventListener(DRAFT_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(DRAFT_EVENT, handler);
  };
}

export function persistDraft(draft: SetDraft) {
  const next = withClampedSlot(draft);
  const raw = encodeStoredDraft(next);
  try {
    writeLocal(STORAGE_KEY, raw);
    draftPersisted = true;
  } catch {
    // The set keeps working for this session; the UI is told below.
    draftPersisted = false;
  }
  cachedRaw = raw;
  cachedDraft = next;
  window.dispatchEvent(new Event(DRAFT_EVENT));
}
