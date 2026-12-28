import assert from "node:assert/strict";
import test from "node:test";
import { normalizeStoredDraft } from "./draft-codec.ts";
import {
  fillWithBestMatches,
  fitToSlot,
  reorderDraft,
  undoFitSnapshot,
} from "./extract-set.ts";
import { applyPlaylistLoad } from "./playlist-load.ts";
import type { RekordboxStickSet } from "./rekordbox-stick.ts";
import {
  pinCloser,
  pinOpener,
  pruneDeadAnchors,
  toggleExclude,
  toggleKeep,
  toggleKeepPin,
} from "./set-anchors.ts";
import { SET_SORTS } from "./sort-set.ts";
import {
  clampSlotMinutes,
  DEFAULT_SET,
  MAX_DURATION,
  MIN_DURATION,
  type SetDraft,
  type SetTrack,
} from "./set.ts";
import { assertDraftInvariants, draftInvariantFailures } from "./set-invariants.ts";

function row(
  id: string,
  over: Partial<SetTrack> & { phase?: SetTrack["phase"] } = {},
): SetTrack {
  return {
    id,
    name: id,
    artists: ["X"],
    album: "",
    durationMs: 6 * 60_000,
    uri: "",
    externalUrl: "",
    imageUrl: null,
    phase: over.phase ?? "peak",
    role: over.role ?? "groove",
    transition: "unset",
    bpm: over.bpm ?? "124",
    keyCamelot: over.keyCamelot ?? "8A",
    energyLevel: over.energyLevel ?? 5,
    note: "",
    why: "",
    safetyAlt: "",
    source: "rekordbox",
    ...over,
  };
}

function seed(): SetDraft {
  return {
    ...DEFAULT_SET,
    durationMinutes: 60,
    openerId: "open",
    closerId: "close",
    pinnedIds: ["pin"],
    keptIds: ["keep"],
    excludedIds: ["out"],
    tracks: [
      row("open", { phase: "open", energyLevel: 3, keyCamelot: "8A" }),
      row("pin", { phase: "peak", energyLevel: 8, keyCamelot: "9A" }),
      row("keep", { phase: "rise", energyLevel: 6, keyCamelot: "10A" }),
      row("mid", { phase: "lift", energyLevel: 5, keyCamelot: "7A" }),
      row("close", { phase: "release", energyLevel: 2, keyCamelot: "11A" }),
      row("out", { phase: "peak", role: "safety", energyLevel: 9, keyCamelot: "1A" }),
      row("alt", { phase: "peak", role: "safety", energyLevel: 7, keyCamelot: "8A" }),
    ],
    sourcePool: [
      {
        id: "pool",
        name: "Pool",
        artists: ["X"],
        album: "",
        durationMs: 6 * 60_000,
        uri: "",
        externalUrl: "",
        imageUrl: null,
        bpm: "124",
        keyCamelot: "8A",
        energyLevel: 6,
      },
    ],
  };
}

test("clampSlotMinutes maps 0 and overflow onto 20–480", () => {
  assert.equal(clampSlotMinutes(0), MIN_DURATION);
  assert.equal(clampSlotMinutes(-1), MIN_DURATION);
  assert.equal(clampSlotMinutes(999), MAX_DURATION);
  assert.equal(clampSlotMinutes(undefined), DEFAULT_SET.durationMinutes);
  assert.equal(clampSlotMinutes(60), 60);
});

test("the seed draft satisfies invariants", () => {
  assertDraftInvariants(seed());
});

test("operations keep draft invariants", () => {
  const start = seed();
  const fitted = fitToSlot(start);
  assertDraftInvariants(fitted.draft);
  assertDraftInvariants(undoFitSnapshot(fitted.draft, { before: start, restore: fitted.restore }));
  assertDraftInvariants(fillWithBestMatches(start).draft);
  for (const technique of SET_SORTS) {
    assertDraftInvariants(reorderDraft(start, technique));
  }
  assertDraftInvariants(toggleKeepPin(start, "mid"));
  assertDraftInvariants(toggleKeep(start, "mid"));
  assertDraftInvariants(toggleExclude(start, "mid"));
  assertDraftInvariants(pinOpener(start, "keep"));
  assertDraftInvariants(pinCloser(start, "pin"));
  assertDraftInvariants(toggleKeepPin(start, "alt"));
});

test("loading a wrecked payload repairs it onto invariants", () => {
  const loaded = normalizeStoredDraft({
    title: "Wreck",
    durationMinutes: 0,
    openerId: "missing",
    closerId: "open",
    pinnedIds: ["open", "ghost", "pin"],
    keptIds: ["pin", "keep"],
    excludedIds: ["keep", "out", "nobody"],
    unsortedIds: ["pin", "mid"],
    tracks: [
      row("open", { phase: "peak" }),
      row("pin", { phase: "peak" }),
      row("keep", { phase: "peak" }),
      row("mid", { phase: "peak" }),
      row("out", { phase: "peak" }),
    ],
  });
  assert.ok(loaded);
  assertDraftInvariants(loaded);
  assert.equal(loaded.durationMinutes, 20);
  assert.equal(loaded.openerId, null);
  assert.ok(!(loaded.pinnedIds ?? []).includes("open"));
  assert.ok(!(loaded.pinnedIds ?? []).includes("ghost"));
  assert.equal(loaded.tracks.find((track) => track.id === "out")?.role, "safety");
});

test("pruneDeadAnchors drops ids that are not in the set", () => {
  const next = pruneDeadAnchors({
    ...seed(),
    openerId: "gone",
    pinnedIds: ["pin", "gone"],
    excludedIds: ["out", "nowhere"],
  });
  assert.equal(next.openerId, null);
  assert.deepEqual(next.pinnedIds, ["pin"]);
  assert.deepEqual(next.excludedIds, ["out"]);
  assert.equal(draftInvariantFailures(next).includes("dead-opener"), false);
});

test("replace load of a stick playlist keeps invariants", () => {
  const set: RekordboxStickSet = {
    id: "playlist:9",
    name: "Night",
    path: "Night",
    kind: "playlist",
    missing: 0,
    tracks: [
      {
        id: "n1",
        title: "One",
        artist: "Ada",
        album: "",
        durationMs: 180_000,
        bpm: "124",
        keyRaw: "Am",
        keyCamelot: "8A",
        comment: "",
        filePath: "/One.mp3",
      },
    ],
  };
  const loaded = applyPlaylistLoad(seed(), set, "replace");
  assertDraftInvariants(loaded.draft);
});
