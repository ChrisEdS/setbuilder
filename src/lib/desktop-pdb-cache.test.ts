import assert from "node:assert/strict";
import test from "node:test";
import {
  desktopPdbCacheKey,
  desktopPdbCacheStats,
  loadCachedPdbLibrary,
  pdbCountsOf,
  peekCachedPdbLibrary,
  resetDesktopPdbCache,
} from "./desktop-pdb-cache.ts";
import { parseRekordboxPdb } from "./rekordbox-pdb.ts";
import { PDB_PARSE_LIMIT } from "./stick-volumes.ts";
import { fixture } from "./testing/pdb-fixture.ts";

test("a matching size and mtime reuses the parse and does not read again", async () => {
  resetDesktopPdbCache();
  const buffer = fixture();
  let reads = 0;
  const read = async () => {
    reads += 1;
    return buffer.slice(0);
  };
  const id = desktopPdbCacheKey("LE_BACKUP", "PIONEER/rekordbox/export.pdb");
  const first = await loadCachedPdbLibrary(id, buffer.byteLength, 315529200000, read);
  const second = await loadCachedPdbLibrary(id, buffer.byteLength, 315529200000, read);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(reads, 1);
  assert.equal(first.library?.tracks.length, parseRekordboxPdb(buffer.slice(0)).tracks.length);
  assert.equal(second.library, first.library);
  assert.deepEqual(pdbCountsOf(first.library), {
    tracks: first.library?.tracks.length ?? 0,
    playlists: first.library?.playlists.filter((item) => item.kind === "playlist").length ?? 0,
  });
  assert.ok(desktopPdbCacheStats().hits >= 1);
  assert.equal(desktopPdbCacheStats().loads, 1);
  assert.equal(peekCachedPdbLibrary(id, buffer.byteLength, 1), undefined);
  assert.equal(first.tooLarge, false);
});

test("an in-flight parse is shared so two callers do not double-read the stick", async () => {
  resetDesktopPdbCache();
  const buffer = fixture();
  let reads = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = async () => {
    reads += 1;
    await gate;
    return buffer.slice(0);
  };
  const id = desktopPdbCacheKey("LE_BACKUP", "PIONEER/rekordbox/export.pdb");
  const first = loadCachedPdbLibrary(id, buffer.byteLength, 5, read);
  const second = loadCachedPdbLibrary(id, buffer.byteLength, 5, read);
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(reads, 1);
  assert.equal(a.library, b.library);
  assert.ok(a.library && a.library.tracks.length >= 1);
});

test("a PDB over 32 MiB is marked too large and is not read", async () => {
  resetDesktopPdbCache();
  let reads = 0;
  const id = desktopPdbCacheKey("BIG", "PIONEER/rekordbox/export.pdb");
  const loaded = await loadCachedPdbLibrary(id, PDB_PARSE_LIMIT + 1, 1, async () => {
    reads += 1;
    return new ArrayBuffer(8);
  });
  assert.equal(reads, 0);
  assert.equal(loaded.library, null);
  assert.equal(loaded.tooLarge, true);
  assert.equal(loaded.cached, false);
});
