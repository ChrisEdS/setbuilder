import assert from "node:assert/strict";
import test from "node:test";
import { parseRekordboxPdb } from "./rekordbox-pdb.ts";
import {
  addPlaylistToPdb,
  addTracksToPdb,
  assertPlaylistIndexes,
  auditPdbPlaylistPages,
  deletePlaylistFromPdb,
  replacePlaylistInPdb,
  verifyPdbDeletion,
  verifyPdbReplacement,
  verifyPdbTrackUpdate,
  verifyPdbUpdate,
  PdbWriteError,
} from "./rekordbox-pdb-write.ts";
import { inspectPlaylistTree } from "./rekordbox-pdb.ts";
import {
  ENTRY_FIRST,
  ENTRY_INDEX,
  ENTRY_LAST,
  ENTRY_RESERVED,
  HISTORY_ENTRY_PAGE,
  HISTORY_PAGE,
  PAGE,
  TRACK_PAGE,
  TOTAL_PAGES,
  TREE_INDEX,
  TREE_PAGE,
  TREE_RESERVED,
  fixture,
} from "./testing/pdb-fixture.ts";
import { emptyPioneerPdb } from "./testing/empty-pioneer.ts";


test("round trip: the new playlist reads back and every other byte stays", () => {
  const source = fixture();
  const trackIds = [7, 8, 7];
  const result = addPlaylistToPdb(source, { name: "SETBUILDER - Friday", trackIds });
  verifyPdbUpdate(source, result.buffer, {
    playlistId: result.playlistId,
    name: result.name,
    trackIds,
    changedPages: result.changedPages,
    allocated: result.allocated,
  });
  auditPdbPlaylistPages(result.buffer, result.changedPages);
  const after = parseRekordboxPdb(result.buffer.slice(0));
  const added = after.playlists.find((playlist) => playlist.id === result.playlistId);
  assert.equal(added?.name, "SETBUILDER - Friday");
  assert.deepEqual(added?.trackIds, trackIds);
  const before = new Uint8Array(source);
  const written = new Uint8Array(result.buffer);
  for (let page = 0; page < before.length / PAGE; page++) {
    if (page !== 0 && result.changedPages.includes(page)) continue;
    if (page === 0) continue;
    assert.deepEqual(
      before.slice(page * PAGE, (page + 1) * PAGE),
      written.slice(page * PAGE, (page + 1) * PAGE),
    );
  }
});

test("adds a track and reuses an existing artist", () => {
  const source = fixture();
  const before = parseRekordboxPdb(source.slice(0));
  const result = addTracksToPdb(source, [
    {
      title: "Late Ride",
      artist: "Ada",
      album: "Floor",
      key: "8A",
      bpm: "126",
      durationMs: 190_000,
      comment: "",
      filePath: "/Contents/Ada/Floor/Late Ride.mp3",
      filename: "Late Ride.mp3",
    },
  ]);
  verifyPdbTrackUpdate(source, result.buffer, {
    tracks: result.tracks,
    changedPages: result.changedPages,
    allocated: result.allocated,
  });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.equal(after.tracks.length, before.tracks.length + 1);
  const added = after.tracks.find((track) => track.id === result.tracks[0]?.id);
  assert.ok(added);
  assert.equal(added.title, "Late Ride");
  assert.equal(added.artist, "Ada");
  assert.equal(added.album, "Floor");
  assert.equal(added.key, "8A");
  assert.equal(added.bpm, "126");
  assert.equal(added.filePath, "/Contents/Ada/Floor/Late Ride.mp3");
  assert.equal(after.playlists.length, before.playlists.length);
});

test("pages that were not touched are identical", () => {
  const source = fixture();
  const result = addPlaylistToPdb(source, { name: "A", trackIds: [7] });
  const a = new Uint8Array(source);
  const b = new Uint8Array(result.buffer);
  for (let page = 1; page < a.length / PAGE; page++) {
    if (result.changedPages.includes(page)) continue;
    assert.deepEqual(a.slice(page * PAGE, (page + 1) * PAGE), b.slice(page * PAGE, (page + 1) * PAGE));
  }
});

