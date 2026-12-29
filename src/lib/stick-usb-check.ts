/**
 * Read-only check: stick playlists against files on the stick, and optionally
 * against a loaded collection XML. Never writes the stick or master.db.
 */

export type StickFileState = "ok" | "missing" | "no-access" | "moved";

export type StickAnalysisState = "ok" | "missing" | "empty" | "no-grid";

export type UsbMissReason =
  | "missing"
  | "no-access"
  | "streaming"
  | "not-on-stick"
  | "moved"
  | "no-analysis"
  | "empty-analysis"
  | "no-grid";

export const USB_MISS_REASONS: UsbMissReason[] = [
  "missing",
  "no-access",
  "streaming",
  "not-on-stick",
  "moved",
  "no-analysis",
  "empty-analysis",
  "no-grid",
];

export type StickFilesystem = "fat32" | "hfs" | "exfat" | "other";

const AUDIO_EXT = /\.(mp3|wav|aiff|aif|flac|m4a|mp4|aac|ogg)$/i;

export type StickUsbTrack = {
  id: string;
  title: string;
  artist: string;
  filePath: string;
  bpm?: string;
  durationMs?: number;
  album?: string;
  genre?: string;
};

/** Spoken-word clips this short are not expected to carry a rekordbox beatgrid. */
export const SKIT_MAX_DURATION_MS = 90_000;

const SPOKEN_WORD =
  /\b(skits?|spoken[\s-]?word|speeches?|interviews?|podcasts?)\b/i;

export type StickUsbPlaylist = {
  id: string;
  name: string;
  path: string;
  tracks: StickUsbTrack[];
};

export type UsbMiss = {
  trackId: string;
  title: string;
  artist: string;
  filePath: string;
  reason: UsbMissReason;
};

export type PlaylistUsbCheck = {
  id: string;
  name: string;
  path: string;
  stickCount: number;
  libraryCount: number | null;
  libraryMatched: boolean;
  missing: UsbMiss[];
};

export type StickUsbCheck = {
  playlists: PlaylistUsbCheck[];
  totals: Record<UsbMissReason, number>;
  incomplete: number;
  collectionLoaded: boolean;
  unlisted: number;
  filesystem: StickFilesystem | null;
  filesystemLabel: string | null;
};

export type StickUsbCheckInput = {
  stickPlaylists: StickUsbPlaylist[];
  present: (filePath: string) => StickFileState;
  libraryPlaylists?: StickUsbPlaylist[];
  analysis?: (filePath: string) => StickAnalysisState;
  contentsFiles?: Iterable<string>;
  libraryPaths?: Iterable<string>;
  filesystem?: string | null;
};

function fold(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\/+/, "").normalize("NFC").toLowerCase().trim();
}

function pathKey(path: string): string {
  return fold(path);
}

function baseName(path: string): string {
  const key = pathKey(path);
  return key.split("/").pop() ?? "";
}

function titleKey(title: string, artist: string): string {
  return `${fold(title)}\u0000${fold(artist)}`;
}

/** Build a present() probe from stick file paths. NFC and case do not split one file. */
export function indexStickFiles(
  paths: Iterable<string>,
  denied: Iterable<string> = [],
): (filePath: string) => StickFileState {
  const files = new Set<string>();
  const bases = new Map<string, number>();
  for (const path of paths) {
    const key = pathKey(path);
    if (!key) continue;
    files.add(key);
    const base = baseName(path);
    if (base) bases.set(base, (bases.get(base) ?? 0) + 1);
  }
  const blocked = new Set([...denied].map(pathKey).filter(Boolean));
  return (filePath: string) => {
    const key = pathKey(filePath);
    if (!key) return "missing";
    if (blocked.has(key)) return "no-access";
    if (files.has(key)) return "ok";
    for (const known of files) {
      if (known.endsWith(`/${key}`) || key.endsWith(`/${known}`)) return "ok";
    }
    const base = baseName(filePath);
    if (base && (bases.get(base) ?? 0) === 1) return "moved";
    return "missing";
  };
}

