import assert from "node:assert/strict";
import test from "node:test";
import {
  DRAFT_SCHEMA_VERSION,
  decodeStoredDraft,
  encodeStoredDraft,
  normalizeStoredDraft,
  uniqueIncomingDraftTracks,
} from "./draft-codec.ts";

test("migrates an older draft, normalizes tracks and preserves user text", () => {
  const draft = normalizeStoredDraft({
    title: "  My set  ",
    vibe: "  keep spacing  ",
    venue: "Club",
    slot: "Late",
    audience: "Friends",
    gear: "CDJs",
    durationMinutes: 90,
    tracks: [
      {
        id: "t11",
        name: "One",
        artists: ["Ada"],
        note: "  my cue note  ",
        comment: "Energy 7",
      },
    ],
  });
  assert.ok(draft);
  assert.equal(draft.schemaVersion, DRAFT_SCHEMA_VERSION);
  assert.equal(draft.title, "  My set  ");
  assert.equal(draft.vibe, "  keep spacing  ");
  assert.equal(draft.slotKind, undefined);
  assert.equal(draft.tracks[0].note, "");
  assert.equal(draft.tracks[0].comment, "  my cue note  ");
  assert.equal(draft.tracks[0].energyLevel, 7);
  assert.equal(draft.tracks[0].energySource, "tag");
  assert.equal(draft.tracks[0].role, "groove");
  assert.equal(draft.blendMs, 120_000);
});

test("legacy shipped brief samples load empty so placeholders show", () => {
  const draft = normalizeStoredDraft({
    title: "My gig",
    vibe: "Tech house → melodic peak",
    venue: "Club, mid-size, good PA",
    slot: "Peak time · 60 min",
    slotKind: "peaktime",
    audience: "Locals, floor already warm",
    gear: "CDJs / USB",
    tracks: [{ id: "t", name: "One" }],
  });
  assert.ok(draft);
  assert.equal(draft.vibe, "");
  assert.equal(draft.venue, "");
  assert.equal(draft.slot, "");
  assert.equal(draft.audience, "");
  assert.equal(draft.gear, "");
  assert.equal(draft.slotKind, undefined);
  assert.equal(draft.title, "My gig");
});

test("empty brief fields stay empty; slot kind stays unset without a valid value", () => {
  const draft = normalizeStoredDraft({
    title: "Bare",
    tracks: [{ id: "t", name: "One" }],
  });
  assert.ok(draft);
  assert.equal(draft.vibe, "");
  assert.equal(draft.venue, "");
  assert.equal(draft.slot, "");
  assert.equal(draft.audience, "");
  assert.equal(draft.gear, "");
  assert.equal(draft.slotKind, undefined);
  const withKind = normalizeStoredDraft({
    title: "Peak",
    slotKind: "peaktime",
    tracks: [{ id: "t", name: "One" }],
  });
  assert.equal(withKind?.slotKind, "peaktime");
});

test("a measured Energy Level survives save and load, an anonymous 1 does not", () => {
  const draft = normalizeStoredDraft({
    title: "Energy",
    tracks: [
      {
        id: "m",
        name: "Measured",
        energyLevel: 7,
        energySource: "measured",
        keyCamelot: "7A",
        bpm: "125",
      },
      { id: "anon", name: "Placeholder", energyLevel: 1 },
      { id: "soft", name: "Prior", energy: 0.62 },
    ],
  });
  assert.ok(draft);
  const round = decodeStoredDraft(encodeStoredDraft(draft));
  assert.equal(round?.tracks[0].energyLevel, 7);
  assert.equal(round?.tracks[0].energySource, "measured");
  assert.equal(round?.tracks[1].energyLevel, undefined);
  assert.equal(round?.tracks[2].energy, 0.62);
  assert.equal(round?.tracks[2].energyLevel, undefined);
});

test("keeps a finite overlap and drops a missing or nonsense length", () => {
  const kept = normalizeStoredDraft({
    title: "Overlap",
    tracks: [
      { id: "t", name: "One", overlapMs: 90_000 },
      { id: "u", name: "Two", overlapMs: 0 },
    ],
  });
  const dropped = normalizeStoredDraft({
    title: "Overlap",
    tracks: [
      { id: "t", name: "One" },
      { id: "u", name: "Two", overlapMs: -5 },
      { id: "v", name: "Three", overlapMs: "90" },
    ],
  });
  assert.equal(kept?.tracks[0].overlapMs, 90_000);
  assert.equal(kept?.tracks[1].overlapMs, 0);
  assert.equal(dropped?.tracks[0].overlapMs, undefined);
  assert.equal(dropped?.tracks[1].overlapMs, undefined);
  assert.equal(dropped?.tracks[2].overlapMs, undefined);
  assert.equal(kept?.schemaVersion, DRAFT_SCHEMA_VERSION);
});

