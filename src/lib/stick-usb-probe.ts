/**
 * Read-only file presence for the USB playlist check.
 * Desktop volumes list Contents once; a folder handle walks directories.
 */

import { anlzPathsMatch, readAnlzBeatGrid, readAnlzContentPath } from "@/lib/anlz-cues";
import {
  indexStickFiles,
  type StickAnalysisState,
  type StickFileState,
} from "@/lib/stick-usb-check";
import { stickPathStates } from "@/lib/stick-session";
import {
  desktopVolumeName,
  listDesktopVolumeFiles,
  readDesktopAnlzIndex,
  readDesktopVolumeFilesystem,
} from "@/lib/stick-volume-client";
import type { DirLike, FileLike } from "@/lib/rekordbox-stick-write";

const SKIP_WALK = new Set([
  "pioneer",
  ".pioneer",
  ".spotlight-v100",
  ".fseventsd",
  ".trashes",
  ".temporaryitems",
]);

const ANALYSIS_DAT = /^ANLZ\d+\.DAT$/i;

export type StickUsbProbe = {
  present: (filePath: string) => StickFileState;
  analysis: (filePath: string) => StickAnalysisState;
  contentsFiles: string[];
  filesystem: string | null;
};

type AnlzHit = { storedPath: string; size: number; hasGrid: boolean };

function accessDenied(error: unknown): boolean {
  const name = error && typeof error === "object" && "name" in error ? String(error.name) : "";
  return name === "NotAllowedError" || name === "SecurityError";
}

async function walkDir(
  dir: DirLike,
  prefix: string,
  paths: string[],
  denied: string[],
): Promise<boolean> {
  if (!dir.keys) return false;
  try {
    for await (const name of dir.keys()) {
      if (!prefix && SKIP_WALK.has(name.toLowerCase())) continue;
      const rel = prefix ? `${prefix}/${name}` : name;
      try {
        const child = await dir.getDirectoryHandle(name);
        await walkDir(child, rel, paths, denied);
      } catch (error) {
        if (accessDenied(error)) denied.push(rel);
        else paths.push(rel);
      }
    }
    return true;
  } catch (error) {
    if (accessDenied(error)) denied.push(prefix);
    return false;
  }
}

async function listHandleFiles(
  root: DirLike,
): Promise<{ paths: string[]; denied: string[] } | null> {
  if (!root.keys) return null;
  const paths: string[] = [];
  const denied: string[] = [];
  try {
    const contents = await root.getDirectoryHandle("Contents");
    if (await walkDir(contents, "Contents", paths, denied)) return { paths, denied };
  } catch (error) {
    if (accessDenied(error)) denied.push("Contents");
  }
  if (await walkDir(root, "", paths, denied)) return { paths, denied };
  return paths.length || denied.length ? { paths, denied } : null;
}

function presentFromIndex(
  paths: string[],
  denied: string[],
): (filePath: string) => StickFileState {
  const indexed = indexStickFiles(paths, denied);
  const blocked = denied.map((path) => path.replaceAll("\\", "/").replace(/^\/+/, "").normalize("NFC").toLowerCase());
  return (filePath) => {
    const state = indexed(filePath);
    if (state !== "missing") return state;
    const key = filePath.replaceAll("\\", "/").replace(/^\/+/, "").normalize("NFC").toLowerCase();
    if (blocked.some((prefix) => prefix && (key === prefix || key.startsWith(`${prefix}/`)))) {
      return "no-access";
    }
    return "missing";
  };
}

function foldPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\/+/, "").normalize("NFC").toLowerCase().trim();
}

function analysisFromHits(hits: AnlzHit[]): (filePath: string) => StickAnalysisState {
  const byPath = new Map<string, AnlzHit>();
  for (const hit of hits) {
    const key = foldPath(hit.storedPath);
    if (key && !byPath.has(key)) byPath.set(key, hit);
  }
  return (filePath) => {
    const key = foldPath(filePath);
    const hit =
      (key ? byPath.get(key) : undefined) ??
      hits.find((entry) => anlzPathsMatch(filePath, entry.storedPath));
    if (!hit) return "missing";
    if (hit.size <= 0) return "empty";
    if (!hit.hasGrid) return "no-grid";
    return "ok";
  };
}