/** FAT32 and HFS+ are what club players read. exFAT is a warning. Anything else is not Ready. */
export function classifyStickFilesystem(personality: string | null | undefined): StickFilesystem | null {
  const folded = (personality ?? "").trim().toLowerCase();
  if (!folded) return null;
  if (folded.includes("exfat")) return "exfat";
  if (folded.includes("fat32") || folded.includes("ms-dos") || folded === "fat" || folded.includes("fat16")) {
    return "fat32";
  }
  if (folded.includes("hfs")) return "hfs";
  return "other";
}

function isContentsAudio(path: string): boolean {
  const key = pathKey(path);
  if (!key) return false;
  const base = key.split("/").pop() ?? "";
  if (!base || base.startsWith("._") || base === ".ds_store") return false;
  return AUDIO_EXT.test(base);
}

function countUnlisted(contentsFiles: Iterable<string> | undefined, libraryPaths: Iterable<string> | undefined): number {
  if (!contentsFiles) return 0;
  const paths = [...(libraryPaths ?? [])].filter((path) => path.trim());
  if (!paths.length) return 0;
  const indexed = indexStickFiles(paths);
  let unlisted = 0;
  for (const file of contentsFiles) {
    if (!isContentsAudio(file)) continue;
    const state = indexed(file);
    if (state === "ok" || state === "moved") continue;
    unlisted += 1;
  }
  return unlisted;
}

function analysisReason(state: StickAnalysisState): UsbMissReason | null {
  if (state === "missing") return "no-analysis";
  if (state === "empty") return "empty-analysis";
  if (state === "no-grid") return "no-grid";
  return null;
}

/** Streaming tracks have no file by design. */
export function isStreamingStickPath(filePath: string): boolean {
  const trimmed = filePath.trim();
  if (!trimmed) return false;
  const slash = trimmed.replaceAll("\\", "/");
  const tail = slash.split("/").filter(Boolean).pop() ?? "";
  if (/^[a-z]+:[a-z]+:/i.test(tail) || /^[a-z]+:[a-z]+:/i.test(slash)) return true;
  const folded = slash.toLowerCase();
  if (folded.includes("/v4/catalog/tracks/")) return true;
  if (/\/catalog\/tracks\/[^/]+\/?$/i.test(folded)) return true;
  return false;
}

function emptyTotals(): Record<UsbMissReason, number> {
  return {
    missing: 0,
    "no-access": 0,
    streaming: 0,
    "not-on-stick": 0,
    moved: 0,
    "no-analysis": 0,
    "empty-analysis": 0,
    "no-grid": 0,
  };
}

function missOf(track: StickUsbTrack, reason: UsbMissReason): UsbMiss {
  return {
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    filePath: track.filePath,
    reason,
  };
}

function reasonForTrack(
  track: StickUsbTrack,
  present: (filePath: string) => StickFileState,
): UsbMissReason | null {
  if (isStreamingStickPath(track.filePath)) return "streaming";
  if (!track.filePath.trim()) return "missing";
  const state = present(track.filePath);
  if (state === "ok") return null;
  return state;
}

function hasUsableBpm(bpm: string | undefined): boolean {
  const n = Number(String(bpm ?? "").replace(",", ".").trim());
  return Number.isFinite(n) && n > 0;
}

function spokenWordLabel(...parts: Array<string | undefined>): boolean {
  return parts.some((part) => SPOKEN_WORD.test(part ?? ""));
}

/**
 * Audio skits and spoken-word clips often have no tempo, so rekordbox cannot
 * write a beatgrid. A music track with BPM, or with no skit signal, still counts.
 */
export function skipsBeatgridCheck(
  track: StickUsbTrack,
  playlist: Pick<StickUsbPlaylist, "name" | "path">,
): boolean {
  if (hasUsableBpm(track.bpm)) return false;
  const duration = track.durationMs ?? 0;
  if (duration > 0 && duration < SKIT_MAX_DURATION_MS) return true;
  return spokenWordLabel(
    track.title,
    track.artist,
    track.album,
    track.genre,
    playlist.name,
    playlist.path,
  );
}

