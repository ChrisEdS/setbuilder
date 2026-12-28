/**
 * Copy local rekordbox XML tracks onto a Pioneer stick, then write the set
 * playlist. Audio first, then export.pdb, then the player library.
 */

import { rewriteAnlzContentPath } from "@/lib/anlz-cues";
import { LocalizedError } from "@/lib/i18n/error";
import {
  fileNameOf,
  isLocalMusicPath,
  stickContentsPath,
  type LocalLibrarySource,
} from "@/lib/local-library";
import { artworkFromId3 } from "@/lib/openkey/writeEnergy";
import { parseRekordboxPdb, type PdbLibrary } from "@/lib/rekordbox-pdb";
import type { PdbTrackInput } from "@/lib/rekordbox-pdb-write";
import {
  assertLibrariesQuiet,
  findStickDatabase,
  matchSetToStick,
  restoreBackup,
  writeSetToStick,
  type DirLike,
  type FileLike,
  type StickWriteDone,
} from "@/lib/rekordbox-stick-write";
import { withStickMutation } from "@/lib/stick-write-guard";
import type { SetTrack, TrackRole } from "@/lib/set";

export type SyncWanted = Pick<SetTrack, "name" | "artists" | "filePath" | "album" | "durationMs" | "bpm" | "keyCamelot" | "note"> & {
  role?: TrackRole;
  stickId?: number;
  comment?: string;
  genre?: string;
  color?: number;
  rating?: number;
  title?: string;
};

export type StickSyncCopy = {
  track: SyncWanted;
  localPath: string;
  stickPath: string;
  fileName: string;
  artworkPath?: string;
};

export type StickSyncPlan = {
  already: SyncWanted[];
  toCopy: StickSyncCopy[];
  missingLocal: SyncWanted[];
};

export function planStickSync(tracks: readonly SyncWanted[], library: PdbLibrary): StickSyncPlan {
  const already: SyncWanted[] = [];
  const toCopy: StickSyncCopy[] = [];
  const missingLocal: SyncWanted[] = [];
  const usedNames = new Set(library.tracks.map((track) => fileNameOf(track.filePath).toLowerCase()));
  for (const track of tracks) {
    const match = matchSetToStick([track], library);
    if (match.trackIds.length) {
      already.push(track);
      continue;
    }
    const localPath = track.filePath?.trim() ?? "";
    if (!isLocalMusicPath(localPath)) {
      missingLocal.push(track);
      continue;
    }
    let fileName = fileNameOf(localPath);
    const key = fileName.toLowerCase();
    if (usedNames.has(key)) {
      const stem = fileName.replace(/(\.[^.]+)$/, "");
      const ext = fileName.slice(stem.length);
      fileName = `${stem} ${usedNames.size}${ext}`;
    }
    usedNames.add(fileName.toLowerCase());
    const artist = track.artists[0] || "Unknown";
    const album = track.album || "Unknown";
    toCopy.push({
      track,
      localPath,
      stickPath: stickContentsPath(artist, album, fileName),
      fileName,
    });
  }
  return { already, toCopy, missingLocal };
}

export function pdbInputFromCopy(copy: StickSyncCopy): PdbTrackInput {
  const title =
    copy.track.title ||
    copy.track.name.split(" — ").slice(1).join(" — ").trim() ||
    copy.fileName.replace(/\.[^.]+$/, "");
  return {
    title,
    artist: copy.track.artists[0] || "",
    album: copy.track.album || "",
    key: copy.track.keyCamelot || "",
    bpm: copy.track.bpm || "",
    durationMs: copy.track.durationMs || 0,
    comment: copy.track.comment || copy.track.note || "",
    filePath: copy.stickPath,
    filename: copy.fileName,
    genre: copy.track.genre,
    color: copy.track.color,
    rating: copy.track.rating,
    artworkPath: copy.artworkPath,
  };
}