test("a name that already exists at the root gets a number", () => {
  const first = addPlaylistToPdb(fixture(), { name: "Set", trackIds: [7] });
  const second = addPlaylistToPdb(first.buffer, { name: "Set", trackIds: [7] });
  assert.equal(second.name, "Set (2)");
  assert.notEqual(second.playlistId, first.playlistId);
  const names = parseRekordboxPdb(second.buffer.slice(0)).playlists.map((item) => item.name);
  assert.ok(names.includes("Set") && names.includes("Set (2)"));
});

test("replaces an existing playlist in place and preserves every unrelated row", () => {
  const source = addPlaylistToPdb(fixture(), {
    name: "Unrelated current change",
    trackIds: [8],
  }).buffer;
  const before = parseRekordboxPdb(source.slice(0));
  const target = before.playlists.find((playlist) => playlist.name === "Freitag");
  assert.ok(target);
  const result = replacePlaylistInPdb(source, { playlistId: target.id, trackIds: [8, 7, 8] });
  verifyPdbReplacement(source, result.buffer, {
    playlistId: target.id,
    name: target.name,
    trackIds: [8, 7, 8],
  });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.playlists.find((item) => item.id === target.id)?.trackIds, [8, 7, 8]);
  assert.equal(after.playlists.filter((item) => item.name === "Freitag").length, 1);
  assert.deepEqual(
    after.playlists.find((item) => item.name === "Unrelated current change"),
    before.playlists.find((item) => item.name === "Unrelated current change"),
  );
  assert.deepEqual(after.tracks, before.tracks);
});

test("writes names with umlauts as UTF-16", () => {
  const result = addPlaylistToPdb(fixture(), { name: "Früh Set", trackIds: [7] });
  const added = parseRekordboxPdb(result.buffer.slice(0)).playlists.find(
    (playlist) => playlist.id === result.playlistId,
  );
  assert.equal(added?.name, "Früh Set");
});

test("more than 16 entries crosses into a second row group", () => {
  const ids = Array.from({ length: 40 }, (_, i) => (i % 2 ? 7 : 8));
  const result = addPlaylistToPdb(fixture(), { name: "Long", trackIds: ids });
  const added = parseRekordboxPdb(result.buffer.slice(0)).playlists.find(
    (playlist) => playlist.id === result.playlistId,
  );
  assert.deepEqual(added?.trackIds, ids);
});

test("spills entries to an earlier page when the last page is nearly full", () => {
  const source = fixture({ fillEntryLastPage: true });
  const ids = Array.from({ length: 12 }, () => 7);
  const result = addPlaylistToPdb(source, { name: "Spill", trackIds: ids });
  const added = parseRekordboxPdb(result.buffer.slice(0)).playlists.find(
    (playlist) => playlist.id === result.playlistId,
  );
  assert.deepEqual(added?.trackIds, ids);
  assert.deepEqual(result.allocated, []);
  assert.equal(result.buffer.byteLength, source.byteLength);
});

test("takes the reserved page when the entries table is full, and the file grows by one page", () => {
  const source = fixture({ fillEntryLastPage: true, fillEntryFirstPage: true });
  const ids = Array.from({ length: 30 }, (_, i) => (i % 2 ? 7 : 8));
  const result = addPlaylistToPdb(source, { name: "Grow", trackIds: ids });
  assert.deepEqual(result.allocated, [{ table: 8, page: ENTRY_RESERVED }]);
  assert.equal(result.buffer.byteLength, source.byteLength + PAGE);
  const view = new DataView(result.buffer);
  assert.equal(view.getUint32(0x0c, true), 13); // next unused page moved on
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.playlists.find((item) => item.id === result.playlistId)?.trackIds, ids);
  // The old last page now points to the new one; the new page ends the chain.
  assert.equal(view.getUint32(ENTRY_LAST * PAGE + 12, true), ENTRY_RESERVED);
  assert.equal(view.getUint32(ENTRY_RESERVED * PAGE + 12, true), 12);
  // And it can be written to again.
  const again = addPlaylistToPdb(result.buffer, { name: "Again", trackIds: [7] });
  assert.ok(parseRekordboxPdb(again.buffer.slice(0)).playlists.some((item) => item.name === "Again"));
});

