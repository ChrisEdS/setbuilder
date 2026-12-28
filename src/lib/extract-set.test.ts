import assert from "node:assert/strict";
import test from "node:test";
import {
  canFillDraft,
  canReshuffleDraft,
  distributeRoles,
  extractSetFromPlaylist,
  fillWithBestMatches,
  fitToSlot,
  undoFitSnapshot,
  undoTrimToSlot,
  reshuffleDraftFromPool,
} from "./extract-set.ts";
import { tEn } from "./i18n/core.ts";
import { readFileSync } from "node:fs";
import {
  DEFAULT_SET,
  formatDuration,
  overlapPlannedTotalMs,
  overlapTakenMs,
  overlapTotalMs,
  performanceTracks,
  playedDurationMs,
  playedTotalMs,
  playingOverSlot,
  playingUnderSlot,
  slotFreeMs,
  slotTargetMs,
  trackPlayedMs,
} from "./set.ts";
import type { SetTrack, SourcePoolTrack } from "./set.ts";
import type { SpotifyTrack } from "./spotify.ts";

const mk = (i: number, phase: string, energy?: number) => ({
  id: `t${i}`, name: `T${i}`, artists: ["A"], album: "", durationMs: 6 * 60_000, uri: "", externalUrl: "",
  imageUrl: null, phase, role: "groove", transition: "unset", bpm: "124", keyCamelot: "8A",
  note: "", why: "", safetyAlt: "", energyLevel: energy, source: "rekordbox",
});
test("played time keeps two minutes of every track for the blend", () => {
  assert.equal(playedDurationMs(6 * 60_000), 4 * 60_000);
  assert.equal(playedDurationMs(20_000), 20_000);
  assert.equal(playedDurationMs(90_000), 30_000);
});

test("a shorter mix leaves more of the file in the slot", () => {
  assert.equal(playedDurationMs(6 * 60_000, 30_000), 5.5 * 60_000);
  assert.equal(playedDurationMs(6 * 60_000, 99_000), 4 * 60_000);
});

test("an explicit overlap is the length the clock subtracts", () => {
  const file = 6 * 60_000;
  assert.equal(
    trackPlayedMs({ durationMs: file, transition: "unset", overlapMs: 90_000 }, 120_000),
    4.5 * 60_000,
  );
  assert.equal(trackPlayedMs({ durationMs: file, transition: "unset" }, 120_000), 4 * 60_000);
  assert.equal(trackPlayedMs({ durationMs: file, transition: "cut" }, 120_000), file);
});

test("playing time plus the overlap taken off equals the files", () => {
  const file = 6 * 60_000;
  const planned = [
    { durationMs: file, transition: "long-blend" as const },
    { durationMs: file, transition: "echo-out" as const },
    { durationMs: 20_000, transition: "unset" as const, overlapMs: 90_000 },
  ];
  const playing = planned.reduce((sum, track) => sum + trackPlayedMs(track, 120_000), 0);
  const overlap = planned.reduce((sum, track) => sum + overlapTakenMs(track, 120_000), 0);
  const files = planned.reduce((sum, track) => sum + track.durationMs, 0);
  assert.equal(playing + overlap, files);
  assert.equal(overlapTakenMs(planned[0], 120_000), 60_000);
  assert.equal(overlapTakenMs(planned[1], 120_000), 8_000);
  // A 20s file keeps all 20s, so the 1:30 plan does not come off the clock.
  assert.equal(overlapTakenMs(planned[2], 120_000), 0);
  assert.equal(overlapTotalMs(planned, 120_000), 68_000);
});

test("too long compares playing time with the slot, not the overlap", () => {
  const slot = slotTargetMs(60);
  assert.equal(slot, 60 * 60_000);
  const fitting = Array.from({ length: 10 }, () => ({
    durationMs: 8 * 60_000,
    transition: "unset" as const,
    role: "groove" as const,
  }));
  // 2:00 blend off each file: 60:00 playing, 80:00 of audio, 20:00 overlap.
  assert.equal(playedTotalMs(fitting, 120_000), slot);
  assert.equal(overlapTotalMs(fitting, 120_000), 20 * 60_000);
  assert.equal(playingOverSlot(playedTotalMs(fitting, 120_000), slot), false);
  assert.equal(playingOverSlot(80 * 60_000, slot), true);

  const over = Array.from({ length: 10 }, () => ({
    durationMs: 8 * 60_000,
    transition: "long-blend" as const,
    role: "groove" as const,
  }));
  // 1:00 off each file: 70:00 playing, 10:00 overlap. The overlap fits; the playing time does not.
  assert.equal(playedTotalMs(over, 120_000), 70 * 60_000);
  assert.equal(overlapTotalMs(over, 120_000), 10 * 60_000);
  assert.equal(playingOverSlot(playedTotalMs(over, 120_000), slot), true);
  assert.equal(playingOverSlot(overlapTotalMs(over, 120_000), slot), false);
});