function analysisForTrack(
  track: StickUsbTrack,
  present: (filePath: string) => StickFileState,
  analysis: ((filePath: string) => StickAnalysisState) | undefined,
  playlist: Pick<StickUsbPlaylist, "name" | "path">,
): UsbMissReason | null {
  if (!analysis) return null;
  if (isStreamingStickPath(track.filePath) || !track.filePath.trim()) return null;
  if (present(track.filePath) !== "ok") return null;
  if (skipsBeatgridCheck(track, playlist)) return null;
  return analysisReason(analysis(track.filePath));
}

function matchLibraryPlaylists(
  stick: StickUsbPlaylist[],
  library: StickUsbPlaylist[],
): Map<string, StickUsbPlaylist> {
  const claimed = new Set<string>();
  const matched = new Map<string, StickUsbPlaylist>();
  const byPath = new Map<string, StickUsbPlaylist[]>();
  for (const item of library) {
    const key = pathKey(item.path);
    const list = byPath.get(key);
    if (list) list.push(item);
    else byPath.set(key, [item]);
  }
  for (const item of stick) {
    const hits = byPath.get(pathKey(item.path)) ?? [];
    const free = hits.filter((row) => !claimed.has(row.id));
    if (free.length !== 1) continue;
    claimed.add(free[0]!.id);
    matched.set(item.id, free[0]!);
  }
  const freeLibrary = library.filter((row) => !claimed.has(row.id));
  const freeStick = stick.filter((row) => !matched.has(row.id));
  const libraryByName = new Map<string, StickUsbPlaylist[]>();
  const stickByName = new Map<string, StickUsbPlaylist[]>();
  for (const row of freeLibrary) {
    const key = fold(row.name);
    const list = libraryByName.get(key);
    if (list) list.push(row);
    else libraryByName.set(key, [row]);
  }
  for (const row of freeStick) {
    const key = fold(row.name);
    const list = stickByName.get(key);
    if (list) list.push(row);
    else stickByName.set(key, [row]);
  }
  for (const [name, libs] of libraryByName) {
    const sticks = stickByName.get(name) ?? [];
    if (libs.length !== 1 || sticks.length !== 1) continue;
    claimed.add(libs[0]!.id);
    matched.set(sticks[0]!.id, libs[0]!);
  }
  return matched;
}

function libraryTracksNotOnStick(
  library: StickUsbPlaylist,
  stick: StickUsbPlaylist,
): StickUsbTrack[] {
  const stickFiles = new Map<string, number>();
  const stickTitles = new Map<string, number>();
  const bump = (map: Map<string, number>, key: string) => {
    if (!key) return;
    map.set(key, (map.get(key) ?? 0) + 1);
  };
  for (const track of stick.tracks) {
    bump(stickFiles, baseName(track.filePath));
    bump(stickTitles, titleKey(track.title, track.artist));
  }
  const take = (map: Map<string, number>, key: string) => {
    const have = map.get(key) ?? 0;
    if (have <= 0) return false;
    map.set(key, have - 1);
    return true;
  };
  const leftover: StickUsbTrack[] = [];
  const second: StickUsbTrack[] = [];
  for (const track of library.tracks) {
    if (take(stickFiles, baseName(track.filePath))) continue;
    second.push(track);
  }
  for (const track of second) {
    if (take(stickTitles, titleKey(track.title, track.artist))) continue;
    leftover.push(track);
  }
  return leftover;
}

