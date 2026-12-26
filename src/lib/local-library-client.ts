/**
 * Desktop reads of local rekordbox XML file paths (localhost only).
 */

import {
  fileNameOf,
  isLocalMusicPath,
  type LocalAnlzFiles,
  type LocalLibrarySource,
} from "@/lib/local-library";

async function postOp(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const response = await fetch("/api/desktop/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) return null;
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function grantLocalLibrary(paths: readonly string[]): Promise<boolean> {
  const payload = await postOp({ op: "grant", paths: paths.filter((path) => isLocalMusicPath(path)) });
  return Boolean(payload?.ok);
}

export async function readLocalLibraryFile(path: string): Promise<File | null> {
  if (!isLocalMusicPath(path)) return null;
  try {
    const response = await fetch(`/api/desktop/library?path=${encodeURIComponent(path)}`);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (blob.size <= 0) return null;
    return new File([blob], fileNameOf(path), { type: blob.type || "audio/mpeg" });
  } catch {
    return null;
  }
}

async function readBytes(path: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(`/api/desktop/library?path=${encodeURIComponent(path)}`);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

export function desktopLocalLibrarySource(): LocalLibrarySource {
  return {
    async size(path) {
      const payload = await postOp({ op: "stat", path });
      return typeof payload?.size === "number" ? payload.size : null;
    },
    read: readBytes,
    async anlz(localPath) {
      const payload = await postOp({ op: "anlz", path: localPath });
      const folder = typeof payload?.folder === "string" ? payload.folder : "";
      if (!folder) return null;
      const dat = await readBytes(`${folder}/ANLZ0000.DAT`);
      if (!dat) return null;
      const files: LocalAnlzFiles = { dat };
      const ext = await readBytes(`${folder}/ANLZ0000.EXT`);
      if (ext) files.ext = ext;
      const twoEx = await readBytes(`${folder}/ANLZ0000.2EX`);
      if (twoEx) files.twoEx = twoEx;
      return files;
    },
    async artwork(localPath) {
      const stem = localPath.replace(/\.[^.]+$/, "");
      for (const ext of [".jpg", ".jpeg", ".png"] as const) {
        const bytes = await readBytes(`${stem}${ext}`);
        if (bytes?.byteLength) {
          return { bytes, mime: ext === ".png" ? "image/png" : "image/jpeg" };
        }
      }
      return null;
    },
  };
}