test("keeps a known mix time and falls back when the field is missing or unknown", () => {
  const quick = normalizeStoredDraft({
    title: "Quick",
    blendMs: 30_000,
    tracks: [{ id: "t", name: "One" }],
  });
  const odd = normalizeStoredDraft({
    title: "Odd",
    blendMs: 90_000,
    tracks: [{ id: "t", name: "One" }],
  });
  assert.equal(quick?.blendMs, 30_000);
  assert.equal(odd?.blendMs, 120_000);
});

test("drops generated notes and migrates a legacy rekordbox path", () => {
  const draft = normalizeStoredDraft({
    title: "Legacy",
    tracks: [
      {
        id: "generated",
        name: "Generated",
        note: "lift/groove · Übergang: long-blend · Nachbar-Key (±1)",
      },
      {
        id: "path",
        name: "Path",
        source: "rekordbox",
        note: "/Contents/Artist/Track.mp3",
      },
    ],
  });
  assert.ok(draft);
  assert.equal(draft.tracks[0].note, "");
  assert.equal(draft.tracks[0].comment, "");
  assert.equal(draft.tracks[1].note, "");
  assert.equal(draft.tracks[1].comment, "");
  assert.equal(draft.tracks[1].filePath, "/Contents/Artist/Track.mp3");
});

test("repairs duplicate and missing ids deterministically across both collections", () => {
  const old = {
    title: "IDs",
    tracks: [
      { id: "t11", name: "A" },
      { id: "t11", name: "B" },
      { id: "groove-t11", name: "C" },
      { name: "D" },
    ],
    sourcePool: [
      { id: "groove-t11", name: "Pool A" },
      { id: "t11", name: "Pool B" },
      { name: "Pool C" },
    ],
  };
  const first = normalizeStoredDraft(old);
  const second = normalizeStoredDraft(old);
  assert.ok(first && second);
  const ids = [
    ...first.tracks.map((track) => track.id),
    ...(first.sourcePool ?? []).map((track) => track.id),
  ];
  assert.deepEqual(ids, [
    "t11",
    "t11-2",
    "groove-t11",
    "track-4",
    "groove-t11-2",
    "t11-3",
    "pool-3",
  ]);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(second, first);
});

test("a phase purpose line is kept and an empty one is dropped", () => {
  const draft = normalizeStoredDraft({
    title: "Nachtlinie",
    tracks: [],
    phaseNote: { peak: "treibend, 128", open: "  ", nope: "weg", lift: 4 },
  });
  assert.deepEqual(draft?.phaseNote, { peak: "treibend, 128" });
  const round = decodeStoredDraft(encodeStoredDraft(draft!));
  assert.deepEqual(round?.phaseNote, { peak: "treibend, 128" });
});

test("mid pins are kept and opener or closer ids are not stored twice", () => {
  const draft = normalizeStoredDraft({
    title: "Nachtlinie",
    tracks: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ],
    openerId: "a",
    closerId: "  ",
    pinnedIds: ["b", "a", "b", "", 4],
  });
  assert.equal(draft?.openerId, "a");
  assert.equal(draft?.closerId, null);
  assert.deepEqual(draft?.pinnedIds, ["b"]);
  const round = decodeStoredDraft(encodeStoredDraft(draft!));
  assert.deepEqual(round?.pinnedIds, ["b"]);
  assert.equal(JSON.parse(encodeStoredDraft(draft!)).schemaVersion, DRAFT_SCHEMA_VERSION);
});

test("kept ids round-trip and lose a slot that is already pinned or an end", () => {
  const draft = normalizeStoredDraft({
    title: "Nachtlinie",
    tracks: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
      { id: "d", name: "D" },
    ],
    openerId: "a",
    pinnedIds: ["b"],
    keptIds: ["c", "a", "b", "c", "", 4],
    unsortedIds: ["c", "d"],
  });
  assert.deepEqual(draft?.keptIds, ["c"]);
  assert.deepEqual(draft?.unsortedIds, ["d"]);
  const round = decodeStoredDraft(encodeStoredDraft(draft!));
  assert.deepEqual(round?.keptIds, ["c"]);
});

test("excluded ids are kept and collide with pins are dropped", () => {
  const draft = normalizeStoredDraft({
    title: "Nachtlinie",
    tracks: [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
    ],
    openerId: "a",
    pinnedIds: ["b"],
    excludedIds: ["c", "a", "b", "c", "", 9],
  });
  assert.deepEqual(draft?.excludedIds, ["c"]);
  assert.equal(draft?.tracks.find((track) => track.id === "c")?.role, "safety");
  const round = decodeStoredDraft(encodeStoredDraft(draft!));
  assert.deepEqual(round?.excludedIds, ["c"]);
  assert.equal(JSON.parse(encodeStoredDraft(draft!)).schemaVersion, DRAFT_SCHEMA_VERSION);
});