test("underfill reports free slot time from playing time", () => {
  const slot = slotTargetMs(60);
  const short = Array.from({ length: 9 }, () => ({
    durationMs: 8 * 60_000,
    transition: "unset" as const,
    role: "groove" as const,
  }));
  // 2:00 blend: 54:00 playing → 6:00 free (same shape as a short setlist status line).
  const playingMs = playedTotalMs(short, 120_000);
  assert.equal(playingMs, 54 * 60_000);
  assert.equal(playingUnderSlot(playingMs, slot), true);
  assert.equal(slotFreeMs(playingMs, slot), 6 * 60_000);
  assert.equal(playingUnderSlot(slot, slot), false);
  assert.equal(slotFreeMs(slot, slot), 0);
  assert.equal(playingUnderSlot(slot + 1, slot), false);
});

test("formatDuration rolls long spans into hours", () => {
  assert.equal(formatDuration(8 * 60_000 + 35_000), "8:35");
  assert.equal(formatDuration(6 * 3_600_000 + 55 * 60_000 + 50_000), "6:55:50");
  assert.equal(formatDuration(slotTargetMs(60)), "1:00:00");
});

test("slotTargetMs clamps out-of-range minutes to 20–480", () => {
  assert.equal(slotTargetMs(0), 20 * 60_000);
  assert.equal(slotTargetMs(-12), 20 * 60_000);
  assert.equal(slotTargetMs(999), 480 * 60_000);
  assert.equal(slotTargetMs(60), 60 * 60_000);
});

test("spielzeit is not the raw file sum when blends are planned", () => {
  const file = 7 * 60_000;
  const tracks = Array.from({ length: 64 }, (_, index) => ({
    ...mk(index, "lift"),
    durationMs: file,
    transition: "long-blend" as const,
  }));
  const rawSum = tracks.reduce((sum, track) => sum + track.durationMs, 0);
  const withBriefOnly = tracks.reduce(
    (sum, track) => sum + playedDurationMs(track.durationMs, 120_000),
    0,
  );
  const planned = playedTotalMs(tracks, 120_000);
  assert.equal(planned, 64 * (file - 60_000));
  assert.notEqual(planned, rawSum);
  assert.notEqual(planned, withBriefOnly);
});

test("row overlap labels sum to the status overlap figure", () => {
  const draft = JSON.parse(
    readFileSync(new URL("../../scripts/makrobe-64-fixture.json", import.meta.url), "utf8"),
  );
  const blend = 120_000;
  const tracks = performanceTracks(draft.tracks);
  const fileMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);
  const played = playedTotalMs(tracks, blend);
  const plannedOverlap = overlapPlannedTotalMs(tracks, blend);
  const takenOverlap = overlapTotalMs(tracks, blend);
  assert.equal(tracks.length, 64);
  assert.equal(fileMs, 27_303_000);
  assert.equal(played, 24_950_000);
  assert.equal(plannedOverlap, takenOverlap);
  assert.equal(played + takenOverlap, fileMs);
  assert.equal(formatDuration(played), "6:55:50");
  assert.equal(formatDuration(plannedOverlap), "39:13");
});

test("a planned transition replaces the average blend on that track", () => {
  const file = 6 * 60_000;
  assert.equal(trackPlayedMs({ durationMs: file, transition: "unset" }, 120_000), 4 * 60_000);
  assert.equal(trackPlayedMs({ durationMs: file, transition: "cut" }, 120_000), file);
  assert.equal(trackPlayedMs({ durationMs: file, transition: "short-blend" }, 120_000), file - 15_000);
  assert.equal(trackPlayedMs({ durationMs: file, transition: "long-blend" }, 120_000), file - 60_000);
  const tracks = [mk(0, "open"), { ...mk(1, "lift"), transition: "cut" as const }];
  assert.equal(playedTotalMs(tracks, 120_000), 10 * 60_000);
});

test("slot fit trims to the brief and prefers tracks in the phase band", () => {
  const energies = [3,5,4, 5,6,5, 6,7,8,6, 7,9,5,9,8,4, 5,4,6];
  const phases = ["open","open","open","lift","lift","lift","rise","rise","rise","rise","peak","peak","peak","peak","peak","peak","release","release","release"];
  const tracks = energies.map((e,i)=>mk(i,phases[i],e));
  const draft: any = { ...DEFAULT_SET, durationMinutes: 60, tracks };
  const r = fitToSlot(draft);
  const kept = r.draft.tracks.filter((t:any)=>t.role!=="safety");
  const fileMs = kept.reduce((sum: number, track: { durationMs: number }) => sum + track.durationMs, 0);
  assert.ok(r.afterMs < r.beforeMs);
  assert.ok(r.afterMs <= 60 * 60_000 * 1.05);
  assert.ok(fileMs > 60 * 60_000, "file length stays above the slot");
  assert.equal(kept[0].id, "t0");
  assert.equal(kept[kept.length-1].id, "t18");
  const peak = kept.filter((t: { phase: string; energyLevel: number }) => t.phase === "peak");
  assert.ok(peak.length >= 3);
  assert.ok(
    peak.filter((t: { energyLevel: number }) => t.energyLevel >= 8).length >=
      peak.filter((t: { energyLevel: number }) => t.energyLevel < 8).length,
    "peak prefers the phase band",
  );
  assert.equal(r.moved, r.draft.tracks.filter((t:any)=>t.role==="safety").length);
});