test("takes the blank reserved page inside the file when the tree table is full", () => {
  const source = fixture({ fillTree: true });
  const result = addPlaylistToPdb(source, { name: "Tree", trackIds: [7] });
  assert.deepEqual(result.allocated, [{ table: 7, page: TREE_RESERVED }]);
  assert.equal(result.buffer.byteLength, source.byteLength);
  const names = parseRekordboxPdb(result.buffer.slice(0)).playlists.map((item) => item.name);
  assert.ok(names.includes("Tree"));
});

test("rewrites a playlist even when an entry page has a stale 0x22 high-water mark", () => {
  // Real SanDisk sticks leave 0x22 as slots-1 after deletions; that used to refuse replace.
  const source = fixture();
  const view = new DataView(source);
  const start = ENTRY_LAST * PAGE;
  const bitfield =
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  const slots = bitfield & 0x1fff;
  const rows = (bitfield >> 13) & 0x7ff;
  view.setUint16(start + 0x22, Math.max(rows, slots > 0 ? slots - 1 : 0), true);
  const result = replacePlaylistInPdb(source, { playlistId: 3, trackIds: [7, 8] });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(
    after.playlists.find((item) => item.id === 3)?.trackIds,
    [7, 8],
  );
});

function pageRows(view: DataView, start: number): number {
  const packed =
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  return (packed >> 13) & 0x7ff;
}

test("a page with leftover 0x1fff writes rows the player can see", () => {
  const source = fixture();
  const treeStart = TREE_PAGE * PAGE;
  new DataView(source).setUint16(treeStart + 0x22, 0x1fff, true);
  const result = addPlaylistToPdb(source, { name: "Visible", trackIds: [7, 8] });
  const afterView = new DataView(result.buffer);
  const rows = pageRows(afterView, treeStart);
  assert.ok(rows > 0);
  assert.equal(afterView.getUint16(treeStart + 0x20, true), rows);
  assert.equal(afterView.getUint16(treeStart + 0x22, true), 0);
  const added = parseRekordboxPdb(result.buffer.slice(0)).playlists.find(
    (playlist) => playlist.id === result.playlistId,
  );
  assert.deepEqual(added?.trackIds, [7, 8]);
});

test("a playlist table chain that points at itself is refused and the source stays", () => {
  const source = fixture();
  new DataView(source).setUint32(TREE_PAGE * PAGE + 12, TREE_PAGE, true);
  const copy = new Uint8Array(source).slice();
  assert.throws(
    () => addPlaylistToPdb(source, { name: "X", trackIds: [7] }),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.pdbWrite.unsupported",
  );
  assert.deepEqual(new Uint8Array(source), copy);
});

test("Pioneer last.next = 0 with empty_candidate set still rewrites a playlist", () => {
  const source = fixture();
  const view = new DataView(source);
  // Track table: Pioneer sets empty_candidate even when last.next is 0.
  const trackTableAt = 28 + 3 * 16;
  view.setUint32(trackTableAt + 4, 99, true);
  // Playlist tree: some exports end the chain with 0 instead of the empty page.
  view.setUint32(TREE_PAGE * PAGE + 12, 0, true);
  const result = replacePlaylistInPdb(source, { playlistId: 3, trackIds: [8, 7] });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.playlists.find((item) => item.id === 3)?.trackIds, [8, 7]);
});

test("a history table cycle does not block adding a playlist", () => {
  const source = fixture();
  new DataView(source).setUint32(HISTORY_PAGE * PAGE + 12, HISTORY_PAGE, true);
  const result = addPlaylistToPdb(source, { name: "X", trackIds: [7] });
  const added = parseRekordboxPdb(result.buffer.slice(0)).playlists.find(
    (playlist) => playlist.id === result.playlistId,
  );
  assert.deepEqual(added?.trackIds, [7]);
});

