import assert from "node:assert/strict";
import test from "node:test";
import type { StickSnapshotInfo } from "./stick-snapshot.ts";
import {
  snapshotAge,
  snapshotKindKey,
  snapshotLibraryKey,
  snapshotRowRole,
} from "./stick-snapshot-view.ts";

function info(partial: Partial<StickSnapshotInfo> & Pick<StickSnapshotInfo, "id">): StickSnapshotInfo {
  return {
    kind: "before-write",
    playerReady: false,
    createdAt: "2026-12-24T00:21:12.000Z",
    tracks: 840,
    playlists: 12,
    hasLibrary: true,
    complete: true,
    ...partial,
  };
}

test("kind keys name player-ready, before-write, and after-write", () => {
  assert.equal(
    snapshotKindKey(info({ id: "ready", kind: "player-ready", playerReady: true })),
    "library.stickSnapshot.kind.playerReady",
  );
  assert.equal(
    snapshotKindKey(info({ id: "before", kind: "before-write" })),
    "library.stickSnapshot.kind.beforeWrite",
  );
  assert.equal(
    snapshotKindKey(info({ id: "after", kind: "after-write" })),
    "library.stickSnapshot.kind.afterWrite",
  );
  assert.equal(
    snapshotKindKey(info({ id: "promoted", kind: "after-write", playerReady: true })),
    "library.stickSnapshot.kind.playerReady",
  );
});

test("library keys follow hasLibrary", () => {
  assert.equal(snapshotLibraryKey(info({ id: "pair", hasLibrary: true })), "library.stickSnapshot.library.yes");
  assert.equal(snapshotLibraryKey(info({ id: "pdb", hasLibrary: false })), "library.stickSnapshot.library.no");
});

test("relative age uses minutes, hours, and days", () => {
  const now = Date.parse("2026-12-28T01:21:00.000Z");
  assert.deepEqual(snapshotAge("2026-12-28T01:21:00.000Z", now), { value: 0, unit: "second" });
  assert.deepEqual(snapshotAge("2026-12-28T01:10:00.000Z", now), { value: -11, unit: "minute" });
  assert.deepEqual(snapshotAge("2026-12-27T22:21:00.000Z", now), { value: -3, unit: "hour" });
  assert.deepEqual(snapshotAge("2026-12-24T00:21:12.000Z", now), { value: -4, unit: "day" });
  assert.equal(snapshotAge("not-a-date", now), null);
});

test("the chosen snapshot is the recommended row", () => {
  const ready = info({ id: "ready", playerReady: true });
  const older = info({ id: "older" });
  assert.equal(snapshotRowRole(ready, "ready"), "recommended");
  assert.equal(snapshotRowRole(older, "ready"), "older");
  assert.equal(snapshotRowRole(older, null), "older");
});