test("undo trim restores moved tracks and keeps later notes and reorders", () => {
  const energies = [3,5,4, 5,6,5, 6,7,8,6, 7,9,5,9,8,4, 5,4,6];
  const phases = ["open","open","open","lift","lift","lift","rise","rise","rise","rise","peak","peak","peak","peak","peak","peak","release","release","release"];
  const tracks = energies.map((e, i) => mk(i, phases[i], e));
  const draft: any = { ...DEFAULT_SET, durationMinutes: 60, tracks };
  const fitted = fitToSlot(draft);
  assert.ok(fitted.restore.length > 0);
  assert.equal(fitted.restore.length, fitted.moved);
  const movedIds = new Set(fitted.restore.map((move) => move.id));
  for (const move of fitted.restore) {
    const before = tracks.find((track) => track.id === move.id);
    assert.ok(before);
    assert.equal(move.role, before.role);
    assert.equal(move.phase, before.phase);
    assert.equal(move.index, tracks.findIndex((track) => track.id === move.id));
    assert.equal(
      move.place,
      tracks.findIndex((track) => track.id === move.id),
      "place is the performance slot, not an Alternatives index",
    );
    assert.ok((move.place ?? -1) < tracks.length);
    assert.equal(fitted.draft.tracks.find((track) => track.id === move.id)?.role, "safety");
  }

  const kept = fitted.draft.tracks.filter((track) => !movedIds.has(track.id));
  assert.ok(kept.length >= 2);
  const noteId = kept[0].id;
  const swapA = kept[kept.length - 2].id;
  const swapB = kept[kept.length - 1].id;
  const movedNoteId = fitted.restore[0].id;
  const edited = fitted.draft.tracks.map((track) => {
    if (track.id === noteId) return { ...track, note: "floor cue", role: "anchor" as const };
    if (track.id === movedNoteId) return { ...track, note: "booth cue" };
    return track;
  });
  const swapFrom = edited.findIndex((track) => track.id === swapA);
  const swapTo = edited.findIndex((track) => track.id === swapB);
  const swapped = [...edited];
  [swapped[swapFrom], swapped[swapTo]] = [swapped[swapTo], swapped[swapFrom]];

  const undone = undoTrimToSlot({ ...fitted.draft, tracks: swapped }, fitted.restore);
  for (const move of fitted.restore) {
    const track = undone.tracks.find((item) => item.id === move.id);
    assert.ok(track);
    assert.equal(track.role, move.role);
    assert.equal(track.phase, move.phase);
    assert.equal(track.why ?? "", move.why ?? "");
    assert.equal(undone.tracks[move.index]?.id, move.id);
  }
  const noted = undone.tracks.find((track) => track.id === noteId);
  assert.equal(noted?.note, "floor cue");
  assert.equal(noted?.role, "anchor");
  assert.equal(undone.tracks.find((track) => track.id === movedNoteId)?.note, "booth cue");
  const pos = (id: string) => undone.tracks.findIndex((track) => track.id === id);
  assert.ok(pos(swapB) < pos(swapA));
  assert.equal(undoTrimToSlot(fitted.draft, []), fitted.draft);
});

