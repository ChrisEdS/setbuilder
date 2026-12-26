/**
 * Allow-list for desktop reads of local rekordbox XML file paths
 * and the Pioneer share folder (USBANLZ / Artwork). master.db stays out.
 */

const BLOCKED_NAMES = new Set(["master.db", "master.backup.db", "master.db-wal", "master.db-shm"]);

export function normalizeLocalPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/\/+$/, "");
}

export function isBlockedLibraryName(path: string): boolean {
  const base = normalizeLocalPath(path).split("/").pop()?.toLowerCase() ?? "";
  return BLOCKED_NAMES.has(base);
}

/** True when `candidate` is `root` or a file/folder under it. */
export function pathInside(root: string, candidate: string): boolean {
  const base = normalizeLocalPath(root);
  const next = normalizeLocalPath(candidate);
  if (!base || !next) return false;
  return next === base || next.startsWith(`${base}/`);
}

function hasParentDotDot(path: string): boolean {
  return normalizeLocalPath(path)
    .split("/")
    .some((part) => part === "..");
}

export type LocalLibraryGrant = {
  files: readonly string[];
  roots: readonly string[];
};

/** Absolute music files from XML plus optional Pioneer share / parent folders. */
export function confineLocalLibraryPath(
  requested: string,
  grant: LocalLibraryGrant,
): string | null {
  const path = normalizeLocalPath(requested.trim());
  if (!path || path.includes("\0") || hasParentDotDot(path) || isBlockedLibraryName(path)) {
    return null;
  }
  if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) return null;
  for (const file of grant.files) {
    if (normalizeLocalPath(file) === path) return path;
  }
  for (const root of grant.roots) {
    if (pathInside(root, path) && !isBlockedLibraryName(path)) return path;
  }
  return null;
}

export function defaultRekordboxShare(home: string, platform: string): string | null {
  const root = normalizeLocalPath(home);
  if (!root) return null;
  if (platform === "darwin") return `${root}/Library/Pioneer/rekordbox/share`;
  if (platform === "win32") return `${root}/AppData/Roaming/Pioneer/rekordbox/share`;
  return null;
}

export function stickContentsPath(artist: string, album: string, fileName: string): string {
  const safe = (value: string) =>
    value.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim() || "Unknown";
  const base = fileName.replace(/[\\/:*?"<>|]/g, "_").trim();
  if (!base) return "";
  return `/Contents/${safe(artist)}/${safe(album)}/${base}`;
}

export function fileNameOf(path: string): string {
  return normalizeLocalPath(path).split("/").pop() ?? "";
}

export function isLocalMusicPath(path: string): boolean {
  const trimmed = normalizeLocalPath(path.trim());
  if (!trimmed) return false;
  if (trimmed.toLowerCase().includes("/contents/")) return false;
  if (!trimmed.startsWith("/") && !/^[A-Za-z]:\//.test(trimmed)) return false;
  const parts = trimmed.replace(/^[A-Za-z]:/, "").split("/").filter(Boolean);
  return parts.length >= 2;
}

export type LocalAnlzFiles = {
  dat: Uint8Array;
  ext?: Uint8Array;
  twoEx?: Uint8Array;
};

export type LocalArtworkFile = {
  bytes: Uint8Array;
  mime: string;
};

export type LocalLibrarySource = {
  size(path: string): Promise<number | null>;
  read(path: string): Promise<Uint8Array | null>;
  anlz(localPath: string): Promise<LocalAnlzFiles | null>;
  artwork?(localPath: string): Promise<LocalArtworkFile | null>;
};
