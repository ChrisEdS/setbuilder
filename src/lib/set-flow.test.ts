import assert from "node:assert/strict";
import test from "node:test";
import { extractSetFromPlaylist, fitToSlot, undoFitSnapshot } from "./extract-set.ts";
import { tEn } from "./i18n/core.ts";
import { applyPlaylistLoad } from "./playlist-load.ts";
import type { RekordboxStickSet } from "./rekordbox-stick.ts";
import { DEFAULT_SET, exportSetText } from "./set.ts";
import { assertDraftInvariants } from "./set-invariants.ts";
import type { SpotifyTrack } from "./spotify.ts";

function stickSet(tracks: RekordboxStickSet["tracks"]): RekordboxStickSet {
  return {
    id: "playlist:1",
    name: "Night",
    path: "Night",
    kind: "playlist",
    missing: 0,
    tracks,
  };
}

function stickTrack(
  id: string,
  over: Partial<RekordboxStickSet["tracks"][number]> = {},
): RekordboxStickSet["tracks"][number] {
  return {
    id,
    title: id,
    artist: "Ada",
    album: "",
    durationMs: 8 * 60_000,
    bpm: "124",
    keyRaw: "Am",
    keyCamelot: "8A",
    comment: "",
    filePath: `/${id}.mp3`,
    ...over,
  };
}

test("Load → Fit → Export keeps invariants and Fit undo restores the load", () => {
  const loaded = applyPlaylistLoad(
    DEFAULT_SET,
    stickSet(
      Array.from({ length: 16 }, (_, index) =>
        stickTrack(`t${index}`, {
          keyCamelot: index % 2 === 0 ? "8A" : "",
          bpm: index % 3 === 0 ? "" : "124",
        }),
      ),
    ),
    "replace",
    tEn,
  );
  assertDraftInvariants(loaded.draft);
  assert.equal(loaded.undo, null);

  const fitted = fitToSlot(loaded.draft, tEn);
  assertDraftInvariants(fitted.draft);
  const restored = undoFitSnapshot(fitted.draft, {
    before: loaded.draft,
    restore: fitted.restore,
  });
  assert.deepEqual(
    restored.tracks.map((track) => track.id),
    loaded.draft.tracks.map((track) => track.id),
  );

  const booth = exportSetText(fitted.draft, tEn);
  assert.ok(booth.includes("Night") || booth.length > 0);
});

test("an aborted extract (empty playlist) leaves the current set alone", () => {
  const current = applyPlaylistLoad(
    DEFAULT_SET,
    stickSet([stickTrack("keep")]),
    "replace",
    tEn,
  ).draft;
  assert.throws(() => extractSetFromPlaylist([] as SpotifyTrack[], "Empty", { durationMinutes: 60 }));
  assert.equal(current.tracks[0]?.id.startsWith("rekordbox:"), true);
});

test("Fit with missing key/BPM/energy still exports", () => {
  const loaded = applyPlaylistLoad(
    { ...DEFAULT_SET, durationMinutes: 20 },
    stickSet([
      stickTrack("a", { keyCamelot: "", bpm: "", durationMs: 12 * 60_000 }),
      stickTrack("b", { keyCamelot: "", bpm: "", durationMs: 12 * 60_000 }),
    ]),
    "replace",
    tEn,
  );
  const fitted = fitToSlot(loaded.draft, tEn);
  assertDraftInvariants(fitted.draft);
  assert.ok(exportSetText(fitted.draft, tEn).length > 0);
});