test("a full tree whose last.next is 0 still grows onto the reserved page", () => {
  const source = fixture({ fillTree: true });
  new DataView(source).setUint32(TREE_PAGE * PAGE + 12, 0, true);
  const result = addPlaylistToPdb(source, { name: "Grown", trackIds: [7] });
  assert.deepEqual(result.allocated, [{ table: 7, page: TREE_RESERVED }]);
  const added = parseRekordboxPdb(result.buffer.slice(0)).playlists.find(
    (playlist) => playlist.name === "Grown",
  );
  assert.deepEqual(added?.trackIds, [7]);
});

test("a name that runs into the next row does not block rewriting a playlist", () => {
  const source = fixture();
  // Claim a 20-byte DeviceSQL string on the first tree row so it overlaps the next row.
  new Uint8Array(source)[TREE_PAGE * PAGE + 0x28 + 20] = (20 << 1) | 1;
  const copy = new Uint8Array(source).slice();
  const result = replacePlaylistInPdb(source, { playlistId: 3, trackIds: [8, 7] });
  assert.deepEqual(new Uint8Array(source), copy);
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.playlists.find((item) => item.id === 3)?.trackIds, [8, 7]);
});

test("an entry page with drifted free_size still rewrites", () => {
  const source = fixture();
  const view = new DataView(source);
  view.setUint16(ENTRY_LAST * PAGE + 0x1c, 12, true);
  const result = replacePlaylistInPdb(source, { playlistId: 3, trackIds: [7, 8] });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.playlists.find((item) => item.id === 3)?.trackIds, [7, 8]);
});

test("grows past a dirty reserved page and leaves it untouched", () => {
  const source = fixture({ fillTree: true });
  new Uint8Array(source)[TREE_RESERVED * PAGE + 100] = 1;
  const copy = new Uint8Array(source).slice();
  const result = addPlaylistToPdb(source, { name: "X", trackIds: [7] });
  assert.deepEqual(new Uint8Array(source), copy);
  assert.ok(result.buffer.byteLength > source.byteLength);
  assert.equal(result.allocated.length, 1);
  assert.equal(result.allocated[0]?.table, 7);
  assert.ok((result.allocated[0]?.page ?? 0) >= TOTAL_PAGES);
  const after = new Uint8Array(result.buffer);
  assert.deepEqual(
    after.slice(TREE_RESERVED * PAGE, (TREE_RESERVED + 1) * PAGE),
    copy.slice(TREE_RESERVED * PAGE, (TREE_RESERVED + 1) * PAGE),
  );
  verifyPdbUpdate(source, result.buffer, {
    playlistId: result.playlistId,
    name: result.name,
    trackIds: [7],
    changedPages: result.changedPages,
    allocated: result.allocated,
  });
  assert.deepEqual(
    parseRekordboxPdb(result.buffer.slice(0)).playlists.find((item) => item.name === "X")?.trackIds,
    [7],
  );
});

test("Pioneer last.next = 0 still grows when the reserved page is dirty", () => {
  const source = fixture({ fillTree: true });
  const view = new DataView(source);
  view.setUint32(TREE_PAGE * PAGE + 12, 0, true);
  new Uint8Array(source)[TREE_RESERVED * PAGE + 80] = 9;
  const result = addPlaylistToPdb(source, { name: "Grown", trackIds: [7] });
  assert.equal(result.allocated[0]?.table, 7);
  assert.ok((result.allocated[0]?.page ?? 0) >= TOTAL_PAGES);
  assert.equal(new Uint8Array(result.buffer)[TREE_RESERVED * PAGE + 80], 9);
  assert.equal(
    new DataView(result.buffer).getUint32(TREE_PAGE * PAGE + 12, true),
    result.allocated[0]?.page,
  );
});

