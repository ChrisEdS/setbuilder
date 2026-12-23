import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_SET, type SetTrack } from "./set.ts";
import {
  isDraftPersisted,
  persistDraft,
  readStoredDraft,
  resetDraftSession,
} from "./set-builder-draft.ts";
import { mediaPathsForDraft } from "./rekordbox-stick.ts";
import {
  DRAFT_STORAGE_KEY,
  DRAFT_STORAGE_KEY_LEGACY,
} from "./storage-keys.ts";

function track(id: string, filePath: string): SetTrack {
  return {
    id,
    name: id,
    artists: ["Ada"],
    album: "",
    durationMs: 180_000,
    uri: "",
    externalUrl: "",
    imageUrl: null,
    phase: "peak",
    role: "groove",
    transition: "unset",
    bpm: "124",
    keyCamelot: "8A",
    note: "",
    comment: "",
    safetyAlt: "",
    source: "rekordbox",
    filePath,
  };
}

function memoryStorage(onWrite?: (key: string, value: string) => void) {
  const store = new Map<string, string>();
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      onWrite?.(key, value);
      store.set(key, value);
    },
    removeItem(key: string) {
      store.delete(key);
    },
  };
}

function installStorage(storage: ReturnType<typeof memoryStorage>) {
  const host = {
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };
  Object.assign(globalThis, { localStorage: storage, window: host });
}

test.beforeEach(() => {
  installStorage(memoryStorage());
  resetDraftSession();
});

test("a storage failure keeps the session copy and marks the draft unpersisted", () => {
  installStorage(
    memoryStorage(() => {
      throw new Error("quota");
    }),
  );
  resetDraftSession();
  const draft = {
    ...DEFAULT_SET,
    title: "Live",
    tracks: [track("a", "/A.mp3")],
  };
  persistDraft(draft);
  assert.equal(isDraftPersisted(), false);
  assert.equal(readStoredDraft().title, "Live");
  assert.equal(readStoredDraft().tracks[0]?.id, "a");
});

test("reconnect media paths follow the stored draft, not a stale click snapshot", () => {
  persistDraft({
    ...DEFAULT_SET,
    tracks: [track("a", "/A.mp3")],
  });
  persistDraft({
    ...DEFAULT_SET,
    tracks: [track("b", "/B.mp3")],
  });
  const library = [
    {
      id: "1",
      title: "A",
      artist: "Ada",
      album: "",
      bpm: "124",
      keyRaw: "8A",
      keyCamelot: "8A",
      durationMs: 180_000,
      comment: "",
      filePath: "/A.mp3",
      artworkPath: "/Art/A.jpg",
    },
    {
      id: "2",
      title: "B",
      artist: "Ada",
      album: "",
      bpm: "124",
      keyRaw: "8A",
      keyCamelot: "8A",
      durationMs: 180_000,
      comment: "",
      filePath: "/B.mp3",
      artworkPath: "/Art/B.jpg",
    },
  ];
  const stale = { ...DEFAULT_SET, tracks: [track("a", "/A.mp3")] };
  const paths = mediaPathsForDraft(readStoredDraft(), library);
  assert.equal(paths.includes("/B.mp3"), true);
  assert.equal(paths.includes("/Art/B.jpg"), true);
  assert.equal(paths.includes("/A.mp3"), false);
  assert.equal(mediaPathsForDraft(stale, library).includes("/A.mp3"), true);
});

test("a later successful write clears the blocked flag", () => {
  let fail = true;
  installStorage(
    memoryStorage(() => {
      if (fail) throw new Error("quota");
    }),
  );
  resetDraftSession();
  persistDraft({ ...DEFAULT_SET, title: "Temp", tracks: [track("a", "/A.mp3")] });
  assert.equal(isDraftPersisted(), false);
  fail = false;
  persistDraft({ ...DEFAULT_SET, title: "Saved", tracks: [track("b", "/B.mp3")] });
  assert.equal(isDraftPersisted(), true);
  assert.equal(readStoredDraft().title, "Saved");
  assert.ok(localStorage.getItem(DRAFT_STORAGE_KEY));
  assert.equal(localStorage.getItem(DRAFT_STORAGE_KEY_LEGACY), null);
});