test("bringing one trim row back skips alternatives that are still out", () => {
  // Performance compacted in front, demoted tracks parked at the end.
  // Positions 2, 4 and 8 (indexes 1, 3, 7) are the ones Fit to slot moved.
  const performance = [0, 2, 4, 5, 6].map((i) => mk(i, "lift", 5));
  const alts = [1, 3, 7].map((i) => ({ ...mk(i, "peak", 8), role: "safety" as const }));
  const draft: any = { ...DEFAULT_SET, tracks: [...performance, ...alts] };
  const restore = [
    { id: "t1", role: "groove" as const, phase: "lift" as const, index: 1, place: 1, why: "was 1" },
    { id: "t3", role: "groove" as const, phase: "lift" as const, index: 3, place: 3, why: "was 3" },
    { id: "t7", role: "groove" as const, phase: "release" as const, index: 7, place: 7, why: "was 7" },
  ];
  const perfIds = (set: { tracks: { id: string; role: string }[] }) =>
    set.tracks.filter((track) => track.role !== "safety").map((track) => track.id);

  const highFirst = undoTrimToSlot(draft, [restore[2]], [restore[0], restore[1]]);
  assert.deepEqual(perfIds(highFirst), ["t0", "t2", "t4", "t5", "t6", "t7"]);
  assert.equal(highFirst.tracks.find((track: { id: string }) => track.id === "t7")?.why, "was 7");
  assert.equal(highFirst.tracks.find((track: { id: string }) => track.id === "t1")?.role, "safety");
  assert.equal(highFirst.tracks.find((track: { id: string }) => track.id === "t3")?.role, "safety");

  const midWhileEndsOut = undoTrimToSlot(draft, [restore[1]], [restore[0], restore[2]]);
  assert.deepEqual(perfIds(midWhileEndsOut), ["t0", "t2", "t3", "t4", "t5", "t6"]);

  // Positions 2 and 4 are already back, so position 8 uses its full index.
  const earlyBack = undoTrimToSlot(draft, [restore[0], restore[1]]);
  const highLast = undoTrimToSlot(earlyBack, [restore[2]]);
  assert.deepEqual(
    highLast.tracks.map((track: { id: string }) => track.id),
    ["t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7"],
  );

  let step = draft;
  let pending = [...restore];
  for (const item of [...restore].sort((a, b) => b.index - a.index)) {
    const rest = pending.filter((row) => row.id !== item.id);
    step = undoTrimToSlot(step, [item], rest);
    pending = rest;
  }
  assert.deepEqual(
    step.tracks.map((track: { id: string }) => track.id),
    undoTrimToSlot(draft, restore).tracks.map((track: { id: string }) => track.id),
  );
});

test("bringing one trim row back keeps interleaved alternatives in their holes", () => {
  const tracks = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
    ...mk(i, "lift", 5),
    role: i === 1 || i === 3 || i === 7 ? ("safety" as const) : ("groove" as const),
  }));
  const draft: any = { ...DEFAULT_SET, tracks };
  const restore = [1, 3, 7].map((index) => ({
    id: `t${index}`,
    role: "groove" as const,
    phase: "lift" as const,
    index,
    place: index,
    why: "",
  }));
  const back = undoTrimToSlot(draft, [restore[2]], [restore[0], restore[1]]);
  assert.deepEqual(
    back.tracks.map((track: { id: string }) => track.id),
    ["t0", "t1", "t2", "t3", "t4", "t5", "t6", "t7"],
  );
  assert.equal(back.tracks[7]?.role, "groove");
  assert.equal(back.tracks[1]?.role, "safety");
  assert.equal(back.tracks[3]?.role, "safety");
});

test("single fit restores in reverse order match bringing every track back", () => {
  const energies = [3, 5, 4, 5, 6, 5, 6, 7, 8, 6, 7, 9, 5, 9, 8, 4, 5, 4, 6];
  const phases = [
    "open", "open", "open", "lift", "lift", "lift", "rise", "rise", "rise", "rise",
    "peak", "peak", "peak", "peak", "peak", "peak", "release", "release", "release",
  ];
  const tracks = energies.map((energy, index) => mk(index, phases[index], energy));
  const draft: any = { ...DEFAULT_SET, durationMinutes: 60, tracks };
  const fitted = fitToSlot(draft);
  assert.ok(fitted.restore.length > 1);

  const highest = [...fitted.restore].sort((a, b) => b.index - a.index)[0];
  const others = fitted.restore.filter((row) => row.id !== highest.id);
  const once = undoTrimToSlot(fitted.draft, [highest], others);
  const moved = new Set(fitted.restore.map((row) => row.id));
  const expected = tracks.filter((track, index) => index < highest.index && !moved.has(track.id)).length;
  const perf = once.tracks.filter((track: { role: string }) => track.role !== "safety");
  assert.equal(perf.findIndex((track: { id: string }) => track.id === highest.id), expected);
  for (const other of others) {
    assert.equal(once.tracks.find((track: { id: string }) => track.id === other.id)?.role, "safety");
  }

  let step = fitted.draft;
  let pending = [...fitted.restore];
  for (const item of [...fitted.restore].sort((a, b) => b.index - a.index)) {
    const rest = pending.filter((row) => row.id !== item.id);
    step = undoTrimToSlot(step, [item], rest);
    pending = rest;
  }
  const all = undoTrimToSlot(fitted.draft, fitted.restore);
  assert.deepEqual(
    step.tracks.map((track: { id: string }) => track.id),
    all.tracks.map((track: { id: string }) => track.id),
  );
  for (const move of fitted.restore) {
    assert.equal(step.tracks[move.index]?.id, move.id);
    assert.equal(step.tracks[move.index]?.role, move.role);
  }
});

test("roles name the phase pivot with labels, and drop legacy machine notes", () => {
  const tracks = [mk(0, "open", 4), mk(1, "lift", 5), mk(2, "lift", 5)];
  tracks[2].note = "lift/groove · Übergang: long-blend · Nachbar-Key (±1)";
  tracks[1].note = "Vocal erst ab 1:30";
  const draft: any = { ...DEFAULT_SET, tracks };
  const de = distributeRoles(draft);
  assert.equal(de.tracks[1].role, "bridge");
  assert.equal(de.tracks[1].why, "Phasen-Pivot Open → Lift");
  assert.equal(de.tracks[1].note, "Vocal erst ab 1:30");
  assert.equal(de.tracks[2].note, "");
  const en = distributeRoles(draft, tEn);
  assert.equal(en.tracks[1].why, "Phase pivot Open → Lift");
});