test("retargets last.next away from a dirty empty candidate", () => {
  const source = fixture({ fillTree: true });
  new Uint8Array(source)[TREE_RESERVED * PAGE + 40] = 3;
  const result = addPlaylistToPdb(source, { name: "Retarget", trackIds: [8] });
  const next = new DataView(result.buffer).getUint32(TREE_PAGE * PAGE + 12, true);
  assert.equal(next, result.allocated[0]?.page);
  assert.notEqual(next, TREE_RESERVED);
  assert.equal(new Uint8Array(result.buffer)[TREE_RESERVED * PAGE + 40], 3);
});

test("never writes into a page whose header does not match its content", () => {
  const source = fixture();
  // used_size = 0 although the page holds rows
  new DataView(source).setUint16(TREE_PAGE * PAGE + 0x1e, 0, true);
  const damaged = new Uint8Array(source).slice();
  const result = addPlaylistToPdb(source, { name: "X", trackIds: [7] });
  assert.ok(!result.changedPages.includes(TREE_PAGE));
  assert.deepEqual(result.allocated, [{ table: 7, page: TREE_RESERVED }]);
  const after = new Uint8Array(result.buffer);
  assert.deepEqual(after.slice(TREE_PAGE * PAGE, (TREE_PAGE + 1) * PAGE), damaged.slice(TREE_PAGE * PAGE, (TREE_PAGE + 1) * PAGE));

  // Dirty reserved + unreadable last page: still grows. The damaged page is not
  // rewritten — only last.next moves onto the new page.
  new Uint8Array(source)[TREE_RESERVED * PAGE + 100] = 1;
  const grown = addPlaylistToPdb(source, { name: "X", trackIds: [7] });
  assert.equal(grown.allocated[0]?.table, 7);
  assert.ok((grown.allocated[0]?.page ?? 0) >= TOTAL_PAGES);
  assert.equal(new Uint8Array(grown.buffer)[TREE_RESERVED * PAGE + 100], 1);
  const beforeTree = damaged.slice(TREE_PAGE * PAGE, (TREE_PAGE + 1) * PAGE);
  const afterTree = new Uint8Array(grown.buffer).slice(TREE_PAGE * PAGE, (TREE_PAGE + 1) * PAGE);
  assert.deepEqual(afterTree.subarray(0, 12), beforeTree.subarray(0, 12));
  assert.equal(new DataView(afterTree.buffer, afterTree.byteOffset, afterTree.byteLength).getUint32(12, true), grown.allocated[0]?.page);
  assert.deepEqual(afterTree.subarray(16), beforeTree.subarray(16));
});

test("refuses tracks the database does not know", () => {
  assert.throws(
    () => addPlaylistToPdb(fixture(), { name: "X", trackIds: [7, 999] }),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.pdbWrite.unknownTracks",
  );
});

test("deletes one playlist and leaves tracks, history and other rows", () => {
  const source = fixture();
  const untouched = new Uint8Array(source).slice();
  const before = parseRekordboxPdb(source.slice(0));
  const result = deletePlaylistFromPdb(source, { playlistId: 3, kind: "playlist" });
  verifyPdbDeletion(source, result.buffer, {
    playlistId: 3,
    kind: "playlist",
    name: "Freitag",
    changedPages: result.changedPages,
  });
  assert.deepEqual(new Uint8Array(source), untouched);
  assert.equal(result.buffer.byteLength, source.byteLength);
  assert.deepEqual(result.changedPages, [TREE_PAGE, ENTRY_FIRST, ENTRY_LAST]);
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.tracks, before.tracks);
  assert.ok(!after.playlists.some((item) => item.kind === "playlist"));
  assert.deepEqual(
    after.playlists.find((item) => item.kind === "history"),
    before.playlists.find((item) => item.kind === "history"),
  );
  const written = new Uint8Array(result.buffer);
  assert.deepEqual(
    written.slice(TRACK_PAGE * PAGE, (TRACK_PAGE + 1) * PAGE),
    untouched.slice(TRACK_PAGE * PAGE, (TRACK_PAGE + 1) * PAGE),
  );
  assert.deepEqual(
    written.slice(HISTORY_PAGE * PAGE, (HISTORY_PAGE + 1) * PAGE),
    untouched.slice(HISTORY_PAGE * PAGE, (HISTORY_PAGE + 1) * PAGE),
  );
});

