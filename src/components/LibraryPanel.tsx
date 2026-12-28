"use client";

import {
  Fragment,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import {
  applyKeyImport,
  applyKeyImportRows,
  parseKeyValue,
  type KeyImportRow,
} from "@/lib/key-import";
import { parseRekordboxFile } from "@/lib/rekordbox";
import { parseRekordboxCollectionXml } from "@/lib/rekordbox-xml";
import { grantLocalLibrary } from "@/lib/local-library-client";
import { stickLibraryRows } from "@/lib/rekordbox-stick";
import { enqueueWork } from "@/lib/work-queue";
import { CAMELOT_CODES, camelotColor } from "@/lib/harmonic";
import { boundOf, matchesLibraryFilter } from "@/lib/library-filter";
import { rankFitsAfter } from "@/lib/replace-track";
import { Tip } from "@/components/Hint";
import { StructureMiniWave } from "@/components/PhraseMap";
import { collapsePhraseBands, type PhraseBand } from "@/lib/phrase-map";
import { learnMagicRules } from "@/lib/magic-cue";
import { setLearnedMagicRules } from "@/lib/magic-preset-store";
import { queuePreviewSeekMs } from "@/lib/preview-seek";
import { toTrackCues } from "@/lib/anlz-cues";
import {
  readRememberedBeatGrid,
  readRememberedHotCues,
  readRememberedPhrases,
  rekordboxTrackId,
} from "@/lib/stick-cues";
import { RekordboxStick, type StickStatusSlice } from "@/components/RekordboxStick";
import { StickReloadBanner } from "@/components/StickReloadBanner";
import { TrackArt } from "@/components/TrackArt";
import { REKORDBOX_COLOR_HEX } from "@/lib/rekordbox-pdb";
import type { RekordboxStickSet } from "@/lib/rekordbox-stick";
import {
  coverUrl,
  libraryRowTrackId,
  libraryTrackToSetTrack,
  type StickTrack,
} from "@/lib/rekordbox-stick";
import { getStickFilesEpoch, stickFileCount, subscribeStickFiles } from "@/lib/stick-audio";
import { rememberLibraryArtwork } from "@/lib/stick-file";
import { getStickHandleEpoch, subscribeStickHandle } from "@/lib/stick-session";
import { errorText, phaseLabel, roleLabel } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/react";
import {
  PHASES,
  TRACK_ROLES,
  performanceTracks,
  trackCount,
  type SetDraft,
  type SetPhaseId,
  type SetTrack,
  type TrackRole,
} from "@/lib/set";

type Props = {
  draft: SetDraft;
  onApply: (draft: SetDraft, message: string) => void;
  /** Library lives in the parent so other views (Ersatz) can use it. */
  rows: LibraryRow[];
  onRows: (rows: LibraryRow[]) => void;
  /** Stick playlists and history, for starting the set. */
  onStickSets?: (sets: RekordboxStickSet[]) => void;
  /** Parent asks this panel to run the existing stick picker. */
  chooseStick?: RefObject<(() => void) | null>;
  /** Soft restore into the Rekordbox stick pane (no directory picker). */
  reconnectStick?: RefObject<(() => Promise<boolean>) | null>;
  onStickStatus?: (status: StickStatusSlice | null) => void;
  onSyncStick?: () => void;
};

export type LibraryRow = {
  artist: string;
  title: string;
  key: string;
  bpm: string;
  /** Energy Level 1–10 when the source has it */
  energy?: number;
  /** rekordbox stars 0–5. Missing or 0 renders nothing and fails a star minimum. */
  rating?: number;
  /** Track color 0–8. 0 or missing is no color and renders no swatch. */
  color?: number;
  /** Genre name from the stick. Empty matches only “any”. */
  genre?: string;
  /** rekordbox comment. Filtered as a case-insensitive substring. */
  comment?: string;
  /** Stick playlist / history names this track belongs to */
  playlists?: string[];
  stick?: StickTrack;
};

type SourceTab = "rekordbox" | "tidal" | "csv";

/** How many “Fits after” matches to show at once before “5 others”. */
const FIT_PAGE_SIZE = 5;
/** Cap when browsing the whole library without a fit filter. */
const LIBRARY_BROWSE_CAP = 48;

const TRACK_COLORS = [
  { id: 1, key: "library.filter.color.pink" },
  { id: 2, key: "library.filter.color.red" },
  { id: 3, key: "library.filter.color.orange" },
  { id: 4, key: "library.filter.color.yellow" },
  { id: 5, key: "library.filter.color.green" },
  { id: 6, key: "library.filter.color.aqua" },
  { id: 7, key: "library.filter.color.blue" },
  { id: 8, key: "library.filter.color.purple" },
] as const;

const EXAMPLE = `Artist,Title,Key,BPM
Floating Points,Ratio - Edit,8A,122
Kleintierschaukel,Motomia,9A,118
Crussen,Breakfast in the Hut,Am,120`;

function stickPdbId(stick: StickTrack | undefined): number {
  if (!stick) return 0;
  const numbered = Number(stick.id);
  if (Number.isFinite(numbered) && numbered > 0) return numbered;
  return rekordboxTrackId({ id: stick.id, uri: stick.filePath }) ?? 0;
}

function formatRowTime(ms: number): string {
  if (!(ms > 0)) return "—";
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function LibraryRowStructure({
  row,
  onJump,
}: {
  row: LibraryRow;
  onJump?: (timeMs: number) => void;
}) {
  const [bands, setBands] = useState<PhraseBand[] | null>(null);
  const filePath = row.stick?.filePath ?? "";
  const stickId = row.stick?.id ?? "";
  const pdbId = stickPdbId(row.stick);
  useEffect(() => {
    let cancel = false;
    if (!filePath) return;
    void (async () => {
      const beats = await readRememberedBeatGrid(pdbId, filePath).catch(() => null);
      if (cancel || !beats?.length) return;
      const phrases = await readRememberedPhrases(pdbId, beats, filePath).catch(() => null);
      if (cancel || !phrases?.length) return;
      setBands(collapsePhraseBands(phrases, beats));
    })();
    return () => {
      cancel = true;
    };
  }, [filePath, stickId, pdbId]);
  return <StructureMiniWave bands={bands ?? []} durationMs={row.stick?.durationMs ?? 0} onJump={onJump} />;
}

/** Fills `{name}` placeholders of a translated text with elements (code, strong …). */
function rich(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).map((chunk, index) => {
    const name = /^\{(\w+)\}$/.exec(chunk)?.[1];
    return name && name in parts ? <Fragment key={index}>{parts[name]}</Fragment> : chunk;
  });
}

function toImportRows(rows: LibraryRow[]): KeyImportRow[] {
  return rows.map((row) => ({
    artist: row.artist,
    title: row.title,
    keyRaw: row.key,
    keyCamelot: parseKeyValue(row.key),
    bpm: row.bpm,
    energyLevel: row.energy ?? row.stick?.energyLevel,
  }));
}

/** Playlist labels for the picker — prefer short names over “Folder / Name”. */
function playlistPickerLabels(rows: LibraryRow[]): string[] {
  const all = new Set<string>();
  for (const row of rows) {
    for (const name of row.playlists ?? []) {
      const trimmed = name.trim();
      if (trimmed) all.add(trimmed);
    }
  }
  return [...all]
    .filter((label) => {
      const sep = label.lastIndexOf(" / ");
      if (sep < 0) return true;
      return !all.has(label.slice(sep + 3));
    })
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** Stick cover between play and title. Missing art keeps the setlist note tile. */
function LibraryRowCover({ artworkPath }: { artworkPath?: string }) {
  return (
    <TrackArt
      url={coverUrl(artworkPath)}
      size={28}
      className="library-row-cover"
      fallbackClassName="library-row-cover art-fallback sm"
    />
  );
}

/** Where a library track lands in the performance. `at` is 1-based: 1 is the start. */
export type LibraryAddPlace = { auto: true } | { afterId: string | null } | { at: number };

type PlaceMode = "auto" | "after" | "at" | "end";

function readStoredPlace(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return sessionStorage.getItem("setbuilder-add-after");
  } catch {
    return null;
  }
}

function storedPlaceMode(raw: string | null): PlaceMode {
  if (raw === "end") return "end";
  if (raw?.startsWith("at:")) return "at";
  if (raw && raw !== "auto") return "after";
  return "auto";
}

function trackPlaceLabel(track: SetTrack, index: number): string {
  const meta = [track.keyCamelot, track.bpm].filter(Boolean).join(" · ");
  const base = `${index + 1}. ${track.name}`;
  return meta ? `${base} (${meta})` : base;
}

function rememberPlace(value: string) {
  try {
    sessionStorage.setItem("setbuilder-add-after", value);
  } catch {
    // Private mode can reject session storage. The choice still applies this visit.
  }
}

export function LibraryBrowser({
  draft,
  rows,
  onAddTrack,
  onPlayTrack,
  playingId = null,
}: {
  draft: SetDraft;
  rows: LibraryRow[];
  /** auto fits by key and BPM. afterId follows that set song (null = end). at is a 1-based performance slot. */
  onAddTrack?: (track: SetTrack, place?: LibraryAddPlace) => void;
  onPlayTrack?: (track: SetTrack) => void;
  playingId?: string | null;
}) {
  const { t } = useI18n();
  const placeListId = useId();
  const [fitTo, setFitTo] = useState("");
  const [placeMode, setPlaceMode] = useState<PlaceMode>(() => storedPlaceMode(readStoredPlace()));
  const [afterChoice, setAfterChoice] = useState<string | null>(() => {
    const raw = readStoredPlace();
    if (!raw || raw === "auto" || raw === "end" || raw.startsWith("at:")) return null;
    return raw.startsWith("after:") ? raw.slice("after:".length) : raw;
  });
  const [afterDraft, setAfterDraft] = useState<string | null>(null);
  const [atChoice, setAtChoice] = useState(() => {
    const raw = readStoredPlace();
    if (!raw?.startsWith("at:")) return 1;
    const n = Number(raw.slice(3));
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  });
  /** Empty number field: keep the last slot, do not snap the input back to 1. */
  const [atDraft, setAtDraft] = useState<string | null>(null);
  const [addPhase, setAddPhase] = useState<SetPhaseId>("open");
  const [addRole, setAddRole] = useState<TrackRole>("groove");
  const [learnNote, setLearnNote] = useState<string | null>(null);
  const [learnBusy, setLearnBusy] = useState(false);
  const setSongs = performanceTracks(draft.tracks);
  const songInSet = (id: string | null | undefined) =>
    Boolean(id && setSongs.some((track) => track.id === id));
  const afterId = songInSet(afterChoice) ? afterChoice : null;
  const slotMax = Math.max(1, setSongs.length + 1);
  const slotAt = Math.min(Math.max(1, atChoice), slotMax);
  const afterTrack = setSongs.find((track) => track.id === afterId) ?? null;
  const afterIndex = afterTrack ? setSongs.findIndex((track) => track.id === afterTrack.id) : -1;
  const afterShown =
    afterDraft ?? (afterTrack && afterIndex >= 0 ? trackPlaceLabel(afterTrack, afterIndex) : "");

  async function learnMagicFromPlaylist() {
    if (!playlistFilter || learnBusy) return;
    setLearnBusy(true);
    setLearnNote(t("crates.player.magicBusy"));
    try {
      const pool = rows.filter((row) =>
        (row.playlists ?? []).some((name) => name === playlistFilter || name.endsWith(` / ${playlistFilter}`)),
      );
      const loaded = await Promise.all(
        pool.map(async (row) => {
          const path = row.stick?.filePath;
          if (!path) return null;
          const pdbId = stickPdbId(row.stick);
          const beats = await readRememberedBeatGrid(pdbId, path).catch(() => null);
          if (!beats?.length) return null;
          const [phrases, cues] = await Promise.all([
            readRememberedPhrases(pdbId, beats, path).catch(() => null),
            readRememberedHotCues(pdbId, path).catch(() => null),
          ]);
          if (!phrases?.length || !cues?.length) return null;
          const named = toTrackCues(cues);
          return { cues: named, phrases, beats };
        }),
      );
      const samples = loaded.filter((sample): sample is NonNullable<typeof sample> => sample != null);
      const cueCount = samples.reduce((sum, sample) => sum + sample.cues.length, 0);
      const rules = learnMagicRules(samples);
      if (!rules.length) {
        setLearnNote(t("crates.player.magicLearnNone"));
        return;
      }
      setLearnedMagicRules(rules, samples.length);
      setLearnNote(t("crates.player.magicLearnDone", { songs: String(samples.length), cues: String(cueCount) }));
    } finally {
      setLearnBusy(false);
    }
  }

  function choosePlaceMode(mode: PlaceMode) {
    setPlaceMode(mode);
    if (mode === "at") setAtDraft(null);
    if (mode === "auto") rememberPlace("auto");
    else if (mode === "end") rememberPlace("end");
    else if (mode === "at") rememberPlace(`at:${slotAt}`);
    else rememberPlace(afterId ? `after:${afterId}` : "after:");
  }

  function chooseSlot(raw: string) {
    if (raw.trim() === "") {
      setAtDraft("");
      return;
    }
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    const next = Math.min(Math.max(1, Math.floor(value)), slotMax);
    setAtDraft(null);
    setAtChoice(next);
    rememberPlace(`at:${next}`);
  }

  function onAfterInput(value: string) {
    if (!value.trim()) {
      setAfterDraft("");
      setAfterChoice(null);
      rememberPlace("after:");
      return;
    }
    const match = setSongs.findIndex((track, index) => trackPlaceLabel(track, index) === value);
    if (match >= 0) {
      const id = setSongs[match].id;
      setAfterChoice(id);
      setAfterDraft(null);
      rememberPlace(`after:${id}`);
      return;
    }
    setAfterDraft(value);
  }

  function slotLine(beforeIndex: number | null, edge: "start" | "end" | "mid"): string {
    if (!setSongs.length) return t("library.add.atEnd");
    if (edge === "start") {
      return t("library.add.slotStart", { name: trackPlaceLabel(setSongs[0], 0) });
    }
    if (edge === "end") {
      const last = setSongs.length - 1;
      return t("library.add.slotEnd", { name: trackPlaceLabel(setSongs[last], last) });
    }
    const before = beforeIndex != null ? setSongs[beforeIndex] : null;
    const after = beforeIndex != null ? setSongs[beforeIndex + 1] : null;
    if (before && after && beforeIndex != null) {
      return t("library.add.slotBetween", {
        before: trackPlaceLabel(before, beforeIndex),
        after: trackPlaceLabel(after, beforeIndex + 1),
      });
    }
    if (before && beforeIndex != null) {
      return t("library.add.slotEnd", { name: trackPlaceLabel(before, beforeIndex) });
    }
    return t("library.add.afterTrack");
  }

  const slotHint =
    addRole === "safety"
      ? placeMode === "after" && afterTrack && afterIndex >= 0
        ? t("library.add.afterOnly", { name: trackPlaceLabel(afterTrack, afterIndex) })
        : ""
      : placeMode === "after" && afterTrack && afterIndex >= 0
        ? slotLine(afterIndex, afterIndex >= setSongs.length - 1 ? "end" : "mid")
        : placeMode === "at" && atDraft !== ""
          ? slotAt <= 1
            ? slotLine(null, "start")
            : slotAt > setSongs.length
              ? slotLine(null, "end")
              : slotLine(slotAt - 2, "mid")
          : "";
  const atEmpty = placeMode === "at" && addRole !== "safety" && atDraft === "";
  const placeBlocked =
    (placeMode === "after" && (afterDraft != null || !afterId)) || atEmpty;

  function addPlace(): LibraryAddPlace | null {
    if (placeMode === "auto") return { auto: true };
    if (placeMode === "end") return { afterId: null };
    if (placeMode === "at") {
      if (addRole === "safety") return { afterId: null };
      if (atDraft === "") return null;
      return { at: slotAt };
    }
    if (afterDraft == null && afterId) return { afterId };
    return null;
  }
  const [fitPageState, setFitPageState] = useState<{
    page: number;
    fitTo: string;
    query: string;
    filterKey: string;
    rows: LibraryRow[];
  }>({ page: 0, fitTo: "", query: "", filterKey: "", rows });
  const [query, setQuery] = useState("");
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [libraryToolsOpen, setLibraryToolsOpen] = useState(true);
  const libraryToolsId = useId();
  const [keyFilter, setKeyFilter] = useState("");
  const [bpmMin, setBpmMin] = useState("");
  const [bpmMax, setBpmMax] = useState("");
  const [energyMin, setEnergyMin] = useState("");
  const [energyMax, setEnergyMax] = useState("");
  const [ratingMin, setRatingMin] = useState("");
  const [colorFilter, setColorFilter] = useState("");
  const [genreFilter, setGenreFilter] = useState("");
  const [commentFilter, setCommentFilter] = useState("");
  const searchHintsId = useId();
  // The field updates immediately. Filtering and “fits after” ranking wait, so a
  // keystroke does not sort the whole stick library.
  const deferredQuery = useDeferredValue(query);
  const deferredKeyFilter = useDeferredValue(keyFilter);
  const deferredBpmMin = useDeferredValue(bpmMin);
  const deferredBpmMax = useDeferredValue(bpmMax);
  const deferredEnergyMin = useDeferredValue(energyMin);
  const deferredEnergyMax = useDeferredValue(energyMax);
  const deferredRatingMin = useDeferredValue(ratingMin);
  const deferredColor = useDeferredValue(colorFilter);
  const deferredGenre = useDeferredValue(genreFilter);
  const deferredComment = useDeferredValue(commentFilter);
  const deferredFilterKey = `${deferredKeyFilter}|${deferredBpmMin}|${deferredBpmMax}|${deferredEnergyMin}|${deferredEnergyMax}|${deferredRatingMin}|${deferredColor}|${deferredGenre}|${deferredComment}`;

  const inSet = useMemo(
    () =>
      new Set(
        draft.tracks.map((track) => `${track.artists.join(",")}|${track.name}`.toLowerCase()),
      ),
    [draft.tracks],
  );
  const playlistOptions = useMemo(() => playlistPickerLabels(rows), [rows]);
  const playlistSuggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return playlistOptions;
    return playlistOptions.filter((name) => name.toLowerCase().includes(q));
  }, [playlistOptions, query]);
  const genreOptions = useMemo(() => {
    const names = new Set<string>();
    for (const row of rows) {
      const name = row.genre?.trim();
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [rows]);
  const playlistFilter = playlistOptions.find((name) => name === query) ?? "";
  const fitReference = useMemo(
    () => draft.tracks.find((track) => track.id === fitTo) ?? null,
    [draft.tracks, fitTo],
  );
  const filteredRows = useMemo(() => {
    const trimmed = deferredQuery.trim();
    const q = trimmed.toLowerCase();
    const exactPlaylist = playlistOptions.find((name) => name === trimmed);
    let list = rows;
    if (exactPlaylist) {
      list = list.filter((row) =>
        (row.playlists ?? []).some(
          (name) => name === exactPlaylist || name.endsWith(` / ${exactPlaylist}`),
        ),
      );
    } else if (q) {
      list = list.filter(
        (row) =>
          row.title.toLowerCase().includes(q) ||
          row.artist.toLowerCase().includes(q) ||
          row.key.toLowerCase().includes(q) ||
          (row.playlists ?? []).some((name) => name.toLowerCase().includes(q)),
      );
    }
    return list.filter((row) =>
      matchesLibraryFilter(row, {
        key: deferredKeyFilter,
        bpmMin: boundOf(deferredBpmMin),
        bpmMax: boundOf(deferredBpmMax),
        energyMin: boundOf(deferredEnergyMin),
        energyMax: boundOf(deferredEnergyMax),
        ratingMin: deferredRatingMin ? Number(deferredRatingMin) : null,
        color: deferredColor === "" ? null : Number(deferredColor),
        genre: deferredGenre,
        comment: deferredComment,
      }),
    );
  }, [
    rows,
    deferredQuery,
    playlistOptions,
    deferredKeyFilter,
    deferredBpmMin,
    deferredBpmMax,
    deferredEnergyMin,
    deferredEnergyMax,
    deferredRatingMin,
    deferredColor,
    deferredGenre,
    deferredComment,
  ]);
  const fitRanked = useMemo(
    () =>
      fitReference
        ? rankFitsAfter(filteredRows, fitReference, (raw) => parseKeyValue(raw) || raw, t)
        : [],
    [filteredRows, fitReference, t],
  );
  const browseLibrary = filteredRows.slice(0, LIBRARY_BROWSE_CAP);
  const matchPageCount = Math.max(1, Math.ceil(fitRanked.length / FIT_PAGE_SIZE));
  const fitPage =
    fitPageState.fitTo === fitTo &&
    fitPageState.query === deferredQuery &&
    fitPageState.filterKey === deferredFilterKey &&
    fitPageState.rows === rows
      ? fitPageState.page
      : 0;
  const safeFitPage = fitReference ? Math.min(fitPage, matchPageCount - 1) : 0;
  const matchLibrary = fitReference
    ? fitRanked.slice(safeFitPage * FIT_PAGE_SIZE, safeFitPage * FIT_PAGE_SIZE + FIT_PAGE_SIZE)
    : [];
  const canShowMoreMatches = Boolean(fitReference) && fitRanked.length > FIT_PAGE_SIZE;
  const stickFilesEpoch = useSyncExternalStore(
    subscribeStickFiles,
    getStickFilesEpoch,
    () => 0,
  );
  const stickHandleEpoch = useSyncExternalStore(
    subscribeStickHandle,
    getStickHandleEpoch,
    () => 0,
  );
  const artworkKey = [...browseLibrary, ...matchLibrary.map((item) => item.row)]
    .map((row) => row.stick?.artworkPath?.trim() || "")
    .filter(Boolean)
    .join("\0");
  useEffect(() => {
    if (!artworkKey) return;
    void rememberLibraryArtwork(artworkKey.split("\0"));
  }, [artworkKey, stickFilesEpoch, stickHandleEpoch]);
  useEffect(() => {
    if (!suggestOpen) return;
    document
      .getElementById(`${searchHintsId}-opt-${suggestIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [suggestOpen, suggestIndex, searchHintsId]);

  function playLibraryRow(row: LibraryRow, timeMs?: number) {
    if (!onPlayTrack) return;
    if (timeMs != null) queuePreviewSeekMs(timeMs);
    onPlayTrack(libraryTrackToSetTrack(row, addPhase, addRole, t));
  }

  if (rows.length === 0) return null;

  return (
    <div className="library-panel">
      <div className="library-browser builder-card">
        <div
          className={
            "library-browser-head" + (libraryToolsOpen ? "" : " is-tools-collapsed")
          }
        >
          <h3 className="library-browser-title">
            <button
              type="button"
              className="library-tools-toggle"
              aria-expanded={libraryToolsOpen}
              aria-controls={libraryToolsId}
              onClick={() => setLibraryToolsOpen((open) => !open)}
            >
              <span className="library-browser-heading">{t("library.browser.title")}</span>
              <span className="library-browser-meta">{trackCount(rows.length, t)}</span>
            </button>
          </h3>
          <div className="library-browser-toolbar" id={libraryToolsId}>
            <Tip
              text={t("library.browser.searchTip")}
              className="library-search-field"
              quiet={suggestOpen}
            >
              <input
                value={query}
                role="combobox"
                aria-expanded={suggestOpen && playlistSuggestions.length > 0}
                aria-controls={searchHintsId}
                aria-autocomplete="list"
                aria-activedescendant={
                  suggestOpen && playlistSuggestions[suggestIndex]
                    ? `${searchHintsId}-opt-${suggestIndex}`
                    : undefined
                }
                onFocus={() => {
                  setSuggestIndex(0);
                  setSuggestOpen(true);
                }}
                onBlur={() => setSuggestOpen(false)}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSuggestIndex(0);
                  setSuggestOpen(true);
                }}
                onKeyDown={(event) => {
                  if (playlistSuggestions.length === 0) return;
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    setSuggestOpen(true);
                    setSuggestIndex((index) =>
                      Math.min(playlistSuggestions.length - 1, suggestOpen ? index + 1 : 0),
                    );
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    setSuggestOpen(true);
                    setSuggestIndex((index) => Math.max(0, index - 1));
                  } else if (event.key === "Enter" && suggestOpen) {
                    event.preventDefault();
                    const name = playlistSuggestions[suggestIndex];
                    if (name) {
                      setQuery(name);
                      setSuggestOpen(false);
                    }
                  } else if (event.key === "Escape") {
                    setSuggestOpen(false);
                  }
                }}
                placeholder={t("library.browser.searchPlaceholder")}
                aria-label={t("library.browser.searchAria")}
              />
            </Tip>
            {suggestOpen && playlistSuggestions.length > 0 ? (
              <ul
                className="library-suggest"
                id={searchHintsId}
                role="listbox"
                onMouseDown={(event) => event.preventDefault()}
              >
                {playlistSuggestions.map((name, index) => (
                  <li key={name} role="presentation">
                    <button
                      type="button"
                      id={`${searchHintsId}-opt-${index}`}
                      role="option"
                      aria-selected={index === suggestIndex}
                      className={index === suggestIndex ? "is-active" : undefined}
                      onMouseEnter={() => setSuggestIndex(index)}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        setQuery(name);
                        setSuggestOpen(false);
                      }}
                    >
                      {name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="library-refine">
            {playlistOptions.length > 0 ? (
              <Tip text={t("library.browser.playlistPickTip")}>
                <label className="library-playlist-pick">
                  <span className="sr-only">{t("library.browser.playlistPick")}</span>
                  <select
                    value={playlistFilter}
                    aria-label={t("library.browser.playlistPickAria")}
                    onChange={(event) => setQuery(event.target.value)}
                  >
                    <option value="">{t("library.browser.playlistPickAll")}</option>
                    {playlistOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </Tip>
            ) : null}
            {playlistFilter ? (
              <Tip text={t("crates.player.magicLearnTip")} disabled={learnBusy}>
                <button type="button" className="btn ghost" disabled={learnBusy} onClick={() => void learnMagicFromPlaylist()}>
                  {t("crates.player.magicLearn")}
                </button>
              </Tip>
            ) : null}
            {learnNote ? <p className="library-learn-note">{learnNote}</p> : null}
            {onAddTrack ? (
              <label className="library-add-fit" title={t("library.add.fitsTip")}>
                {t("library.add.fits")}
                <select value={fitTo} onChange={(event) => setFitTo(event.target.value)}>
                  <option value="">{t("library.add.allTracks")}</option>
                  {performanceTracks(draft.tracks).map((track, index) => (
                    <option key={track.id} value={track.id}>
                      {index + 1}. {track.name} ({track.keyCamelot || "—"} · {track.bpm || "—"}
                      {track.energyLevel != null ? ` · E${track.energyLevel}` : ""})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              {t("library.filter.key")}
              <select
                value={keyFilter}
                onChange={(event) => setKeyFilter(event.target.value)}
              >
                <option value="">{t("library.filter.keyAny")}</option>
                {CAMELOT_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("library.filter.bpmFrom")}
              <input
                inputMode="decimal"
                value={bpmMin}
                onChange={(event) => setBpmMin(event.target.value)}
              />
            </label>
            <label>
              {t("library.filter.bpmTo")}
              <input
                inputMode="decimal"
                value={bpmMax}
                onChange={(event) => setBpmMax(event.target.value)}
              />
            </label>
            <label>
              {t("library.filter.energyFrom")}
              <select
                value={energyMin}
                onChange={(event) => setEnergyMin(event.target.value)}
              >
                <option value="">{t("library.filter.energyAny")}</option>
                {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("library.filter.energyTo")}
              <select
                value={energyMax}
                onChange={(event) => setEnergyMax(event.target.value)}
              >
                <option value="">{t("library.filter.energyAny")}</option>
                {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label className="library-rating">
              {t("library.filter.stars")}
              <select
                value={ratingMin}
                onChange={(event) => setRatingMin(event.target.value)}
              >
                <option value="">{t("library.filter.starsAny")}</option>
                <option value="1">1+</option>
                <option value="2">2+</option>
                <option value="3">3+</option>
                <option value="4">4+</option>
                <option value="5">5</option>
              </select>
            </label>
            <label className="library-color">
              {t("library.filter.color")}
              <select
                value={colorFilter}
                onChange={(event) => setColorFilter(event.target.value)}
              >
                <option value="">{t("library.filter.colorAny")}</option>
                <option value="0">{t("library.filter.colorNone")}</option>
                {TRACK_COLORS.map((color) => (
                  <option key={color.id} value={String(color.id)}>
                    {t(color.key)}
                  </option>
                ))}
              </select>
            </label>
            <label className="library-genre">
              {t("library.filter.genre")}
              <select
                value={genreFilter}
                onChange={(event) => setGenreFilter(event.target.value)}
              >
                <option value="">{t("library.filter.genreAny")}</option>
                {genreOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="library-comment">
              {t("library.filter.comment")}
              <input
                value={commentFilter}
                onChange={(event) => setCommentFilter(event.target.value)}
              />
            </label>
          </div>
          {onAddTrack ? (
          <div className="library-add-bar">
            <div className="library-add-group">
            <span>{t("library.add.title")}</span>
            <label>
              {t("library.add.phase")}
              <select
                value={addPhase}
                onChange={(event) => setAddPhase(event.target.value as SetPhaseId)}
              >
                {PHASES.map((phase) => (
                  <option key={phase.id} value={phase.id}>
                    {phaseLabel(t, phase.id)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("library.add.role")}
              <select
                value={addRole}
                onChange={(event) => {
                  const role = event.target.value as TrackRole;
                  setAddRole(role);
                  if (role === "safety" && placeMode === "at") choosePlaceMode("end");
                }}
              >
                {TRACK_ROLES.map((role) => (
                  <option key={role.id} value={role.id}>
                    {roleLabel(t, role.id)}
                  </option>
                ))}
              </select>
            </label>
            <label className="library-add-place">
              {t("library.add.where")}
              <select
                value={placeMode}
                aria-label={t("library.add.where")}
                title={t("library.add.whereTip")}
                onChange={(event) => choosePlaceMode(event.target.value as PlaceMode)}
              >
                <option value="auto">{t("library.add.auto")}</option>
                <option value="after">{t("library.add.afterTrack")}</option>
                <option
                  value="at"
                  disabled={addRole === "safety"}
                  title={addRole === "safety" ? t("library.add.atDisabledAlt") : undefined}
                >
                  {t("library.add.atPosition")}
                </option>
                <option value="end">{t("library.add.atEnd")}</option>
              </select>
            </label>
            {placeMode === "after" ? (
              <label className="library-add-anchor">
                <span className="library-add-slot" title={slotHint || t("library.add.afterTrack")}>
                  {slotHint || t("library.add.afterTrack")}
                </span>
                <input
                  type="text"
                  value={afterShown}
                  list={placeListId}
                  placeholder={t("library.add.searchTrack")}
                  aria-label={t("library.add.afterSong")}
                  onChange={(event) => onAfterInput(event.target.value)}
                />
                <datalist id={placeListId}>
                  {setSongs.map((track, index) => (
                    <option key={track.id} value={trackPlaceLabel(track, index)} />
                  ))}
                </datalist>
              </label>
            ) : null}
            {placeMode === "at" && addRole !== "safety" ? (
              <label className="library-add-position">
                <span className="library-add-slot" title={slotHint || t("library.add.position")}>
                  {slotHint || t("library.add.position")}
                </span>
                <input
                  type="number"
                  min={1}
                  max={slotMax}
                  step={1}
                  value={atDraft ?? String(slotAt)}
                  aria-label={t("library.add.positionAria", { max: String(slotMax) })}
                  onChange={(event) => chooseSlot(event.target.value)}
                />
              </label>
            ) : null}
            </div>
          </div>
          ) : null}
        </div>
        <div className={fitReference ? "library-work is-split" : "library-work"}>
        <ul className="library-list">
          {browseLibrary.map((row, index) => {
            const already = inSet.has(`${row.artist || "Unknown"}|${row.title}`.toLowerCase());
            const canPlay =
              Boolean(onPlayTrack) && Boolean(row.stick?.filePath) && stickFileCount() > 0;
            const playing = playingId === libraryRowTrackId(row);
            const keyTone = camelotColor(row.key);
            return (
              <li
                key={`${row.artist}-${row.title}-${index}`}
                className={playing ? "is-selected" : undefined}
              >
                {onPlayTrack ? (
                  <button
                    type="button"
                    className={playing ? "lib-play is-playing" : "lib-play"}
                    disabled={!canPlay}
                    aria-label={
                      playing
                        ? t("crates.player.pause")
                        : t("library.row.playAria", { title: row.title })
                    }
                    title={
                      playing
                        ? t("crates.player.pause")
                        : canPlay
                          ? t("library.row.play")
                          : t("library.row.playDisabled")
                    }
                    onClick={() => playLibraryRow(row)}
                  >
                    {playing ? "❚❚" : "▶"}
                  </button>
                ) : null}
                <LibraryRowCover artworkPath={row.stick?.artworkPath} />
                <span className="library-row-index">{index + 1}</span>
                <div className="library-row-copy">
                  <strong>{row.title}</strong>
                  {row.color != null && row.color >= 1 && row.color <= 8 ? (
                    <span
                      className="library-row-color"
                      role="img"
                      aria-label={t(TRACK_COLORS[row.color - 1].key)}
                      style={{ background: REKORDBOX_COLOR_HEX[row.color] }}
                    />
                  ) : null}
                  {row.rating != null && row.rating > 0 ? (
                    <span
                      className="library-row-stars"
                      role="img"
                      aria-label={t("library.row.stars", { n: row.rating })}
                    >
                      {"★".repeat(Math.min(5, row.rating))}
                    </span>
                  ) : null}
                  <span>{row.artist || t("common.unknown")}</span>
                </div>
                <span className="library-row-time">{formatRowTime(row.stick?.durationMs ?? 0)}</span>
                <span className="library-row-bpm">{row.bpm || "—"}</span>
                <span
                  className="library-row-key"
                  style={keyTone ? { color: keyTone.solid } : undefined}
                >
                  {row.key || "—"}
                </span>
                <LibraryRowStructure
                  row={row}
                  onJump={canPlay ? (timeMs) => playLibraryRow(row, timeMs) : undefined}
                />
                {onAddTrack ? (
                  <button
                    type="button"
                    className="btn ghost lib-add"
                    disabled={already || placeBlocked}
                    title={
                      already
                        ? undefined
                        : atEmpty
                          ? t("library.add.needPosition")
                          : placeBlocked
                            ? t("library.add.needTrack")
                            : undefined
                    }
                    onClick={() => {
                      const place = addPlace();
                      if (!place) return;
                      onAddTrack(libraryTrackToSetTrack(row, addPhase, addRole, t), place);
                    }}
                  >
                    {already ? t("library.row.inSet") : t("library.row.add")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
        {fitReference ? (
          <aside className="library-match">
            <header>
              <strong>{t("library.match.title")}</strong>
              <span>
                {t("library.match.reference", {
                  name: fitReference.name,
                  bpm: fitReference.bpm || "—",
                  key: fitReference.keyCamelot || "—",
                })}
              </span>
            </header>
            {matchLibrary.length === 0 ? (
              <p>{t("library.match.empty")}</p>
            ) : (
              <ul className="library-match-list">
                {matchLibrary.map((item) => {
                  const row = item.row;
                  const already = inSet.has(`${row.artist || "Unknown"}|${row.title}`.toLowerCase());
                  const canPlay =
                    Boolean(onPlayTrack) && Boolean(row.stick?.filePath) && stickFileCount() > 0;
                  return (
                    <li key={`${row.artist}-${row.title}-match`}>
                      <strong>{row.title}</strong>
                      <em>
                        {row.key || "—"}
                        {row.bpm ? ` · ${row.bpm}` : ""}
                      </em>
                      <span>{row.artist || t("common.unknown")}</span>
                      {item.text ? <span>{item.text}</span> : null}
                      <div className="library-match-actions">
                        {onPlayTrack ? (
                          <button
                            type="button"
                            className="lib-play"
                            disabled={!canPlay}
                            aria-label={t("library.row.playAria", { title: row.title })}
                            onClick={() => playLibraryRow(row)}
                          >
                            ▶
                          </button>
                        ) : null}
                        {onAddTrack ? (
                          <button
                            type="button"
                            className="btn ghost lib-add"
                            disabled={already || placeBlocked}
                            onClick={() => {
                              const place = addPlace();
                              if (!place) return;
                              onAddTrack(libraryTrackToSetTrack(row, addPhase, addRole, t), place);
                            }}
                          >
                            {already ? t("library.row.inSet") : t("library.row.add")}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {fitRanked.length > 0 ? (
              <div className="library-more">
                {canShowMoreMatches ? (
                  <Tip text={t("library.add.moreMatchesTip")}>
                    <button
                      type="button"
                      className="btn ghost library-more-btn"
                      aria-label={t("library.add.moreMatchesAria", {
                        page: safeFitPage + 1,
                        pages: matchPageCount,
                      })}
                      onClick={() =>
                        setFitPageState({
                          page: (safeFitPage + 1) % matchPageCount,
                          fitTo,
                          query: deferredQuery,
                          filterKey: deferredFilterKey,
                          rows,
                        })
                      }
                    >
                      <span className="library-more-icon" aria-hidden="true">
                        ↻
                      </span>
                      {t("library.add.moreMatches")}
                    </button>
                  </Tip>
                ) : null}
                <span className="library-more-count">
                  {t("library.add.matchCount", {
                    shown: matchLibrary.length,
                    total: fitRanked.length,
                  })}
                </span>
              </div>
            ) : null}
          </aside>
        ) : null}
        </div>
      </div>
    </div>
  );
}

export function LibraryPanel({
  draft,
  onApply,
  rows: libraryRows,
  onRows: setLibraryRows,
  onStickSets,
  chooseStick: chooseStickRef,
  reconnectStick: reconnectStickRef,
  onStickStatus,
  onSyncStick,
}: Props) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [libraryCount, setLibraryCount] = useState<number | null>(null);
  const [tidalNote, setTidalNote] = useState<string | null>(null);
  const [tidalConfigured, setTidalConfigured] = useState<boolean | null>(null);
  const [source, setSource] = useState<SourceTab>("rekordbox");
  const [collectionSets, setCollectionSets] = useState<RekordboxStickSet[] | null>(null);
  const collectionInput = useRef<HTMLInputElement>(null);
  const stickChoose = useRef<(() => void) | null>(null);
  const stickReconnect = useRef<(() => Promise<boolean>) | null>(null);
  const pendingChoose = useRef(false);
  const pendingReconnect = useRef(false);
  const pendingReconnectResolve = useRef<((ok: boolean) => void) | null>(null);

  useEffect(() => {
    if (!chooseStickRef) return;
    chooseStickRef.current = () => {
      if (stickChoose.current) {
        setSource("rekordbox");
        stickChoose.current();
        return;
      }
      pendingChoose.current = true;
      setSource("rekordbox");
    };
    return () => {
      chooseStickRef.current = null;
    };
  }, [chooseStickRef]);

  useEffect(() => {
    if (!reconnectStickRef) return;
    reconnectStickRef.current = () => {
      if (stickReconnect.current) {
        setSource("rekordbox");
        return stickReconnect.current();
      }
      pendingReconnect.current = true;
      setSource("rekordbox");
      return new Promise<boolean>((resolve) => {
        pendingReconnectResolve.current = resolve;
      });
    };
    return () => {
      reconnectStickRef.current = null;
    };
  }, [reconnectStickRef]);

  useEffect(() => {
    if (source !== "rekordbox" || !pendingChoose.current) return;
    const run = stickChoose.current;
    if (!run) return;
    pendingChoose.current = false;
    run();
  }, [source]);

  useEffect(() => {
    if (source !== "rekordbox" || !pendingReconnect.current) return;
    const run = stickReconnect.current;
    if (!run) return;
    pendingReconnect.current = false;
    const resolve = pendingReconnectResolve.current;
    pendingReconnectResolve.current = null;
    void run().then((ok) => resolve?.(ok));
  }, [source]);

  const keyStats = useMemo(() => {
    const main = performanceTracks(draft.tracks);
    const keyed = main.filter((track) => track.keyCamelot).length;
    const total = main.length;
    const share = total ? Math.round((keyed / total) * 100) : 0;
    return { keyed, total, share };
  }, [draft.tracks]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/enrich/tidal")
      .then((response) => response.json())
      .then((data: { configured?: boolean }) => {
        if (!cancelled) setTidalConfigured(Boolean(data.configured));
      })
      .catch(() => {
        if (!cancelled) setTidalConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function applyText(sourceText: string) {
    const result = applyKeyImport(draft, sourceText);
    if (!result.rows) {
      onApply(draft, t("library.import.noKeys"));
      return;
    }
    onApply(
      result.draft,
      [
        t("library.import.matched", { matched: result.matched, rows: result.rows }),
        result.unmatched ? t("library.import.unmatched", { count: result.unmatched }) : "",
        result.samples[0]
          ? t("library.import.sample", {
              track: result.samples[0].track,
              key: result.samples[0].key,
            })
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }

  async function onRekordboxFile(file: File | null) {
    if (!file) return;
    setBusy(true);
    try {
      if (/\.xml$/i.test(file.name)) {
        const text = await file.text();
        const collection = parseRekordboxCollectionXml(text);
        setCollectionSets(collection.sets);
        if (collection.library.length) {
          onStickSets?.(collection.sets);
          const rows = stickLibraryRows(collection.library, collection.sets);
          setLibraryCount(collection.library.length);
          setLibraryRows(rows);
          void grantLocalLibrary(
            collection.library.flatMap((track) => [track.filePath, track.artworkPath ?? ""]),
          );
          const keyRows: KeyImportRow[] = collection.library.map((track) => ({
            artist: track.artist,
            title: track.title,
            keyRaw: track.keyRaw,
            keyCamelot: parseKeyValue(track.keyCamelot || track.keyRaw),
            bpm: track.bpm,
            energyLevel: track.energyLevel,
          }));
          const result = applyKeyImportRows(draft, keyRows);
          onApply(
            result.draft,
            t("library.collection.loaded", {
              tracks: collection.library.length,
              playlists: collection.sets.length,
            }),
          );
          return;
        }
      }
      const parsed = await enqueueWork(
        async () => parseRekordboxFile(file, t),
        {
          operation: "collection-import",
          key: `${file.name}:${file.size}:${file.lastModified}`,
          label: t("builder.work.collectionImport"),
          target: file.name,
        },
      );
      const rows: LibraryRow[] = parsed.rows.map((row) => ({
        artist: row.artist,
        title: row.title,
        key: row.keyCamelot || row.keyRaw,
        bpm: row.bpm,
        energy: row.energyLevel,
      }));
      setLibraryCount(parsed.trackCount);
      setLibraryRows(rows);
      const result = applyKeyImportRows(draft, parsed.rows);
      onApply(
        result.draft,
        t("library.import.rekordbox", {
          source: parsed.source.toUpperCase(),
          tracks: trackCount(parsed.trackCount, t),
          matched: result.matched,
        }) + (parsed.warning ? ` · ${parsed.warning}` : ""),
      );
    } catch (error) {
      onApply(draft, errorText(error, t, "library.import.rekordboxFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function tryTidalEnrich() {
    const tracks = performanceTracks(draft.tracks).slice(0, 40);
    if (!tracks.length) {
      setTidalNote(t("library.tidal.needSet"));
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/enrich/tidal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tracks: tracks.map((track) => ({
            id: track.id,
            name: track.name,
            artists: track.artists,
          })),
        }),
      });
      const data = (await response.json()) as {
        available?: boolean;
        message?: string;
        enrichments?: Array<{
          spotifyId: string;
          keyCamelot: string;
          bpm: string;
        }>;
      };

      const enrichments = data.enrichments ?? [];
      if (!data.available || enrichments.length === 0) {
        const message = data.message || t("library.tidal.unavailable");
        setTidalNote(message);
        onApply(draft, message);
        return;
      }

      const byId = new Map(
        enrichments.map((item) => [item.spotifyId, item] as const),
      );
      const nextTracks = draft.tracks.map((track) => {
        const hit = byId.get(track.id);
        if (!hit) return track;
        return {
          ...track,
          keyCamelot: hit.keyCamelot || track.keyCamelot,
          bpm: hit.bpm || track.bpm,
        };
      });
      const message =
        data.message || t("library.tidal.applied", { count: enrichments.length });
      setTidalNote(message);
      onApply({ ...draft, tracks: nextTracks }, message);
    } catch {
      const message = t("library.tidal.failed");
      setTidalNote(message);
      onApply(draft, message);
    } finally {
      setBusy(false);
    }
  }

  function rematchFromLibrary() {
    const result = applyKeyImportRows(draft, toImportRows(libraryRows));
    onApply(
      result.draft,
      t("library.rewrite.done", {
        matched: result.matched,
        total: trackCount(draft.tracks.length, t),
      }),
    );
  }

  const statusLabel =
    keyStats.total === 0
      ? t("library.status.noSet")
      : keyStats.share === 0
        ? t("library.status.noKeys")
        : keyStats.share < 100
          ? t("library.status.partial", { keyed: keyStats.keyed, total: keyStats.total })
          : t("library.status.complete");

  const sources: { id: SourceTab; label: string; note: string }[] = [
    {
      id: "rekordbox",
      label: "rekordbox",
      note: t("library.sources.rekordboxNote"),
    },
    {
      // The tab note says what Tidal does; whether credentials exist is said once, in the pane.
      id: "tidal",
      label: "Tidal",
      note: t("library.sources.tidalNote"),
    },
    {
      id: "csv",
      label: "CSV",
      note: t("library.sources.csvNote"),
    },
  ];

  return (
    <section className="library-panel builder-section-stack" aria-label={t("library.panel.aria")}>
      <div className="panel-head library-head">
        <h2>{t("library.panel.title")}</h2>
      </div>

      {libraryRows.length === 0 ? (
        <StickReloadBanner
          draft={draft}
          onLoaded={(rows, sets) => {
            setLibraryRows(rows);
            onStickSets?.(sets);
          }}
        />
      ) : null}

      <div className="library-source-nav">
        <div className="seg crate-service-seg" role="tablist" aria-label={t("library.sources.aria")}>
          {sources.map((item, index) => (
            <Tip
              key={item.id}
              text={item.note}
              end={index === sources.length - 1}
            >
              <button
                type="button"
                role="tab"
                aria-selected={source === item.id}
                className={source === item.id ? "seg-item active" : "seg-item"}
                onClick={() => setSource(item.id)}
              >
                {item.label}
              </button>
            </Tip>
          ))}
        </div>
        <p className="library-source-status builder-status" aria-label={t("library.coverage.aria")}>
          {statusLabel}
        </p>
        <Tip text={t("library.browser.rewriteTip")} end>
          <button
            type="button"
            className="btn ghost"
            onClick={rematchFromLibrary}
            disabled={draft.tracks.length === 0 || libraryRows.length === 0}
          >
            {t("library.browser.rewrite")}
          </button>
        </Tip>
      </div>
      {source === "rekordbox" ? (
        <RekordboxStick
          busy={busy}
          onIndexed={(rows) => {
            setLibraryRows(rows);
            setLibraryCount(rows.length);
          }}
          onSets={onStickSets}
          onStickStatus={onStickStatus}
          chooseStick={stickChoose}
          reconnectStick={stickReconnect}
          collectionSets={collectionSets}
          onSyncStick={onSyncStick}
          onLoadCollection={() => {
            setSource("rekordbox");
            collectionInput.current?.click();
          }}
        />
      ) : (
        <div className="library-source-pane builder-card" role="tabpanel">
          {source === "tidal" ? (
          <div className="library-pane-grid">
            <div>
              <h3>{t("library.tidal.title")}</h3>
              <p>
                {rich(t("library.tidal.body"), { isrc: <strong>ISRC</strong> })}
              </p>
              <p className="library-path">
                {tidalConfigured
                  ? t("library.tidal.configured")
                  : t("library.tidal.missing")}
              </p>
              {tidalNote ? (
                <p className="library-inline-status">{tidalNote}</p>
              ) : null}
            </div>
            <div className="stick-actions">
              <button
                type="button"
                className={"btn" + (busy ? " is-busy" : "")}
                disabled={
                  busy || draft.tracks.length === 0 || tidalConfigured === false
                }
                onClick={() => void tryTidalEnrich()}
              >
                {busy ? t("library.loading") : t("library.tidal.fetch")}
              </button>
            </div>
          </div>
          ) : null}

          {source === "csv" ? (
          <div className="library-csv-pane">
            <div>
              <h3>{t("library.csv.title")}</h3>
              <p>
                {rich(t("library.csv.body"), {
                  camelot: <strong>8A</strong>,
                  minor: <strong>Am</strong>,
                  major: <strong>C</strong>,
                })}
              </p>
            </div>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={5}
              placeholder={"Artist,Title,Key,BPM\n…"}
              aria-label={t("library.csv.aria")}
            />
            {/* Actions sit under the field they act on; the primary one first. */}
            <div className="stick-actions">
              <button
                type="button"
                className="btn"
                disabled={!text.trim() || draft.tracks.length === 0}
                title={draft.tracks.length === 0 ? t("library.status.noSet") : undefined}
                onClick={() => applyText(text)}
              >
                {t("library.csv.match")}
              </button>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setText(EXAMPLE)}
              >
                {t("library.csv.example")}
              </button>
            </div>
          </div>
          ) : null}
        </div>
      )}

      {source === "rekordbox" ? (
        <details className="explain-fold nested library-collection-fold">
          <summary>
            <span>
              {t("library.collection.title")}
              {libraryCount != null
                ? ` · ${t("library.collection.indexed", { count: libraryCount })}`
                : ""}
            </span>
            <em className="fold-toggle" />
          </summary>
          <div className="explain-body">
            <p>{t("library.collection.body")}</p>
            <p className="library-path">
              {rich(t("library.collection.path"), {
                item: <strong>Export Collection in XML…</strong>,
              })}
            </p>
            <div className="stick-actions">
              <label className={"btn" + (busy ? " is-busy" : "")}>
                {busy ? t("library.loading") : t("library.collection.load")}
                <input
                  ref={collectionInput}
                  type="file"
                  accept=".xml,.db,.sqlite,.csv,.txt,.tsv"
                  hidden
                  disabled={busy}
                  onChange={(event) => {
                    void onRekordboxFile(event.target.files?.[0] ?? null);
                    event.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        </details>
      ) : null}
    </section>
  );
}
