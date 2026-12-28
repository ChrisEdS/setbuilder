/**
 * One in-process parse of export.pdb, keyed by volume path + size + mtime.
 * The volumes list and the library load share this so a live stick is not
 * read twice when the file has not changed.
 */

import { parseRekordboxPdb, type PdbLibrary } from "@/lib/rekordbox-pdb";
import { PDB_PARSE_LIMIT, pdbTooLargeToParse, type PdbCounts } from "@/lib/stick-volumes";

export { PDB_PARSE_LIMIT };

type Entry = {
  size: number;
  mtimeMs: number;
  library: PdbLibrary | null;
};

const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<PdbLibrary | null>>();

let loads = 0;
let hits = 0;

export function desktopPdbCacheKey(name: string, relative: string): string {
  return `${name}/${relative}`;
}

export function pdbCountsOf(library: PdbLibrary | null): PdbCounts | null {
  if (!library) return null;
  return {
    tracks: library.tracks.length,
    playlists: library.playlists.filter((item) => item.kind === "playlist").length,
  };
}

export function desktopPdbCacheStats(): { loads: number; hits: number; size: number } {
  return { loads, hits, size: cache.size };
}

export function resetDesktopPdbCache(): void {
  cache.clear();
  inflight.clear();
  loads = 0;
  hits = 0;
}

/** Cached library when size and mtime match. `undefined` is a miss. */
export function peekCachedPdbLibrary(
  id: string,
  size: number,
  mtimeMs: number,
): PdbLibrary | null | undefined {
  const hit = cache.get(id);
  if (hit && hit.size === size && hit.mtimeMs === mtimeMs) {
    hits += 1;
    return hit.library;
  }
  return undefined;
}

/**
 * Parse `read()` only on a miss. A second caller for the same id waits on the
 * in-flight parse instead of reading the stick again.
 */
export async function loadCachedPdbLibrary(
  id: string,
  size: number,
  mtimeMs: number,
  read: () => Promise<ArrayBuffer>,
): Promise<{ library: PdbLibrary | null; cached: boolean; tooLarge: boolean }> {
  const tooLarge = pdbTooLargeToParse(size);
  const existing = peekCachedPdbLibrary(id, size, mtimeMs);
  if (existing !== undefined) return { library: existing, cached: true, tooLarge };

  const pending = inflight.get(id);
  if (pending) {
    const library = await pending;
    const hit = cache.get(id);
    if (hit && hit.size === size && hit.mtimeMs === mtimeMs) {
      hits += 1;
      return { library, cached: true, tooLarge };
    }
  }

  if (tooLarge) {
    cache.set(id, { size, mtimeMs, library: null });
    return { library: null, cached: false, tooLarge: true };
  }

  const job = (async () => {
    loads += 1;
    try {
      const library = parseRekordboxPdb(await read());
      cache.set(id, { size, mtimeMs, library });
      return library;
    } catch {
      cache.set(id, { size, mtimeMs, library: null });
      return null;
    } finally {
      inflight.delete(id);
    }
  })();
  inflight.set(id, job);
  return { library: await job, cached: false, tooLarge: false };
}