test("delete compacts neighbouring SETBUILDER names so a later write cannot garble them", () => {
  let buffer = fixture();
  const names = [
    "Chris le Beat - Vino",
    "SETBUILDER - Chris le Beat - Stellwerk - Jules Birthday Alternatives",
    "SETBUILDER - Chris le Beat - Wohnzimmer Session (test) Alternativen",
  ];
  for (const name of names) {
    buffer = addPlaylistToPdb(buffer, { name, trackIds: [7, 8] }).buffer;
  }
  const before = parseRekordboxPdb(buffer.slice(0));
  const middle = before.playlists.find((item) => item.name.includes("Birthday"));
  assert.ok(middle);

  const deleted = deletePlaylistFromPdb(buffer, { playlistId: middle.id, kind: "playlist" });
  const afterDelete = parseRekordboxPdb(deleted.buffer.slice(0));
  assert.equal(
    afterDelete.playlists.find((item) => item.name === "Chris le Beat - Vino")?.name,
    "Chris le Beat - Vino",
  );
  assert.equal(
    afterDelete.playlists.find((item) => item.name.includes("Wohnzimmer"))?.name,
    "SETBUILDER - Chris le Beat - Wohnzimmer Session (test) Alternativen",
  );
  assert.ok(!afterDelete.playlists.some((item) => /SETyhris|1is le Beat|^BUI$|^Playlist$/.test(item.name)));

  const again = addPlaylistToPdb(deleted.buffer, {
    name: "SETBUILDER - Chris le Beat - Stellwerk - Jules Birthday Alternatives",
    trackIds: [8],
  });
  const afterAdd = parseRekordboxPdb(again.buffer.slice(0));
  const surviving = afterAdd.playlists.map((item) => item.name);
  assert.ok(surviving.includes("Chris le Beat - Vino"));
  assert.ok(
    surviving.includes("SETBUILDER - Chris le Beat - Wohnzimmer Session (test) Alternativen"),
  );
  assert.ok(
    surviving.includes("SETBUILDER - Chris le Beat - Stellwerk - Jules Birthday Alternatives"),
  );
  assert.ok(!surviving.some((name) => /SETyhris|1is le Beat|^BUI$/.test(name)));
  assert.equal(surviving.filter((name) => name === "Playlist").length, 0);

  // Compacted tree page: every slot is present (no dead name fragments left in the heap).
  const view = new DataView(deleted.buffer);
  const start = TREE_PAGE * PAGE;
  const packed =
    view.getUint8(start + 24) | (view.getUint8(start + 25) << 8) | (view.getUint8(start + 26) << 16);
  const slots = packed & 0x1fff;
  const rows = (packed >> 13) & 0x7ff;
  assert.equal(slots, rows);
});

test("deletes a history list without removing playlists", () => {
  const source = fixture();
  const before = parseRekordboxPdb(source.slice(0));
  const result = deletePlaylistFromPdb(source, { playlistId: 9, kind: "history" });
  assert.deepEqual(result.changedPages, [HISTORY_PAGE, HISTORY_ENTRY_PAGE]);
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(after.tracks, before.tracks);
  assert.deepEqual(
    after.playlists.filter((item) => item.kind === "playlist"),
    before.playlists.filter((item) => item.kind === "playlist"),
  );
  assert.ok(!after.playlists.some((item) => item.kind === "history"));
});