function spotifyTrack(i: number, over: Partial<SpotifyTrack> = {}): SpotifyTrack {
  return {
    id: `sp${i}`,
    name: `Song ${i}`,
    uri: `spotify:track:${i}`,
    durationMs: 5 * 60_000,
    explicit: false,
    artists: ["Artist"],
    album: "Album",
    imageUrl: null,
    externalUrl: `https://open.spotify.com/track/${i}`,
    catalogBpm: String(120 + (i % 8)),
    catalogKey: `${(i % 12) + 1}A`,
    catalogPopularity: 0.3 + (i % 7) * 0.1,
    ...over,
  };
}

test("extract stores the playlist pool for later reshuffle", () => {
  const crate = Array.from({ length: 40 }, (_, i) => spotifyTrack(i));
  const draft = extractSetFromPlaylist(crate, "Big Night", {
    durationMinutes: 60,
    notes: "Doors 22:00 · curfew 04:00",
  });
  assert.ok(draft.sourcePool);
  assert.equal(draft.sourcePool?.length, 40);
  assert.ok(canReshuffleDraft(draft));
  assert.equal(draft.notes, "Doors 22:00 · curfew 04:00");
  const performance = draft.tracks.filter((track) => track.role !== "safety");
  assert.ok(performance.length < 40);
  assert.ok(
    draft.tracks.filter((track) => track.role === "safety").length <= 24,
  );
});

test("reshuffleDraftFromPool keeps the brief and can change the cast", () => {
  const crate = Array.from({ length: 50 }, (_, i) => spotifyTrack(i));
  const draft = extractSetFromPlaylist(crate, "Big Night", {
    durationMinutes: 45,
    title: "Kept Title",
    vibe: "Kept Vibe",
    venue: "Kept Venue",
  });
  const before = draft.tracks
    .filter((track) => track.role !== "safety")
    .map((track) => track.id);

  // A fixed sequence that moves other tracks into the packed prefix.
  // A constant 0 only swaps with the front and can rebuild the same cast.
  let calls = 0;
  const random = () => {
    calls += 1;
    return (calls % 3) / 3;
  };
  const next = reshuffleDraftFromPool(draft, tEn, random);
  assert.ok(calls > 0);
  assert.equal(next.title, "Kept Title");
  assert.equal(next.vibe, "Kept Vibe");
  assert.equal(next.venue, "Kept Venue");
  assert.equal(next.durationMinutes, 45);
  assert.equal(next.sourcePool?.length, draft.sourcePool?.length);
  const after = next.tracks
    .filter((track) => track.role !== "safety")
    .map((track) => track.id);
  assert.notDeepEqual(before, after);
  assert.ok(canReshuffleDraft(next));
});

test("reshuffleDraftFromPool keeps opener and closer pins in the cast", () => {
  const crate = Array.from({ length: 40 }, (_, i) => spotifyTrack(i));
  let draft = extractSetFromPlaylist(crate, "Pinned Night", {
    durationMinutes: 45,
  });
  const performance = draft.tracks.filter((track) => track.role !== "safety");
  // Pin tracks that packTracks would normally drop on a reverse shuffle.
  const openerId = performance[performance.length - 1]?.id ?? performance[0].id;
  const closerId = performance[0]?.id ?? performance[performance.length - 1].id;
  draft = {
    ...draft,
    openerId,
    closerId,
  };
  const next = reshuffleDraftFromPool(draft, tEn, () => 0);
  const nextPerf = next.tracks.filter((track) => track.role !== "safety");
  assert.equal(next.openerId, openerId);
  assert.equal(next.closerId, closerId);
  assert.equal(nextPerf[0]?.id, openerId);
  assert.equal(nextPerf[nextPerf.length - 1]?.id, closerId);
  assert.ok(nextPerf.some((track) => track.id === openerId));
  assert.ok(nextPerf.some((track) => track.id === closerId));
});

test("reshuffleDraftFromPool keeps a mid pin in the performance", () => {
  const crate = Array.from({ length: 40 }, (_, i) => spotifyTrack(i));
  let draft = extractSetFromPlaylist(crate, "Pinned Night", {
    durationMinutes: 45,
  });
  const performance = draft.tracks.filter((track) => track.role !== "safety");
  const mid = performance[Math.floor(performance.length / 2)]?.id;
  assert.ok(mid);
  draft = { ...draft, pinnedIds: [mid] };
  const next = reshuffleDraftFromPool(draft, tEn, () => 0);
  const nextPerf = next.tracks.filter((track) => track.role !== "safety");
  assert.ok(nextPerf.some((track) => track.id === mid));
  assert.ok(next.pinnedIds?.includes(mid));
  assert.equal(next.tracks.find((track) => track.id === mid)?.role === "safety", false);
});