function fnv1a(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function artworkStickPath(fileName: string, mime = "image/jpeg"): string {
  const ext = mime.includes("png") ? ".png" : mime.includes("webp") ? ".webp" : ".jpg";
  return `/PIONEER/Artwork/SB001/${fnv1a(fileName)}${ext}`;
}

async function ensureDir(root: DirLike, segments: string[]): Promise<DirLike> {
  let dir = root;
  for (const name of segments) {
    dir = await dir.getDirectoryHandle(name, { create: true });
  }
  return dir;
}

async function writeBytes(file: FileLike, bytes: Uint8Array): Promise<void> {
  const writable = await file.createWritable();
  try {
    await writable.write(bytes);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
}

async function writeStickFile(root: DirLike, stickPath: string, bytes: Uint8Array): Promise<void> {
  const dest = stickPath.replace(/^\/+/, "").split("/");
  const fileName = dest.pop();
  if (!fileName) return;
  const dir = await ensureDir(root, dest);
  await writeBytes(await dir.getFileHandle(fileName, { create: true }), bytes);
}

async function coverForCopy(
  source: LocalLibrarySource,
  item: StickSyncCopy,
  audio: Uint8Array,
): Promise<{ path: string; bytes: Uint8Array } | null> {
  const fromShare = await source.artwork?.(item.localPath);
  const picture = fromShare ?? artworkFromId3(audio);
  if (!picture?.bytes.byteLength) return null;
  return { path: artworkStickPath(item.fileName, picture.mime), bytes: picture.bytes };
}

function anlzFolder(trackId: number): string[] {
  return ["PIONEER", "USBANLZ", "P001", trackId.toString(16).toUpperCase().padStart(8, "0")];
}

export type StickSyncProgress = {
  stage: "copy" | "database" | "playlist" | "done";
  copied?: number;
  total?: number;
};

export type StickSyncDone = StickWriteDone & {
  copied: number;
  added: number;
};

/**
 * Copy missing local files onto the stick, add them to export.pdb, then write
 * the SETBUILDER playlist. Requires an existing export.pdb.
 */
export async function syncSetToStick(
  root: DirLike,
  tracks: SyncWanted[],
  title: string,
  source: LocalLibrarySource,
  now: Date = new Date(),
  alternativesLabel = "Alternativen",
  report?: (progress: StickSyncProgress) => void,
  freeBytes?: number | null,
): Promise<StickSyncDone> {
  const location = await findStickDatabase(root);
  const original = await (await location.file.getFile()).arrayBuffer();
  const library = parseRekordboxPdb(original.slice(0));
  const plan = planStickSync(tracks, library);
  if (!plan.toCopy.length && !plan.already.length) {
    throw new LocalizedError(
      "exports.stickWrite.noneOnStick",
      undefined,
      "Keiner der Titel liegt auf diesem Stick. Es wurde nichts verändert.",
    );
  }

  await assertLibrariesQuiet(location.dir);

  if (plan.toCopy.length && freeBytes != null) {
    let needed = 0;
    for (const item of plan.toCopy) {
      needed += (await source.size(item.localPath)) ?? 0;
    }
    if (needed > 0 && needed > freeBytes) {
      throw new LocalizedError(
        "exports.stickSync.noSpace",
        undefined,
        "Auf dem Stick ist nicht genug freier Speicher für die fehlenden Dateien. Es wurde nichts verändert.",
      );
    }
  }

  return withStickMutation(root, async () => {
    await assertLibrariesQuiet(location.dir);
    report?.({ stage: "copy", copied: 0, total: plan.toCopy.length });
    const addedInputs: PdbTrackInput[] = [];
    let copied = 0;
    for (const item of plan.toCopy) {
      const bytes = await source.read(item.localPath);
      if (!bytes || !bytes.byteLength) {
        throw new LocalizedError(
          "exports.stickSync.fileMissing",
          { path: item.fileName },
          `Die Datei ${item.fileName} wurde lokal nicht gefunden. Es wurde nichts in die Stick-Datenbank geschrieben.`,
        );
      }
      await writeStickFile(root, item.stickPath, bytes);
      const cover = await coverForCopy(source, item, bytes);
      if (cover) {
        await writeStickFile(root, cover.path, cover.bytes);
        item.artworkPath = cover.path;
      }
      addedInputs.push(pdbInputFromCopy(item));
      copied += 1;
      report?.({ stage: "copy", copied, total: plan.toCopy.length });
    }

    report?.({ stage: "database" });
    const patched = tracks.map((track) => {
      const copy = plan.toCopy.find((item) => item.track === track);
      return copy ? { ...track, filePath: copy.stickPath } : track;
    });
    report?.({ stage: "playlist" });
    const written = await writeSetToStick(
      root,
      patched,
      title,
      now,
      alternativesLabel,
      addedInputs,
      true,
    );

    try {
      const after = parseRekordboxPdb(
        (await (await location.file.getFile()).arrayBuffer()).slice(0),
      );
      for (const item of plan.toCopy) {
        const row = after.tracks.find((track) => track.filePath === item.stickPath);
        if (!row) continue;
        const anlz = await source.anlz(item.localPath);
        if (!anlz) continue;
        const folder = await ensureDir(root, anlzFolder(row.id));
        await writeBytes(
          await folder.getFileHandle("ANLZ0000.DAT", { create: true }),
          rewriteAnlzContentPath(anlz.dat, item.stickPath),
        );
        if (anlz.ext) {
          await writeBytes(
            await folder.getFileHandle("ANLZ0000.EXT", { create: true }),
            rewriteAnlzContentPath(anlz.ext, item.stickPath),
          );
        }
        if (anlz.twoEx) {
          await writeBytes(
            await folder.getFileHandle("ANLZ0000.2EX", { create: true }),
            rewriteAnlzContentPath(anlz.twoEx, item.stickPath),
          );
        }
      }
    } catch (error) {
      await restoreBackup(root, written.backupName).catch(() => undefined);
      throw error;
    }

    report?.({ stage: "done" });
    return { ...written, copied, added: addedInputs.length };
  });
}