test("hides every duplicate tree row and keeps the folder of a sibling", () => {
  const source = fixture({ duplicateTree: true });
  const before = parseRekordboxPdb(source.slice(0));
  assert.equal(before.playlists.find((item) => item.name === "Joyride")?.path, "Sets / Joyride");
  const emptied = deletePlaylistFromPdb(source, { playlistId: 10, kind: "playlist" });
  const afterEmpty = parseRekordboxPdb(emptied.buffer.slice(0));
  assert.deepEqual(emptied.changedPages, [TREE_PAGE]);
  assert.equal(afterEmpty.playlists.find((item) => item.name === "Joyride")?.path, "Sets / Joyride");
  assert.ok(!afterEmpty.playlists.some((item) => item.name === "Empty"));
  assert.deepEqual(
    afterEmpty.playlists.find((item) => item.name === "Once")?.trackIds,
    before.playlists.find((item) => item.name === "Once")?.trackIds,
  );

  const result = deletePlaylistFromPdb(source, { playlistId: 5, kind: "playlist" });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.ok(!after.playlists.some((item) => item.id === 5));
  assert.deepEqual(after.playlists.find((item) => item.name === "Once")?.trackIds, [8]);
  assert.ok(after.playlists.some((item) => item.name === "Empty" && item.trackIds.length === 0));
  assert.deepEqual(
    after.playlists.find((item) => item.kind === "history"),
    before.playlists.find((item) => item.kind === "history"),
  );
  assert.ok(!result.changedPages.includes(ENTRY_LAST));
});

test("keeps a playlist that was added beside the one being deleted", () => {
  const source = addPlaylistToPdb(fixture(), { name: "Keep", trackIds: [8, 7] }).buffer;
  const before = parseRekordboxPdb(source.slice(0));
  const result = deletePlaylistFromPdb(source, { playlistId: 3, kind: "playlist" });
  const after = parseRekordboxPdb(result.buffer.slice(0));
  assert.deepEqual(
    after.playlists.find((item) => item.name === "Keep"),
    before.playlists.find((item) => item.name === "Keep"),
  );
  assert.ok(!after.playlists.some((item) => item.name === "Freitag"));
  assert.deepEqual(after.tracks, before.tracks);
});

test("refuses a missing playlist and a playlist page that is not consistent", () => {
  assert.throws(
    () => deletePlaylistFromPdb(fixture(), { playlistId: 99, kind: "playlist" }),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.stickWrite.playlistMissing",
  );
  assert.throws(
    () => deletePlaylistFromPdb(fixture(), { playlistId: 9, kind: "playlist" }),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.stickWrite.playlistMissing",
  );
  const source = fixture();
  new DataView(source).setUint16(TREE_PAGE * PAGE + 0x1e, 0, true);
  const damaged = new Uint8Array(source).slice();
  assert.throws(
    () => deletePlaylistFromPdb(source, { playlistId: 3, kind: "playlist" }),
    (error: unknown) => error instanceof PdbWriteError && error.key === "exports.pdbWrite.unsupported",
  );
  assert.deepEqual(new Uint8Array(source), damaged);
});

test("verification catches any other change", () => {
  const source = fixture();
  const result = addPlaylistToPdb(source, { name: "A", trackIds: [7] });
  const expected = {
    playlistId: result.playlistId,
    name: result.name,
    trackIds: [7],
    changedPages: result.changedPages,
    allocated: result.allocated,
  };
  verifyPdbUpdate(source, result.buffer, expected);

  const tampered = result.buffer.slice(0);
  new Uint8Array(tampered)[TRACK_PAGE * PAGE + 0x30] ^= 0xff; // inside the track page
  assert.throws(() => verifyPdbUpdate(source, tampered, expected), PdbWriteError);

  const wrongName = { ...expected, name: "B" };
  assert.throws(() => verifyPdbUpdate(source, result.buffer, wrongName), PdbWriteError);

  const shorter = result.buffer.slice(0, result.buffer.byteLength - PAGE);
  assert.throws(() => verifyPdbUpdate(source, shorter, expected), PdbWriteError);
});

function indexListed(buffer: ArrayBuffer, pageIndex: number): number[] {
  const view = new DataView(buffer);
  const count = view.getUint16(pageIndex * PAGE + 0x38, true);
  const listed: number[] = [];
  for (let i = 0; i < count; i++) {
    const raw = view.getUint32(pageIndex * PAGE + 0x3c + i * 4, true);
    if (raw !== 0x1ffffff8) listed.push(raw >>> 3);
  }
  return listed;
}