test("reshuffleDraftFromPool keeps a kept track in the performance", () => {
  const crate = Array.from({ length: 40 }, (_, i) => spotifyTrack(i));
  let draft = extractSetFromPlaylist(crate, "Kept Night", {
    durationMinutes: 45,
  });
  const performance = draft.tracks.filter((track) => track.role !== "safety");
  const mid = performance[Math.floor(performance.length / 2)]?.id;
  assert.ok(mid);
  draft = { ...draft, keptIds: [mid] };
  const next = reshuffleDraftFromPool(draft, tEn, () => 0);
  const nextPerf = next.tracks.filter((track) => track.role !== "safety");
  assert.ok(nextPerf.some((track) => track.id === mid));
  assert.ok(next.keptIds?.includes(mid));
  assert.equal(next.tracks.find((track) => track.id === mid)?.role === "safety", false);
});

test("slot fit keeps opener, closer and a mid pin in the performance", () => {
  const energies = [3, 5, 4, 5, 6, 5, 6, 7, 8, 6, 7, 9, 5, 9, 8, 4, 5, 4, 6];
  const phases = ["open", "open", "open", "lift", "lift", "lift", "rise", "rise", "rise", "rise", "peak", "peak", "peak", "peak", "peak", "peak", "release", "release", "release"];
  const tracks = energies.map((energy, index) => mk(index, phases[index], energy));
  const draft: any = {
    ...DEFAULT_SET,
    durationMinutes: 60,
    tracks,
    openerId: "t0",
    closerId: "t18",
    pinnedIds: ["t12"],
  };
  const fitted = fitToSlot(draft);
  const kept = fitted.draft.tracks.filter((track: { role: string }) => track.role !== "safety");
  for (const id of ["t0", "t18", "t12"]) {
    assert.ok(kept.some((track: { id: string }) => track.id === id), id);
  }
});

test("slot fit keeps a kept track that trim would otherwise drop", () => {
  const energies = [3, 5, 4, 5, 6, 5, 6, 7, 8, 6, 7, 9, 5, 9, 8, 4, 5, 4, 6];
  const phases = ["open", "open", "open", "lift", "lift", "lift", "rise", "rise", "rise", "rise", "peak", "peak", "peak", "peak", "peak", "peak", "release", "release", "release"];
  const tracks = energies.map((energy, index) => mk(index, phases[index], energy));
  const draft: any = {
    ...DEFAULT_SET,
    durationMinutes: 60,
    tracks,
    openerId: "t0",
    closerId: "t18",
  };
  const dropped = fitToSlot(draft);
  const gone = dropped.draft.tracks.find(
    (track: { id: string; role: string }) => track.role === "safety",
  );
  assert.ok(gone);
  const held = fitToSlot({ ...draft, keptIds: [gone.id] });
  assert.notEqual(
    held.draft.tracks.find((track: { id: string }) => track.id === gone.id)?.role,
    "safety",
  );
  assert.ok(held.draft.keptIds?.includes(gone.id));
});


test("canReshuffleDraft is false without a usable pool", () => {
  assert.equal(canReshuffleDraft({ ...DEFAULT_SET, tracks: [] }), false);
  const tiny = extractSetFromPlaylist(
    [spotifyTrack(0), spotifyTrack(1)],
    "Tiny",
    { durationMinutes: 60 },
  );
  // Two tracks both fit a 60-min soft pack of at least 8? Actually pack takes
  // both; pool size == performance → cannot reshuffle for a different cast.
  assert.equal(canReshuffleDraft(tiny), false);
});

function poolRow(i: number, over: Partial<SourcePoolTrack> = {}): SourcePoolTrack {
  return {
    id: `pool${i}`,
    name: `Pool ${i}`,
    artists: ["P"],
    album: "",
    durationMs: 5 * 60_000,
    uri: "",
    externalUrl: "",
    imageUrl: null,
    bpm: "124",
    keyCamelot: "8A",
    ...over,
  };
}

test("slot fit fills underflow from Alternatives then the pool", () => {
  const performance = [
    mk(0, "open", 3),
    mk(1, "peak", 8),
    mk(2, "release", 4),
  ];
  const alt = { ...mk(3, "lift", 5), role: "safety" as const, why: "plan b" };
  const draft: any = {
    ...DEFAULT_SET,
    durationMinutes: 60,
    tracks: [...performance, alt],
    sourcePool: [poolRow(10), poolRow(11), poolRow(12), poolRow(13), poolRow(14)],
  };
  assert.ok(canFillDraft(draft));
  const before = playedTotalMs(performance, draft.blendMs);
  assert.ok(before < 60 * 60_000);
  const fitted = fitToSlot(draft);
  assert.ok(fitted.added > 0);
  assert.equal(fitted.moved, 0);
  assert.ok(fitted.afterMs > fitted.beforeMs);
  assert.ok(fitted.afterMs <= 60 * 60_000 * 1.06);
  const perf = fitted.draft.tracks.filter((track: SetTrack) => track.role !== "safety");
  assert.ok(perf.some((track: SetTrack) => track.id === "t3"), "alt promoted");
  assert.ok(
    perf.some((track: SetTrack) => track.id.startsWith("pool")),
    "pool used after alts",
  );
});