test("slot minutes clamp to 20–480 and dead anchors are dropped", () => {
  const zero = normalizeStoredDraft({
    title: "Zero",
    durationMinutes: 0,
    tracks: [{ id: "t", name: "One" }],
  });
  const huge = normalizeStoredDraft({
    title: "Huge",
    durationMinutes: 999,
    tracks: [{ id: "t", name: "One" }],
  });
  const missing = normalizeStoredDraft({
    title: "Missing",
    durationMinutes: Number.NaN,
    openerId: "gone",
    pinnedIds: ["ghost"],
    excludedIds: ["also-gone"],
    tracks: [{ id: "t", name: "One" }],
  });
  assert.equal(zero?.durationMinutes, 20);
  assert.equal(huge?.durationMinutes, 480);
  assert.equal(missing?.durationMinutes, 60);
  assert.equal(missing?.openerId, null);
  assert.equal(missing?.pinnedIds, undefined);
  assert.equal(missing?.excludedIds, undefined);
  assert.equal(JSON.parse(encodeStoredDraft(zero!)).durationMinutes, 20);
});

test("codec rejects unsafe shapes and versions the same storage payload", () => {
  assert.equal(decodeStoredDraft("{bad"), null);
  assert.equal(normalizeStoredDraft({ title: "x", tracks: "no" }), null);
  assert.equal(normalizeStoredDraft({ title: "x", tracks: [{ id: "x" }] }), null);
  const draft = normalizeStoredDraft({ title: "Old", tracks: [] });
  assert.ok(draft);
  const encoded = encodeStoredDraft(draft);
  assert.equal(JSON.parse(encoded).schemaVersion, DRAFT_SCHEMA_VERSION);
  assert.equal(decodeStoredDraft(encoded)?.title, "Old");
});

test("a draft keeps cue points through a save and reload", () => {
  const draft = normalizeStoredDraft({
    title: "Cues",
    tracks: [
      {
        id: "t1",
        name: "One",
        artists: ["Ada"],
        cues: [
          { slot: 2, timeMs: 125000.4, name: "  Drop  " },
          { slot: 2, timeMs: 10, name: "duplicate" },
          { slot: 9, timeMs: 10, name: "too many" },
          { slot: 0, timeMs: 800, name: "Intro" },
        ],
      },
    ],
  });
  assert.ok(draft);
  assert.deepEqual(draft.tracks[0].cues, [
    { slot: 0, timeMs: 800, name: "Intro" },
    { slot: 2, timeMs: 125000, name: "Drop" },
  ]);
  const round = decodeStoredDraft(encodeStoredDraft(draft));
  assert.deepEqual(round?.tracks[0].cues, draft.tracks[0].cues);
});

test("a draft keeps a loop cue and at most ten memory cues", () => {
  const draft = normalizeStoredDraft({
    title: "Memory",
    tracks: [
      {
        id: "t1",
        name: "One",
        artists: ["Ada"],
        cues: [{ slot: 0, timeMs: 1000, endMs: 3000, name: "A" }],
        memoryCues: [
          { timeMs: 8000, name: "  Out  " },
          ...Array.from({ length: 12 }, (_, index) => ({ timeMs: index * 100, name: "" })),
        ],
      },
    ],
  });
  assert.deepEqual(draft?.tracks[0].cues, [{ slot: 0, timeMs: 1000, name: "A", endMs: 3000 }]);
  assert.equal(draft?.tracks[0].memoryCues?.length, 10);
  assert.equal(draft?.tracks[0].memoryCues?.some((cue) => cue.name === "Out"), true);
  assert.equal(draft?.tracks[0].memoryCues?.[0]?.timeMs, 0);
  const round = decodeStoredDraft(encodeStoredDraft(draft!));
  assert.deepEqual(round?.tracks[0].memoryCues, draft?.tracks[0].memoryCues);
  assert.deepEqual(round?.tracks[0].cues, draft?.tracks[0].cues);
});

test("bulk normalization adds accepted ids to seen while filtering", () => {
  const track = (id: string, name: string) => ({ id, name, artists: [] });
  const fresh = uniqueIncomingDraftTracks(
    ["already"],
    [
      track("already", "Existing"),
      track("t11", "First"),
      track("t11", "Duplicate in batch"),
      track("groove-t11", "Groove"),
      track("groove-t11", "Duplicate groove"),
    ],
  );
  assert.deepEqual(
    fresh.map((item) => [item.id, item.name]),
    [
      ["t11", "First"],
      ["groove-t11", "Groove"],
    ],
  );
});