/** Compare stick playlists to files, then to collection XML playlists when loaded. */
export function checkStickPlaylists(input: StickUsbCheckInput): StickUsbCheck {
  const library = (input.libraryPlaylists ?? []).filter((item) => item.tracks.length || item.name);
  const matched = library.length
    ? matchLibraryPlaylists(input.stickPlaylists, library)
    : new Map<string, StickUsbPlaylist>();
  const totals = emptyTotals();
  const playlists: PlaylistUsbCheck[] = [];

  for (const stick of input.stickPlaylists) {
    const missing: UsbMiss[] = [];
    for (const track of stick.tracks) {
      const reason = reasonForTrack(track, input.present);
      if (reason) {
        missing.push(missOf(track, reason));
        totals[reason] += 1;
        continue;
      }
      const analysis = analysisForTrack(track, input.present, input.analysis, stick);
      if (!analysis) continue;
      missing.push(missOf(track, analysis));
      totals[analysis] += 1;
    }
    const lib = matched.get(stick.id) ?? null;
    if (lib) {
      for (const track of libraryTracksNotOnStick(lib, stick)) {
        missing.push(missOf(track, "not-on-stick"));
        totals["not-on-stick"] += 1;
      }
    }
    playlists.push({
      id: stick.id,
      name: stick.name,
      path: stick.path,
      stickCount: stick.tracks.length,
      libraryCount: lib ? lib.tracks.length : null,
      libraryMatched: Boolean(lib),
      missing,
    });
  }

  playlists.sort((a, b) => b.missing.length - a.missing.length || a.path.localeCompare(b.path));
  const filesystem = classifyStickFilesystem(input.filesystem);
  return {
    playlists,
    totals,
    incomplete: playlists.filter((item) =>
      item.missing.some((row) => row.reason !== "streaming" && !isAnalysisReason(row.reason)),
    ).length,
    collectionLoaded: library.length > 0,
    unlisted: countUnlisted(input.contentsFiles, input.libraryPaths),
    filesystem,
    filesystemLabel: input.filesystem?.trim() || null,
  };
}

function isAnalysisReason(reason: UsbMissReason): boolean {
  return reason === "no-analysis" || reason === "empty-analysis" || reason === "no-grid";
}

/** Missing or moved audio, or a filesystem players cannot read, is not Ready. */
export function usbCheckBlocksReady(check: StickUsbCheck | null | undefined): boolean {
  if (!check) return false;
  if (check.filesystem === "other") return true;
  return (
    check.totals.missing +
      check.totals["no-access"] +
      check.totals["not-on-stick"] +
      check.totals.moved >
    0
  );
}

export function usbAudioGapCount(check: StickUsbCheck | null | undefined): number {
  if (!check) return 0;
  return (
    check.totals.missing + check.totals["no-access"] + check.totals["not-on-stick"] + check.totals.moved
  );
}

export function usbAnalysisGapCount(check: StickUsbCheck | null | undefined): number {
  if (!check) return 0;
  return check.totals["no-analysis"] + check.totals["empty-analysis"] + check.totals["no-grid"];
}

export type UsbAnalysisGap = UsbMiss & { playlist: string };

/** Playlist titles whose analysis or beat grid is missing, with the song name kept. */
export function usbAnalysisGaps(check: StickUsbCheck | null | undefined): UsbAnalysisGap[] {
  if (!check) return [];
  const seen = new Set<string>();
  const gaps: UsbAnalysisGap[] = [];
  for (const playlist of check.playlists) {
    for (const miss of playlist.missing) {
      if (!isAnalysisReason(miss.reason)) continue;
      const key = `${miss.trackId}|${miss.filePath}|${miss.reason}`;
      if (seen.has(key)) continue;
      seen.add(key);
      gaps.push({ ...miss, playlist: playlist.path || playlist.name });
    }
  }
  return gaps;
}

export function usbTrackLabel(track: { artist: string; title: string }): string {
  const artist = track.artist.trim();
  const title = track.title.trim();
  if (artist && title) return `${artist} – ${title}`;
  return title || artist;
}

export function playlistsFromStickSets(
  sets: Array<{
    id: string;
    name: string;
    path: string;
    kind: string;
    tracks: Array<{
      id: string;
      title: string;
      artist: string;
      filePath: string;
      bpm?: string;
      durationMs?: number;
      album?: string;
      genre?: string;
    }>;
  }>,
): StickUsbPlaylist[] {
  return sets
    .filter((set) => set.kind === "playlist")
    .map((set) => ({
      id: set.id,
      name: set.name,
      path: set.path || set.name,
      tracks: set.tracks.map((track) => ({
        id: track.id,
        title: track.title,
        artist: track.artist,
        filePath: track.filePath,
        bpm: track.bpm,
        durationMs: track.durationMs,
        album: track.album,
        genre: track.genre,
      })),
    }));
}