test("slot fit still demotes overflow and never casts excluded ids", () => {
  const energies = [3, 5, 4, 5, 6, 5, 6, 7, 8, 6, 7, 9, 5, 9, 8, 4, 5, 4, 6];
  const phases = [
    "open", "open", "open", "lift", "lift", "lift", "rise", "rise", "rise", "rise",
    "peak", "peak", "peak", "peak", "peak", "peak", "release", "release", "release",
  ];
  const tracks = energies.map((energy, index) => mk(index, phases[index], energy));
  const draft: any = {
    ...DEFAULT_SET,
    durationMinutes: 60,
    tracks,
    excludedIds: ["t5", "t12"],
  };
  const fitted = fitToSlot(draft);
  assert.ok(fitted.moved > 0 || fitted.added === 0);
  const perf = fitted.draft.tracks.filter((track: SetTrack) => track.role !== "safety");
  assert.ok(!perf.some((track: SetTrack) => track.id === "t5"));
  assert.ok(!perf.some((track: SetTrack) => track.id === "t12"));
  assert.ok(fitted.afterMs <= 60 * 60_000 * 1.05);
});

test("slot fill skips excluded Alternatives and pool tracks", () => {
  const performance = [mk(0, "open", 3), mk(1, "release", 4)];
  const altOk = { ...mk(2, "lift", 5), role: "safety" as const };
  const altNo = { ...mk(3, "peak", 8), role: "safety" as const };
  const draft: any = {
    ...DEFAULT_SET,
    durationMinutes: 45,
    tracks: [...performance, altOk, altNo],
    excludedIds: ["t3", "pool9"],
    sourcePool: [poolRow(9), poolRow(8), poolRow(7)],
  };
  const fitted = fitToSlot(draft);
  const perf = fitted.draft.tracks.filter((track: SetTrack) => track.role !== "safety");
  assert.ok(perf.some((track: SetTrack) => track.id === "t2"));
  assert.ok(!perf.some((track: SetTrack) => track.id === "t3"));
  assert.ok(!perf.some((track: SetTrack) => track.id === "pool9"));
});

test("reshuffleDraftFromPool never casts excluded ids into the performance", () => {
  const crate = Array.from({ length: 40 }, (_, i) => spotifyTrack(i));
  let draft = extractSetFromPlaylist(crate, "Excluded Night", {
    durationMinutes: 45,
  });
  const performance = draft.tracks.filter((track) => track.role !== "safety");
  const ban = performance[Math.floor(performance.length / 2)]?.id;
  assert.ok(ban);
  draft = { ...draft, excludedIds: [ban] };
  const next = reshuffleDraftFromPool(draft, tEn, () => 0.5);
  const nextPerf = next.tracks.filter((track) => track.role !== "safety");
  assert.ok(!nextPerf.some((track) => track.id === ban));
  assert.deepEqual(next.excludedIds, [ban]);
});