async function readDat(file: FileLike): Promise<Uint8Array> {
  const blob = await file.getFile();
  return new Uint8Array(await blob.arrayBuffer());
}

async function walkHandleAnlz(dir: DirLike, hits: AnlzHit[]): Promise<void> {
  if (!dir.keys) return;
  for await (const name of dir.keys()) {
    try {
      const child = await dir.getDirectoryHandle(name);
      await walkHandleAnlz(child, hits);
      continue;
    } catch {
      /* file */
    }
    if (!ANALYSIS_DAT.test(name)) continue;
    try {
      const handle = await dir.getFileHandle(name);
      const bytes = await readDat(handle);
      const storedPath = readAnlzContentPath(bytes.subarray(0, Math.min(4096, bytes.length)));
      if (!storedPath) continue;
      hits.push({
        storedPath,
        size: bytes.length,
        hasGrid: Boolean(readAnlzBeatGrid(bytes)?.length),
      });
    } catch {
      /* unreadable analysis stays missing */
    }
  }
}

async function handleAnlzHits(root: DirLike): Promise<AnlzHit[]> {
  const hits: AnlzHit[] = [];
  for (const pioneer of ["PIONEER", ".PIONEER"]) {
    try {
      const folder = await root.getDirectoryHandle(pioneer);
      const usbanlz = await folder.getDirectoryHandle("USBANLZ");
      await walkHandleAnlz(usbanlz, hits);
      if (hits.length) return hits;
    } catch {
      /* try the other folder */
    }
  }
  return hits;
}

async function fileAnlzHits(files: File[]): Promise<AnlzHit[]> {
  const hits: AnlzHit[] = [];
  for (const file of files) {
    const path = (file.webkitRelativePath || file.name).replaceAll("\\", "/");
    const base = path.split("/").pop() ?? "";
    if (!ANALYSIS_DAT.test(base) || !/usbanlz/i.test(path)) continue;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const storedPath = readAnlzContentPath(bytes.subarray(0, Math.min(4096, bytes.length)));
      if (!storedPath) continue;
      hits.push({
        storedPath,
        size: bytes.length,
        hasGrid: Boolean(readAnlzBeatGrid(bytes)?.length),
      });
    } catch {
      /* unreadable analysis stays missing */
    }
  }
  return hits;
}

/** Build a present() probe for a loaded stick handle. */
export async function presentStickHandle(
  root: DirLike,
  paths: Iterable<string>,
): Promise<(filePath: string) => StickFileState> {
  return (await inspectStickUsb(root, paths)).present;
}

/** Contents, analysis, and filesystem for the read-only stick file check. */
export async function inspectStickUsb(
  root: DirLike,
  paths: Iterable<string>,
): Promise<StickUsbProbe> {
  const volume = desktopVolumeName(root);
  if (volume) {
    const [files, entries, filesystem] = await Promise.all([
      listDesktopVolumeFiles(volume),
      readDesktopAnlzIndex(volume),
      readDesktopVolumeFilesystem(volume),
    ]);
    if (files) {
      return {
        present: presentFromIndex(files, []),
        analysis: entries
          ? analysisFromHits(
              entries.map((entry) => ({
                storedPath: entry.storedPath,
                size: entry.size,
                hasGrid: entry.hasGrid,
              })),
            )
          : () => "ok",
        contentsFiles: files,
        filesystem,
      };
    }
  }
  const listed = await listHandleFiles(root);
  const hits = await handleAnlzHits(root);
  if (listed) {
    return {
      present: presentFromIndex(listed.paths, listed.denied),
      analysis: analysisFromHits(hits),
      contentsFiles: listed.paths,
      filesystem: null,
    };
  }
  return {
    present: await stickPathStates(root, paths),
    analysis: analysisFromHits(hits),
    contentsFiles: [],
    filesystem: null,
  };
}

/** Same check from a folder-picker file list. */
export async function inspectStickUsbFiles(files: File[]): Promise<StickUsbProbe> {
  const paths = files.map((file) => file.webkitRelativePath || file.name);
  return {
    present: indexStickFiles(paths),
    analysis: analysisFromHits(await fileAnlzHits(files)),
    contentsFiles: paths,
    filesystem: null,
  };
}