function rekordboxCanMoveLists(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  assert.equal(view.getUint8(TREE_INDEX * PAGE + 27), 0x64);
  assert.equal(view.getUint8(ENTRY_INDEX * PAGE + 27), 0x64);
  assert.equal(view.getUint16(TREE_INDEX * PAGE + 0x24, true), 0x03ec);
  assert.equal(inspectPlaylistTree(buffer).ok, true);
  assertPlaylistIndexes(view);
}

test("add/replace/delete keep DeviceSQL playlist indexes aligned", () => {
  const source = fixture({ playlistIndex: true });
  rekordboxCanMoveLists(source);

  const added = addPlaylistToPdb(source, { name: "SETBUILDER - Friday", trackIds: [7, 8] });
  rekordboxCanMoveLists(added.buffer);
  assert.equal(parseRekordboxPdb(added.buffer.slice(0)).playlists.find((item) => item.id === added.playlistId)?.name, "SETBUILDER - Friday");

  const replaced = replacePlaylistInPdb(added.buffer, { playlistId: added.playlistId, trackIds: [8] });
  rekordboxCanMoveLists(replaced.buffer);
  assert.deepEqual(
    parseRekordboxPdb(replaced.buffer.slice(0)).playlists.find((item) => item.id === added.playlistId)?.trackIds,
    [8],
  );

  const deleted = deletePlaylistFromPdb(replaced.buffer, { playlistId: added.playlistId, kind: "playlist" });
  rekordboxCanMoveLists(deleted.buffer);
  assert.equal(
    parseRekordboxPdb(deleted.buffer.slice(0)).playlists.some((item) => item.id === added.playlistId),
    false,
  );
});

test("a playlist write does not leave garbled SETBUILDER names on an indexed Pioneer file", () => {
  let buffer = fixture({ playlistIndex: true });
  for (const name of [
    "Chris le Beat - Vino",
    "SETBUILDER - Chris le Beat - Stellwerk - Jules Birthday Alternatives",
    "SETBUILDER - Chris le Beat - Wohnzimmer Session (test) Alternativen",
  ]) {
    buffer = addPlaylistToPdb(buffer, { name, trackIds: [7, 8] }).buffer;
  }
  const middle = parseRekordboxPdb(buffer.slice(0)).playlists.find((item) => item.name.includes("Birthday"));
  assert.ok(middle);
  const deleted = deletePlaylistFromPdb(buffer, { playlistId: middle.id, kind: "playlist" });
  const names = parseRekordboxPdb(deleted.buffer.slice(0)).playlists.map((item) => item.name);
  assert.ok(!names.some((name) => /SETyhris|1is le Beat|^BUI$|^Playlist$/.test(name)));
  rekordboxCanMoveLists(deleted.buffer);
  assert.ok(indexListed(deleted.buffer, TREE_INDEX).every((page) => page > 0));
});

test("a Pioneer skeleton can take a first track and playlist", () => {
  const source = emptyPioneerPdb();
  const added = addTracksToPdb(source, [
    {
      title: "Late Ride",
      artist: "Ada",
      album: "Floor",
      key: "8A",
      bpm: "126",
      durationMs: 190_000,
      comment: "",
      filePath: "/Contents/Ada/Floor/Late Ride.mp3",
      filename: "Late Ride.mp3",
    },
  ]);
  const afterTracks = parseRekordboxPdb(added.buffer.slice(0));
  assert.equal(afterTracks.tracks.length, 1);
  assert.equal(afterTracks.tracks[0]?.title, "Late Ride");
  const trackId = added.tracks[0]?.id;
  assert.ok(trackId);
  const playlist = addPlaylistToPdb(added.buffer, { name: "SETBUILDER - Empty stick", trackIds: [trackId] });
  const after = parseRekordboxPdb(playlist.buffer.slice(0));
  assert.equal(after.playlists.length, 1);
  assert.equal(after.playlists[0]?.name, "SETBUILDER - Empty stick");
  assert.deepEqual(after.playlists[0]?.trackIds, [trackId]);
});