test("fill with best matches prefers a closer key, BPM and energy fit", () => {
  const performance = [
    { ...mk(0, "open", 4), durationMs: 8 * 60_000 },
    { ...mk(1, "lift", 6), durationMs: 8 * 60_000 },
    { ...mk(2, "release", 5), durationMs: 8 * 60_000 },
  ];
  const clashAlt = {
    ...mk(9, "peak", 9),
    role: "safety" as const,
    keyCamelot: "1A",
    bpm: "90",
    why: "plan b",
  };
  const draft: any = {
    ...DEFAULT_SET,
    durationMinutes: 20,
    openerId: "t0",
    closerId: "t2",
    pinnedIds: ["t1"],
    excludedIds: ["poolEx"],
    tracks: [...performance, clashAlt],
    sourcePool: [
      poolRow(0, {
        id: "poolEx",
        name: "Excluded perfect",
        keyCamelot: "8A",
        bpm: "124",
        energyLevel: 6,
      }),
      poolRow(1, {
        id: "poolWorse",
        name: "Worse",
        keyCamelot: "9A",
        bpm: "129",
        energyLevel: 5,
      }),
      poolRow(2, {
        id: "poolBest",
        name: "Best",
        keyCamelot: "8A",
        bpm: "125",
        energyLevel: 6,
      }),
    ],
  };
  const filled = fillWithBestMatches(draft);
  const perf = filled.draft.tracks.filter((track: SetTrack) => track.role !== "safety");
  assert.equal(filled.added, 1);
  assert.equal(filled.moved, 0);
  assert.equal(filled.idle, null);
  assert.ok(perf.some((track: SetTrack) => track.id === "poolBest"));
  assert.ok(!perf.some((track: SetTrack) => track.id === "poolWorse"));
  assert.ok(!perf.some((track: SetTrack) => track.id === "poolEx"));
  assert.equal(perf[0].id, "t0");
  assert.equal(perf[perf.length - 1].id, "t2");
  assert.ok(perf.some((track: SetTrack) => track.id === "t1" && track.role !== "safety"));
  const bestPlace = perf.findIndex((track: SetTrack) => track.id === "poolBest");
  assert.ok(bestPlace >= 0);
  assert.equal(filled.restore.length, 1);
  assert.equal(filled.restore[0]?.id, "poolBest");
  assert.equal(filled.restore[0]?.place, bestPlace);
  assert.equal(
    filled.draft.tracks.find((track: SetTrack) => track.id === "t9")?.role,
    "safety",
  );
  assert.deepEqual(filled.draft.pinnedIds, ["t1"]);
  assert.deepEqual(filled.draft.excludedIds, ["poolEx"]);
  assert.equal(filled.draft.openerId, "t0");
  assert.equal(filled.draft.closerId, "t2");

  const over = fillWithBestMatches({
    ...draft,
    durationMinutes: 20,
    tracks: performance.map((track) => ({ ...track, durationMs: 12 * 60_000 })),
  });
  assert.equal(over.idle, "full");
  assert.equal(over.added, 0);
  assert.equal(over.moved, 0);
  assert.deepEqual(
    over.draft.tracks.filter((track: SetTrack) => track.role !== "safety").map((track: SetTrack) => track.id),
    ["t0", "t1", "t2"],
  );

  const miss = fillWithBestMatches({
    ...draft,
    durationMinutes: 20,
    tracks: performance,
    excludedIds: undefined,
    sourcePool: [
      poolRow(4, {
        id: "poolClash",
        name: "Clash",
        keyCamelot: "1A",
        bpm: "160",
        energyLevel: 10,
      }),
    ],
  });
  assert.equal(miss.added, 0);
  assert.equal(miss.idle, "unfit");
  assert.deepEqual(
    miss.draft.tracks.map((track: SetTrack) => track.id),
    ["t0", "t1", "t2"],
  );
});

test("canFillDraft is false without Alternatives or unused pool", () => {
  assert.equal(canFillDraft({ ...DEFAULT_SET, tracks: [] }), false);
  const onlyPerf = {
    ...DEFAULT_SET,
    tracks: [mk(0, "open"), mk(1, "release")],
    sourcePool: undefined,
  };
  assert.equal(canFillDraft(onlyPerf), false);
});

test("fitToSlot clamps a 0-minute slot and is a no-op on an empty set", () => {
  const empty = fitToSlot({ ...DEFAULT_SET, durationMinutes: 0, tracks: [] });
  assert.equal(empty.draft.durationMinutes, 20);
  assert.equal(empty.moved, 0);
  assert.equal(empty.added, 0);

  const short = fitToSlot({
    ...DEFAULT_SET,
    durationMinutes: 0,
    tracks: [mk(0, "open"), mk(1, "peak"), mk(2, "release")],
  });
  assert.equal(short.draft.durationMinutes, 20);
  assert.deepEqual(
    short.draft.tracks.filter((track) => track.role !== "safety").map((track) => track.id),
    ["t0", "t1", "t2"],
  );
});

test("undoFitSnapshot restores pins, outs and order from before Fit", () => {
  const energies = [3,5,4, 5,6,5, 6,7,8,6, 7,9,5,9,8,4, 5,4,6];
  const phases = ["open","open","open","lift","lift","lift","rise","rise","rise","rise","peak","peak","peak","peak","peak","peak","release","release","release"];
  const tracks = energies.map((e, i) => mk(i, phases[i], e));
  const before = {
    ...DEFAULT_SET,
    durationMinutes: 60,
    openerId: "t0",
    closerId: "t18",
    pinnedIds: ["t10"],
    excludedIds: ["t5"],
    tracks: tracks.map((track) =>
      track.id === "t5" ? { ...track, role: "safety" as const } : track,
    ),
  };
  const fitted = fitToSlot(before);
  assert.ok(fitted.moved + fitted.added > 0);
  const restored = undoFitSnapshot(fitted.draft, {
    before,
    restore: fitted.restore,
  });
  assert.deepEqual(
    restored.tracks.map((track) => track.id),
    before.tracks.map((track) => track.id),
  );
  assert.deepEqual(
    restored.tracks.map((track) => track.role),
    before.tracks.map((track) => track.role),
  );
  assert.deepEqual(restored.pinnedIds, ["t10"]);
  assert.deepEqual(restored.excludedIds, ["t5"]);
  assert.equal(restored.openerId, "t0");
  assert.equal(restored.closerId, "t18");
});
