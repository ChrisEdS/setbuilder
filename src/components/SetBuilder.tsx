"use client";

import { LanguageSwitch } from "@/components/LanguageSwitch";
import {
  Id3GenreField,
  ID3_COLORS,
  ID3_GENRE_CATALOG,
  ID3_GENRE_CHIPS,
} from "@/components/Id3GenreField";
import { MixJoinLine } from "@/components/MixJoinLine";
import {
  createTranslate,
  errorText,
  LocalizedError,
  localizeWhy,
  phaseHint,
  phaseLabel,
  roleHint,
  roleLabel,
  slotHint,
  slotLabel,
  transitionHint,
  transitionLabel,
  type MessageKey,
} from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { ConnectionSetup } from "@/components/ConnectionSetup";
import { FieldNoticeView, type FieldNotice } from "@/components/FieldNotice";
import { Hint, Tip } from "@/components/Hint";
import { EnergyPath } from "@/components/EnergyPath";
import { HarmonicPath } from "@/components/HarmonicPath";
import { LibraryBrowser, LibraryPanel, type LibraryAddPlace } from "@/components/LibraryPanel";
import { StickSetList, type StickStatusSlice } from "@/components/RekordboxStick";
import { GigReadyDialog } from "@/components/GigReadyDialog";
import { PlaylistDeleteDialog } from "@/components/PlaylistDeleteDialog";
import { PlaylistLoadDialog } from "@/components/PlaylistLoadDialog";
import { ResetSetDialog } from "@/components/ResetSetDialog";
import { ReshuffleConfirmDialog } from "@/components/ReshuffleConfirmDialog";
import {
  isStickLostDialogHidden,
  StickDisconnectDialog,
} from "@/components/StickDisconnectDialog";
import { AppUpdateCard } from "@/components/AppUpdateCard";
import { OverlapField } from "@/components/OverlapField";
import { PreviewPlayer } from "@/components/PreviewPlayer";
import { playableQueue, playerNeighbors } from "@/lib/player-queue";
import {
  getPreviewTransportSnapshot,
  requestPreviewPause,
  requestPreviewResume,
  subscribePreviewTransport,
} from "@/lib/preview-transport";
import { scrollPlayingSetRow, watchPlayingRowClearance } from "@/lib/scroll-playing-row";
import { PlaceInSetMenu } from "@/components/PlaceInSetMenu";
import { ReplaceMenu } from "@/components/ReplaceMenu";
import { SetGuideDrawer } from "@/components/SetGuideDrawer";
import { SetRowIconsDrawer } from "@/components/SetRowIconsDrawer";
import { clearBodyScrollLock } from "@/lib/ui-scroll-lock";
import type { LibraryRow } from "@/components/LibraryPanel";
import {
  draftWithPlaylistPool,
  historyPoolCount,
  libraryTrackToSetTrack,
  mediaPathsForDraft,
  playlistPoolForDraft,
  readRekordboxStick,
  rehydrateStickCovers,
  reshufflePoolForDraft,
  setTrackImageUrl,
  stickCoversByFile,
  sourcePoolFromStickLibrary,
  stickLibraryPoolCount,
  stickLibraryRows,
  stickSetEnergyTargets,
  type RekordboxStickSet,
  type StickTrack,
} from "@/lib/rekordbox-stick";
import { preloadStickAnalysisIndex } from "@/lib/stick-cues";
import {
  getStickHandleEpoch,
  hydrateStickMedia,
  isStickEjecting,
  loadPersistedStickHandle,
  pickAndRememberStick,
  readStickFromHandle,
  stickPermission,
  subscribeStickHandle,
  type PersistableDir,
} from "@/lib/stick-session";
import { desktopVolumeName, savedVolumeHandle, saveVolumeName } from "@/lib/stick-volume-client";
import { probeStickAlive } from "@/lib/stick-alive";
import {
  getStickFilesEpoch,
  rememberStickFiles,
  stickFileCount,
  stickFileAvailableForGig,
  subscribeStickFiles,
} from "@/lib/stick-audio";
import { isSafeVolumeName } from "@/lib/stick-volumes";
import {
  applyCoverUrls,
  applyEnergyLevels,
  applyMeasuredEnergy,
  applyMeasuredEnergyToStickSets,
  ensureStickWriteAccess,
  energyTagFromFile,
  missingCoversFromFiles,
  missingEnergyFromFiles,
  missingStickEnergyFromFiles,
  preserveKnownEnergy,
  taggedEnergyFromLevels,
  isWritableMp3,
  resolveTrackAudio,
  writeVerifiedStickFileBytes,
  type StickTrackFile,
} from "@/lib/stick-file";
import {
  energyScanFailure,
  energyWriteReason,
  tagWriteStatus,
} from "@/lib/stick-write-error";
import { analyzeFileEnergy } from "@/lib/openkey/client";
import {
  enqueueWork,
  getWorkQueueSnapshot,
  isRunningWorkCancelled,
  isWorkCancelled,
  yieldToUi,
  type WorkJob,
} from "@/lib/work-queue";
import { useLiveWorkQueue, workQueueStatus } from "@/lib/work-queue-react";
import { applyPlaylistLoad, undoPlaylistLoad } from "@/lib/playlist-load";
import { stackedSetUndoBanners } from "@/lib/set-undo";
import {
  applyCuePresenceToStickSets,
  hasKnownCues,
  preserveKnownCues,
  readPlaylistCueScan,
  scanPlaylistMagic,
  stickPlaylistMagicIo,
  stickCuesFullyKnown,
  stickTracksForMagic,
  tracksForPlaylistMagicWrite,
  uniqueStickCueTracks,
  unreadStickTracksForCues,
  writePlaylistMagic,
  type CueScan,
  type PlaylistMagicPass,
  type PlaylistMagicWrite,
} from "@/lib/playlist-magic-cues";
import { applyEnergyToken, id3CommentDraft, writeEnergy, writeTags } from "@/lib/openkey/writeEnergy";
import {
  applyPersistedCueCache,
  applyPersistedEnergyCache,
  persistFinishedCueScans,
  scanStickCuesWithCache,
  persistFinishedEnergyScans,
  refreshEnergyCacheAfterWrite,
} from "@/lib/scan-cache-hydrate";
import { uniqueIncomingDraftTracks } from "@/lib/draft-codec";
import { ActionIcon } from "@/components/ActionIcon";
import { SourceBadge } from "@/components/SourceBadge";
import { TrackArt } from "@/components/TrackArt";
import { bestPhaseFor } from "@/lib/plan-b";
import { EnergyScanQueue } from "@/components/EnergyScanQueue";
import {
  SetEnergyMenu,
  SetMatchLinksButton,
  SetMenus,
  SetReshuffleMenu,
  SetSortMenu,
  SetTools,
  TrackEnergyMenu,
  type PoolOffer,
  type ReshuffleSource,
} from "@/components/SetTakeaway";
import { StickWriteDialog } from "@/components/StickWriteDialog";
import {
  deletePlaylistFromStick,
  restoreBackup,
  restoreLatestBackup,
  stickPlaylistKey,
} from "@/lib/rekordbox-stick-write";
import { RoleCrates } from "@/components/RoleCrates";
import {
  boothFileName,
  buildM3u,
  downloadText,
} from "@/lib/export-booth";
import { buildRekordboxXmlChecked } from "@/lib/rekordbox-xml-validate";
import { openSetPdfExport } from "@/lib/export-pdf";
import { pickStreamingMatch } from "@/lib/match-link";
import { autoInsertAfter, swapIntoSlot } from "@/lib/replace-track";
import { CAMELOT_CODES, camelotMusicalLabel, parseBpm, trackDetailsSummary } from "@/lib/harmonic";
import { REKORDBOX_COLOR_HEX } from "@/lib/rekordbox-pdb";
import {
  alternativesPulledIntoPerformance,
  distributeRoles,
  fillWithBestMatches,
  fitToSlot,
  reorderDraft,
  reshuffleDraftFromPool,
  undoFitSnapshot,
  undoTrimToSlot,
  type TrimUndoSnapshot,
} from "@/lib/extract-set";
import {
  applySetAnchors,
  clearCloser,
  clearOpener,
  deleteTrackFromSet,
  pinCloser,
  pinOpener,
  normalizeExcludedIds,
  normalizeKeptIds,
  normalizeUnsortedIds,
  placeInPerformance,
  restoreExcludedTrack,
  toggleExclude,
  toggleKeep,
  toggleKeepPin,
  toggleUnsort,
  withoutEndPins,
} from "@/lib/set-anchors";
import { EnergyProgressBar } from "@/components/EnergyMeter";
import {
  energyStatusLine,
  hasKnownEnergy,
  stickEnergyCoverage,
  type EnergyScan,
} from "@/lib/energy";
import { assessGigReady } from "@/lib/gig-ready";
import type { StickHealth } from "@/lib/stick-health";
import type { SetSortTechnique } from "@/lib/sort-set";
import { looksLikeMusicLink } from "@/lib/music-link";
import { insertAtPerformanceSlot, reorderAmongVisible } from "@/lib/set-order";
import {
  DEFAULT_SET,
  PHASES,
  SLOT_KINDS,
  TRACK_ROLES,
  TRANSITIONS,
  arcGuideFor,
  extractStepsFor,
  prepPrinciplesFor,
  type SetDraft,
  type SetPhaseId,
  type SetSlotKind,
  type SetTrack,
  type SourcePoolTrack,
  type TrackRole,
  type TransitionVerb,
  BLEND_PRESETS,
  artistLine,
  blendMsOf,
  exportSetText,
  formatDuration,
  performanceTracks,
  transitionOverlapPatch,
  phaseDurationMs,
  phaseWindowLabel,
  overlapPlannedTotalMs,
  playedTotalMs,
  playingOverSlot,
  playingUnderSlot,
  slotFreeMs,
  slotTargetMs,
  setPositionById,
  trackCount,
  trackPlayedMs,
} from "@/lib/set";
import { LIST_DENSITY_KEY, writeLocal } from "@/lib/storage-keys";
import {
  hydrateDraft,
  isDraftPersisted,
  persistDraft,
  readStoredDraft,
  subscribeDraft,
} from "@/lib/set-builder-draft";
import {
  EMPTY_SETUPS,
  readSetupsSnapshot,
  subscribeSetups,
  writeSetups,
  type SavedSetup,
} from "@/lib/set-builder-setups";
import {
  authNoteText,
  historyLibraryRows,
  MAX_DURATION,
  MIN_DURATION,
  moveTab,
  poolOffer,
  readAuthNote,
  setlistMatch,
  shouldPaint,
  storedListDensity,
  subscribeListDensity,
  type ListDensity,
  type NoticeScope,
  type SearchTrack,
} from "@/components/set-builder-helpers";

export function SetBuilder() {
  const { t } = useI18n();
  const draft = useSyncExternalStore(
    subscribeDraft,
    readStoredDraft,
    () => DEFAULT_SET,
  );
  const [activePhase, setActivePhase] = useState<SetPhaseId>("open");
  const [activeRole, setActiveRole] = useState<TrackRole>("anchor");
  const [query, setQuery] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [addTab, setAddTab] = useState<"search" | "link" | "manual" | "auto">(
    "link",
  );
  const [crateView, setCrateView] = useState<"list" | "roles" | "keys">("list");
  const [stickOpen, setStickOpen] = useState(false);
  const [stickSync, setStickSync] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [rehearsal, setRehearsal] = useState(false);
  const [stickHealth, setStickHealth] = useState<StickHealth | null>(null);
  const [pendingTake, setPendingTake] = useState<
    "stick" | "sync" | "pdf" | "copy" | "xml" | "m3u" | null
  >(
    null,
  );
  const [manualTitle, setManualTitle] = useState("");
  const [manualArtist, setManualArtist] = useState("");
  const [manualLink, setManualLink] = useState("");
  const [tidalPlaylists, setTidalPlaylists] = useState<
    Array<{ id: string; name: string; trackCount: number | null }>
  >([]);
  const [crateSource, setCrateSource] = useState<string | null>(null);
  const [results, setResults] = useState<SearchTrack[]>([]);
  const [notice, setNotice] = useState<(FieldNotice & { scope: NoticeScope }) | null>(
    null,
  );
  const [status, setStatus] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [hasSearched, setHasSearched] = useState(false);
  const [playlistUrl, setPlaylistUrl] = useState("");
  const setups = useSyncExternalStore(
    subscribeSetups,
    readSetupsSnapshot,
    () => EMPTY_SETUPS,
  );
  const [selectedSetup, setSelectedSetup] = useState("");
  const [spotifyConnected, setSpotifyConnected] = useState<boolean | null>(null);
  const [tidalConnected, setTidalConnected] = useState<boolean | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [focusTrackId, setFocusTrackId] = useState<string | null>(null);
  /** Bumped when the setlist opens the player, so that open starts in Light. */
  const [setlistLightEpoch, setSetlistLightEpoch] = useState(0);
  const previewTransport = useSyncExternalStore(
    subscribePreviewTransport,
    getPreviewTransportSnapshot,
    getPreviewTransportSnapshot,
  );
  const playingTrackId = previewTransport.playing ? previewTransport.trackId : null;
  const scrolledPlayingId = useRef<string | null>(null);
  useEffect(() => {
    // Only the transition to a new heard track. Pause, resume, and stop do not scroll.
    if (!playingTrackId || scrolledPlayingId.current === playingTrackId) return;
    const id = playingTrackId;
    const frame = requestAnimationFrame(() => {
      scrolledPlayingId.current = id;
      scrollPlayingSetRow(id);
    });
    return () => cancelAnimationFrame(frame);
  }, [playingTrackId]);
  const heardTrackId = previewTransport.trackId;
  useEffect(() => {
    // Player geometry only. Pause and resume of the same id do not scroll.
    if (!heardTrackId) return;
    return watchPlayingRowClearance(heardTrackId);
  }, [heardTrackId]);
  const [libraryPreview, setLibraryPreview] = useState<SetTrack | null>(null);
  const [libraryRows, setLibraryRows] = useState<LibraryRow[]>([]);
  const [stickSets, setStickSets] = useState<RekordboxStickSet[]>([]);
  const devLibraryLoaded = useRef(false);
  const [matchingLinks, setMatchingLinks] = useState(false);
  const [analyzingEnergy, setAnalyzingEnergy] = useState(false);
  const [mp3Comments, setMp3Comments] = useState<Record<string, string>>({});
  const [energyScan, setEnergyScan] = useState<EnergyScan | null>(null);
  const lastLoadedStickSetId = useRef<string | null>(null);
  const workQueue = useLiveWorkQueue();
  const liveJobs = workQueue.jobs;
  const energyPendingIds = workQueue.energyPendingIds;
  const energyBusy =
    analyzingEnergy || workQueue.energyBusy;
  const [stickEnergyTagsReady, setStickEnergyTagsReady] = useState(true);
  const [stickCuesReady, setStickCuesReady] = useState(true);
  const [cueScan, setCueScan] = useState<CueScan | null>(null);
  const draftEnergyTagsReady =
    stickEnergyTagsReady &&
    !workQueue.jobs.some((job) => job.operation === "stick-merge");
  const setEnergyCoverage = stickEnergyCoverage(draft.tracks);
  const [stickReady, setStickReady] = useState(false);
  /** Bumps after gig-ready stick reselect so checks re-read volume handles. */
  const [stickAccessTick, setStickAccessTick] = useState(0);
  const [stickLostOpen, setStickLostOpen] = useState(false);
  const stickLostOpenRef = useRef(false);
  stickLostOpenRef.current = stickLostOpen;
  const resumePreviewAfterStick = useRef(false);
  const stickGoneStreak = useRef(0);
  /** Poll must not open “stick lost” until the stick was reachable in this session. */
  const stickSeenAliveThisSession = useRef(false);
  const chooseStickRef = useRef<(() => void) | null>(null);
  const reconnectStickRef = useRef<(() => Promise<boolean>) | null>(null);
  // Long work (stick read, tag scan, sort) keeps the status line up until it finishes.
  const statusHold = useRef(0);
  const [statusHeld, setStatusHeld] = useState(false);
  const stickJob = useRef(0);
  const energyJob = useRef(0);
  const stickEnergyHydrate = useRef(0);
  const stickCueHydrate = useRef(0);
  const stickEnergyCheckedPaths = useRef<Set<string>>(new Set());
  const saveSetupAnchor = useRef<HTMLLabelElement>(null);
  const stickRootRef = useRef<StickStatusSlice["healthRoot"]>(null);
  const refreshStickHealthRef = useRef<StickStatusSlice["refreshHealth"] | null>(null);
  const [pendingDelete, setPendingDelete] = useState<RekordboxStickSet | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deletePhase, setDeletePhase] = useState<"write" | "read" | null>(null);
  const [deleteDone, setDeleteDone] = useState<{ name: string; backup: string } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteCanRestore, setDeleteCanRestore] = useState(false);
  const [deleteRestoreName, setDeleteRestoreName] = useState<string | null>(null);
  const [deleteRestoring, setDeleteRestoring] = useState(false);
  const [pendingStickSet, setPendingStickSet] = useState<RekordboxStickSet | null>(
    null,
  );
  const [replaceUndo, setReplaceUndo] = useState<SetDraft | null>(null);
  const [trimUndo, setTrimUndo] = useState<TrimUndoSnapshot | null>(null);
  /** Full draft before the last Sortieren that actually changed order. */
  const [sortUndo, setSortUndo] = useState<SetDraft | null>(null);
  /** Full draft before the last extract or reshuffle. */
  const [automationUndo, setAutomationUndo] = useState<{
    kind: "extract" | "reshuffle";
    draft: SetDraft;
  } | null>(null);
  const [pendingReshuffle, setPendingReshuffle] = useState<{
    pool: SourcePoolTrack[];
    keepPlaylistPool: boolean;
    body: string;
  } | null>(null);
  const [replaceFor, setReplaceFor] = useState<string | null>(null);
  const [exchangeFor, setExchangeFor] = useState<string | null>(null);
  const [placeFor, setPlaceFor] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [iconsLegendOpen, setIconsLegendOpen] = useState(false);
  /** Setliste: tracks whose key/BPM/note body is open (summary stays visible). */
  const [openDetails, setOpenDetails] = useState<Set<string>>(() => new Set());
  /** Compact list: rows expanded to Comfortable chrome; independent of the details body. */
  const [expandedRows, setExpandedRows] = useState<Set<string>>(() => new Set());
  /** Compact one-liner: show the secondary action icons without opening Details. */
  const [openToolRows, setOpenToolRows] = useState<Set<string>>(() => new Set());
  const listDensity = useSyncExternalStore(
    subscribeListDensity,
    storedListDensity,
    () => "comfortable" as ListDensity,
  );
  function chooseListDensity(next: ListDensity) {
    writeLocal(LIST_DENSITY_KEY, next);
    window.dispatchEvent(new Event("setbuilder-list-density"));
    // Kompakt must always look compact — drop per-row expansions.
    if (next === "compact") {
      setExpandedRows(new Set());
      setOpenDetails(new Set());
      setOpenToolRows(new Set());
    } else {
      setExpandedRows(new Set());
      setOpenToolRows(new Set());
    }
  }
  function toggleTrackDetails(trackId: string) {
    const bodyOpen = openDetails.has(trackId);
    const rowExpanded = listDensity !== "compact" || expandedRows.has(trackId);
    if (!rowExpanded) {
      // From a compact one-liner: Comfortable chrome + open the lower body.
      setExpandedRows((current) => new Set(current).add(trackId));
      setOpenDetails((current) => new Set(current).add(trackId));
      return;
    }
    // Expanded compact / Comfortable: the native summary toggles the body.
    setOpenDetails((current) => {
      const next = new Set(current);
      if (bodyOpen) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }
  function collapseTrackRow(trackId: string) {
    setOpenDetails((current) => {
      if (!current.has(trackId)) return current;
      const next = new Set(current);
      next.delete(trackId);
      return next;
    });
    setExpandedRows((current) => {
      if (!current.has(trackId)) return current;
      const next = new Set(current);
      next.delete(trackId);
      return next;
    });
    setOpenToolRows((current) => {
      if (!current.has(trackId)) return current;
      const next = new Set(current);
      next.delete(trackId);
      return next;
    });
  }
  function toggleToolRow(trackId: string) {
    setOpenToolRows((current) => {
      const next = new Set(current);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  }
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<TrackRole | "all">("all");
  const [listQuery, setListQuery] = useState("");
  // Notes from ConnectionSetup: the two known ones are kept as a kind and shown in the current language.
  const [settingsNote, setSettingsNote] = useState<
    "ready" | "missing" | { raw: string } | null
  >(null);
  // null = not touched yet: then a failed OAuth return opens the fold so the fix is in view.
  const [settingsOpenState, setSettingsOpen] = useState<boolean | null>(null);
  /** What the duration field shows while it is being edited (null = the draft value). */
  const [durationText, setDurationText] = useState<string | null>(null);

  // Drop a body overflow:hidden left by a drawer that never unlocked (HMR / nested close).
  useEffect(() => {
    if (
      document.body.style.overflow === "hidden" &&
      !document.querySelector(".replace-layer, .guide-layer")
    ) {
      clearBodyScrollLock();
    }
  }, []);

  // Selects must not eat the wheel. A tall playlist list must not either,
  // until the pointer has rested on it — otherwise a page scroll stops
  // the moment the cursor crosses the list.
  useEffect(() => {
    const LIST_CAPTURE_MS = 420;
    let select: HTMLSelectElement | null = null;
    let list: HTMLElement | null = null;
    let listTimer = 0;

    function pixels(event: WheelEvent, delta: number) {
      if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return delta * 16;
      if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return delta * window.innerHeight;
      return delta;
    }

    function scrollPage(event: WheelEvent) {
      event.preventDefault();
      window.scrollBy({
        top: pixels(event, event.deltaY),
        left: pixels(event, event.deltaX),
      });
    }

    function onSelectWheel(event: WheelEvent) {
      if (!select) return;
      scrollPage(event);
      if (document.activeElement === select) select.blur();
    }

    function onListWheel(event: WheelEvent) {
      if (!list) return;
      scrollPage(event);
    }

    function detachSelect() {
      if (!select) return;
      document.removeEventListener("wheel", onSelectWheel, { capture: true });
      select = null;
    }

    function detachList() {
      if (listTimer) window.clearTimeout(listTimer);
      listTimer = 0;
      document.removeEventListener("wheel", onListWheel, { capture: true });
      list = null;
    }

    function onOver(event: Event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const nextSelect = target.closest("select");
      if (
        nextSelect instanceof HTMLSelectElement &&
        !nextSelect.closest("dialog, .stick-dialog")
      ) {
        if (select !== nextSelect) {
          detachSelect();
          select = nextSelect;
          document.addEventListener("wheel", onSelectWheel, { capture: true, passive: false });
        }
      } else {
        detachSelect();
      }

      const nextList = target.closest(".library-list, .crate-add .result-list");
      if (!(nextList instanceof HTMLElement) || nextList.closest("dialog, .stick-dialog")) {
        detachList();
        return;
      }
      if (list === nextList) return;
      detachList();
      list = nextList;
      document.addEventListener("wheel", onListWheel, { capture: true, passive: false });
      listTimer = window.setTimeout(() => {
        document.removeEventListener("wheel", onListWheel, { capture: true });
        listTimer = 0;
      }, LIST_CAPTURE_MS);
    }

    function onOut(event: Event) {
      const related = event instanceof MouseEvent ? event.relatedTarget : null;
      if (select) {
        if (!(related instanceof Node) || !select.contains(related)) detachSelect();
      }
      if (list) {
        if (!(related instanceof Node) || !list.contains(related)) detachList();
      }
    }

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerout", onOut, true);
    return () => {
      detachSelect();
      detachList();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerout", onOut, true);
    };
  }, []);

  // Feedback like "+ Titel → Peak / Anchor" is a toast: it follows the scroll and fades after a while.
  // Longer texts (the rekordbox import steps) stay long enough to be read.
  // Energy batch progress and other long work must not fade while they are still running.
  useEffect(() => {
    if (!status || analyzingEnergy || statusHeld) return;
    const timer = window.setTimeout(
      () => setStatus(null),
      Math.min(24000, 6000 + status.length * 50),
    );
    return () => window.clearTimeout(timer);
  }, [status, analyzingEnergy, statusHeld]);

  const displayedStatus = workQueueStatus(liveJobs, t) ?? status;

  const persisted = useSyncExternalStore(
    subscribeDraft,
    () => isDraftPersisted(),
    () => true,
  );

  function noteSettings(note: string) {
    const known = (["ready", "missing"] as const).find((kind) => {
      const key =
        kind === "ready" ? "builder.settings.spotifyReady" : "builder.settings.spotifyMissing";
      return note === createTranslate("de")(key) || note === createTranslate("en")(key);
    });
    // Missing Spotify credentials are optional (rekordbox works without), so they neither
    // open the section nor show up as a warning in its header.
    setSettingsNote(known === "missing" ? null : (known ?? { raw: note }));
  }

  const settingsNoteText =
    settingsNote === null
      ? t("builder.settings.default")
      : settingsNote === "ready"
        ? t("builder.settings.spotifyReady")
        : settingsNote === "missing"
          ? t("builder.settings.spotifyMissing")
          : settingsNote.raw;

  function fail(scope: NoticeScope, text: string, hint: string) {
    setNotice({ scope, text, hint });
    setStatus(null);
    if (scope === "connect" || scope === "settings") setSettingsOpen(true);
  }

  function clearNotice() {
    setNotice(null);
  }

  function localNotice(scope: NoticeScope): FieldNotice | null {
    if (!notice || notice.scope !== scope) return null;
    return notice;
  }
  const authNoteRaw = useSyncExternalStore(
    () => () => {},
    readAuthNote,
    () => null,
  );
  const authNote = authNoteRaw ? authNoteText(authNoteRaw, t) : null;
  const settingsOpen = settingsOpenState ?? authNoteRaw?.status === "error";
  const [myPlaylists, setMyPlaylists] = useState<
    Array<{
      id: string;
      name: string;
      owner: string;
      trackCount: number;
      owned: boolean;
      externalUrl: string;
    }>
  >([]);

  useEffect(() => {
    if (!window.location.search.includes("auth=")) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("auth");
    url.searchParams.delete("message");
    url.searchParams.delete("provider");
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }, []);

  const stickHandleEpoch = useSyncExternalStore(
    subscribeStickHandle,
    getStickHandleEpoch,
    () => 0,
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const persisted = await loadPersistedStickHandle().catch(() => null);
      if (cancelled) return;
      const handle =
        (stickRootRef.current as PersistableDir | null) ??
        savedVolumeHandle() ??
        persisted;
      setStickReady(Boolean(handle) || stickFileCount() > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [libraryRows.length, draft.tracks.length, stickHandleEpoch]);

  // Same path index the player caches on the directory handle. The yellow
  // note stays inside the open player; this only starts the walk.
  useEffect(() => {
    if (draft.tracks.length === 0) return;
    // Wait until export.pdb is applied. Walking USBANLZ on the same stick
    // while Reading would stall the database read.
    if (libraryRows.length === 0 && stickSets.length === 0) return;
    let cancelled = false;
    const volume = savedVolumeHandle();
    if (volume) {
      void preloadStickAnalysisIndex(volume);
      return;
    }
    void (async () => {
      const persisted = await loadPersistedStickHandle().catch(() => null);
      if (cancelled || !persisted) return;
      if (!(await stickPermission(persisted, "read", false).catch(() => false))) return;
      if (cancelled) return;
      void preloadStickAnalysisIndex(persisted);
    })();
    return () => {
      cancelled = true;
    };
  }, [draft.tracks.length, stickHandleEpoch, stickReady, libraryRows.length, stickSets.length]);

  useEffect(() => {
    let cancelled = false;
    let held = false;
    let job = 0;
    function finish(message: string | null) {
      if (!held) return;
      held = false;
      // A newer stick job owns the banner. Releasing this hold must not clear it.
      if (cancelled || stickJob.current !== job) cancelWork();
      else endWork(message);
    }
    void queueHeavy(async () => {
      const handle = await loadPersistedStickHandle();
      if (!handle || cancelled) return;
      if (!(await stickPermission(handle, "read", false))) return;
      if (cancelled) return;
      job = ++stickJob.current;
      beginWork(t("builder.stick.reading"));
      held = true;
      try {
        const stick = await readStickFromHandle(handle);
        if (cancelled || stickJob.current !== job) {
          finish(null);
          return;
        }
        // Library + playlists together — otherwise Build stays empty until Choose.
        setLibraryRows(stickLibraryRows(stick.library, stick.sets));
        adoptStickSets(stick.sets);
        stickSeenAliveThisSession.current = true;
        stickGoneStreak.current = 0;
        setStickReady(true);
        finish(t("builder.stick.ready"));
        // Covers / ID3 / energy fill in after Ready. Awaiting them kept the
        // stick pane on Reading while whole MP3s were pulled off the USB stick.
        void mergeStickFilesIntoDraft(stick.library)
          .then(() => {
            if (cancelled || stickJob.current !== job) return;
            const targets = readStoredDraft().tracks.filter(
              (track) => Boolean(track.filePath?.trim()) && !hasKnownEnergy(track),
            );
            if (!targets.length) return;
            void runEnergyScan(targets, {
              write: false,
              writeRoot: null,
              reuseTags: true,
              root: handle,
              active: () => !cancelled && stickJob.current === job,
              setId: lastLoadedStickSetId.current,
            });
          })
          .catch(() => undefined);
      } catch {
        finish(null);
      }
    }, {
      operation: "stick-reconnect",
      key: "startup",
      label: t("builder.work.stickReconnect"),
    });
    return () => {
      cancelled = true;
      energyJob.current += 1;
      finish(null);
    };
    // Once on launch: reconnect a stick this browser already allowed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    if (devLibraryLoaded.current || libraryRows.length > 0) return;
    if (sessionStorage.getItem("setbuilder-dev-library") !== "1") return;
    devLibraryLoaded.current = true;
    void fetch("/dev-ui-test-library.json")
      .then((response) => (response.ok ? response.json() : null))
      .then((rows: LibraryRow[] | null) => {
        if (rows?.length) setLibraryRows(rows);
      })
      .catch(() => undefined);
  }, [libraryRows.length]);

  function queueHeavy(run: () => Promise<void>, job: WorkJob): Promise<void> {
    return enqueueWork(run, job).catch((error) => {
      if (isWorkCancelled(error)) return;
      throw error;
    });
  }

  function beginWork(message: string) {
    statusHold.current += 1;
    setStatusHeld(true);
    setStatus(message);
  }

  function endWork(message: string | null) {
    statusHold.current = Math.max(0, statusHold.current - 1);
    setStatusHeld(statusHold.current > 0);
    setStatus(message);
  }

  function cancelWork() {
    statusHold.current = Math.max(0, statusHold.current - 1);
    setStatusHeld(statusHold.current > 0);
  }

  /**
   * Covers and tag energy for the current draft. Never writes an older snapshot
   * back: file reads take long enough that the user may already have edited.
   */
  async function mergeStickFilesIntoDraft(
    library: StickTrack[],
    onProgress?: (done: number, total: number) => void,
  ) {
    const handle = await loadPersistedStickHandle().catch(() => null);
    const desktop = Boolean(handle && desktopVolumeName(handle));
    if (handle && !desktop) {
      await hydrateStickMedia(
        handle,
        mediaPathsForDraft(readStoredDraft(), library),
      );
    }
    const base = readStoredDraft();
    const covered = library.length ? rehydrateStickCovers(base, library) : base;
    if (covered !== base) setDraft(covered);
    const levels = await missingEnergyFromFiles(
      readStoredDraft().tracks,
      handle,
      onProgress,
    );
    if (desktop) {
      if (levels.size) setDraft((current) => applyEnergyLevels(current, levels));
      return;
    }
    const covers = await missingCoversFromFiles(readStoredDraft().tracks, handle);
    setDraft((current) =>
      applyCoverUrls(applyEnergyLevels(current, levels), covers),
    );
  }

  function showStickMerge(
    library: StickTrack[],
    done: string | null,
    setId: string | null = lastLoadedStickSetId.current,
  ) {
    const key = library.map((track) => track.filePath || track.id).join("|");
    if (
      getWorkQueueSnapshot().jobs.some(
        (queued) =>
          queued.operation === "stick-merge" &&
          queued.key === key &&
          (queued.status === "queued" || queued.status === "running"),
      )
    ) {
      return;
    }
    const job = ++stickJob.current;
    void queueHeavy(async () => {
      const current = () => stickJob.current === job;
      try {
        await mergeStickFilesIntoDraft(library, (doneCount, total) => {
          if (current() && total > 0) {
            setStatus(t("builder.stick.tags", { done: doneCount, total }));
          }
        });
        if (!current()) return;
        const targets = readStoredDraft().tracks.filter(
          (track) => Boolean(track.filePath?.trim()) && !hasKnownEnergy(track),
        );
        if (targets.length) {
          await runEnergyScan(targets, {
            write: false,
            writeRoot: null,
            reuseTags: true,
            root: null,
            active: current,
            setId,
          });
        } else if (done) {
          setStatus(done);
        }
      } catch {
        if (current() && done) setStatus(done);
      }
    }, {
      operation: "stick-merge",
      key,
      label: t("builder.work.stickMerge"),
    });
  }

  function applyLoadedStickSet(
    set: RekordboxStickSet,
    mode: "replace" | "merge",
  ) {
    lastLoadedStickSetId.current = set.id;
    const current = readStoredDraft();
    const loaded = applyPlaylistLoad(current, set, mode, t);
    setReplaceUndo(loaded.undo);
    const keyed = set.tracks.filter((track) => track.keyCamelot).length;
    const minutes = set.tracks.reduce((sum, track) => sum + track.durationMs, 0);
    const kind = t(
      set.kind === "history" ? "library.stick.history" : "library.stick.playlist",
    );
    const message =
      t(
        mode === "merge"
          ? "builder.playlist.merged"
          : "library.stick.applied",
        {
          kind,
          name: set.name,
          tracks: trackCount(set.tracks.length, t),
        },
      ) +
      (keyed ? ` · ${t("library.stick.withKey", { count: keyed })}` : "") +
      (minutes ? ` · ${formatDuration(minutes)}` : "") +
      (set.missing
        ? ` · ${t("library.stick.unmatched", { count: set.missing })}`
        : "");
    setDraft(loaded.draft);
    setPendingStickSet(null);
    clearNotice();
    const library = libraryRows.flatMap((row) => (row.stick ? [row.stick] : []));
    showStickMerge(library, message, set.id);
  }

  function openStickPicker() {
    const section = document.getElementById("library-section");
    if (section instanceof HTMLDetailsElement) section.open = true;
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
    chooseStickRef.current?.();
  }

  function requestStickSet(set: RekordboxStickSet) {
    if (!set.tracks.length) return;
    if (readStoredDraft().tracks.length === 0) {
      applyLoadedStickSet(set, "replace");
      return;
    }
    setPendingStickSet(set);
  }

  function requestDeleteStickPlaylist(set: RekordboxStickSet) {
    if (deleteBusy || deleteRestoring) return;
    setDeleteError(null);
    setDeleteDone(null);
    setDeletePhase(null);
    setDeleteCanRestore(false);
    setDeleteRestoreName(null);
    setPendingDelete(set);
  }

  async function applyStickAfterDeleteChange(root: PersistableDir) {
    const fresh = await readStickFromHandle(root).catch(() => null);
    if (fresh) {
      setLibraryRows(stickLibraryRows(fresh.library, fresh.sets));
      adoptStickSets(fresh.sets);
    }
    await Promise.resolve(refreshStickHealthRef.current?.()).catch(() => undefined);
  }

  async function confirmDeleteStickPlaylist() {
    const set = pendingDelete;
    if (!set || deleteBusy || deleteRestoring) return;
    const key = stickPlaylistKey(set.id);
    if (!key) {
      setDeleteError(t("library.stick.deleteNoStick"));
      return;
    }
    setDeleteBusy(true);
    setDeletePhase("write");
    setDeleteError(null);
    setDeleteDone(null);
    setDeleteCanRestore(false);
    setDeleteRestoreName(null);
    try {
      const root =
        (stickRootRef.current as PersistableDir | null) ?? (await loadPersistedStickHandle());
      if (!root || !(await stickPermission(root, "readwrite", true))) {
        setDeleteError(t("library.stick.deleteNoStick"));
        return;
      }
      const done = await enqueueWork(
        () => deletePlaylistFromStick(root, key.playlistId, key.kind, new Date()),
        {
          operation: "stick-delete",
          key: `stick-delete:${set.id}`,
          label: t("library.stick.deleteBusyWrite"),
          target: set.name,
        },
      );
      setDeletePhase("read");
      const fresh = await readStickFromHandle(root).catch(() => null);
      if (fresh) {
        const sets = fresh.sets.filter((item) => item.id !== set.id);
        setLibraryRows(stickLibraryRows(fresh.library, sets));
        adoptStickSets(sets);
      } else {
        setStickSets((current) => current.filter((item) => item.id !== set.id));
      }
      setPendingStickSet((current) => (current?.id === set.id ? null : current));
      clearNotice();
      setDeleteDone({ name: done.playlistName, backup: done.backupName });
      setStatus(
        t("library.stick.deleteDone", { name: done.playlistName, backup: done.backupName }),
      );
      await Promise.resolve(refreshStickHealthRef.current?.()).catch(() => undefined);
    } catch (error) {
      const backup =
        error instanceof LocalizedError && typeof error.vars?.backup === "string"
          ? error.vars.backup
          : null;
      setDeleteError(errorText(error, t, "exports.stickWrite.rolledBack"));
      setDeleteCanRestore(true);
      setDeleteRestoreName(backup);
    } finally {
      setDeleteBusy(false);
      setDeletePhase(null);
    }
  }

  async function restoreStickAfterDeleteFailure() {
    if (deleteBusy || deleteRestoring) return;
    setDeleteRestoring(true);
    setDeleteError(null);
    try {
      const root =
        (stickRootRef.current as PersistableDir | null) ?? (await loadPersistedStickHandle());
      if (!root || !(await stickPermission(root, "readwrite", true))) {
        setDeleteError(t("library.stick.deleteNoStick"));
        setDeleteCanRestore(true);
        return;
      }
      const name = await enqueueWork(
        () =>
          deleteRestoreName
            ? restoreBackup(root, deleteRestoreName)
            : restoreLatestBackup(root),
        {
          operation: "stick-restore",
          key: `stick-restore:${deleteRestoreName ?? "latest"}`,
          label: t("library.stick.deleteRestoring"),
          target: deleteRestoreName ?? undefined,
        },
      );
      await applyStickAfterDeleteChange(root);
      clearNotice();
      setDeleteCanRestore(false);
      setDeleteRestoreName(null);
      setPendingDelete(null);
      setStatus(t("library.stick.deleteRestoreDone", { backup: name }));
    } catch (error) {
      setDeleteError(errorText(error, t, "exports.stickWrite.restoreFailed"));
      setDeleteCanRestore(true);
    } finally {
      setDeleteRestoring(false);
    }
  }

  function setDraft(updater: SetDraft | ((current: SetDraft) => SetDraft)) {
    // Always read the store — never the render closure. The stick-reconnect
    // effect and rapid Sortieren clicks would otherwise rewrite a stale draft.
    const current = readStoredDraft();
    const next = typeof updater === "function" ? updater(current) : updater;
    if (next === current) return;
    persistDraft(next);
  }

  async function refreshAuthStatus() {
    try {
      const response = await fetch("/api/auth/status");
      const data = (await response.json()) as {
        connected?: boolean;
        redirectUri?: string;
      };
      const connected = Boolean(data.connected);
      setSpotifyConnected(connected);
      if (connected) await loadMyPlaylists();
      else setMyPlaylists([]);
      const tidalRes = await fetch("/api/auth/tidal/status");
      const tidal = (await tidalRes.json()) as { connected?: boolean };
      setTidalConnected(Boolean(tidal.connected));
      if (tidal.connected) {
        const listRes = await fetch("/api/tidal/playlists");
        const list = (await listRes.json()) as {
          playlists?: Array<{ id: string; name: string; trackCount: number | null }>;
        };
        if (listRes.ok) setTidalPlaylists(list.playlists ?? []);
        else {
          setTidalPlaylists([]);
          fail(
            "playlist",
            t("builder.fail.tidalPlaylists"),
            t("builder.fail.tidalPlaylistsHint"),
          );
        }
      } else {
        setTidalPlaylists([]);
      }
    } catch {
      setSpotifyConnected(false);
      setTidalConnected(false);
      fail("connect", t("builder.fail.authStatus"), t("builder.fail.authStatusHint"));
    }
  }

  async function loadMyPlaylists() {
    try {
      const response = await fetch("/api/playlists");
      const data = (await response.json()) as {
        owned?: Array<{
          id: string;
          name: string;
          owner: string;
          trackCount: number;
          owned: boolean;
          externalUrl: string;
        }>;
        error?: string;
      };
      if (!response.ok) {
        fail(
          "playlist",
          t("builder.fail.spotifyAuth"),
          t("builder.fail.spotifyAuthHint"),
        );
        return;
      }
      setMyPlaylists(data.owned ?? []);
    } catch {
      fail("playlist", t("builder.fail.spotifyAuth"), t("builder.fail.spotifyAuthHint"));
    }
  }

  // Once on launch: which services are connected. The OAuth return itself is shown by
  // the banner above (readAuthNote).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await refreshAuthStatus();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function extractFromPlaylist() {
    const url = playlistUrl.trim();
    if (!url) {
      fail(
        "playlist",
        t("builder.fail.playlistMissing"),
        t("builder.fail.playlistMissingHint"),
      );
      return;
    }

    clearNotice();
    beginWork(t("builder.status.extracting"));
    setIsExtracting(true);
    let settled = false;
    const settle = (message: string | null) => {
      if (settled) return;
      settled = true;
      endWork(message);
    };
    try {
      const tidalPlaylist = playlistUrl.toLowerCase().includes("tidal.com");
      const response = await fetch(tidalPlaylist ? "/api/playlist/tidal" : "/api/playlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
          durationMinutes: draft.durationMinutes,
          blendMs: draft.blendMs,
          title: draft.title,
          vibe: draft.vibe,
          venue: draft.venue,
          slot: draft.slot,
          slotKind: draft.slotKind,
          audience: draft.audience,
          gear: draft.gear,
          notes: draft.notes,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        code?: string;
        draft?: SetDraft;
        playlist?: {
          name: string;
          imported: number;
          selected: number;
          trackCount: number;
          tidalMatched?: number;
          tidalKeyed?: number;
        };
      };

      if (response.status === 401 || data.code === "AUTH_REQUIRED") {
        setSpotifyConnected(false);
        settle(null);
        fail(
          "playlist",
          t("builder.fail.spotifyAuth"),
          t("builder.fail.spotifyAuthHint"),
        );
        return;
      }
      if (!response.ok || !data.draft) {
        throw new Error(data.error || t("builder.fail.extract"));
      }

      const before = readStoredDraft();
      setDraft({
        ...data.draft,
        notes: data.draft.notes ?? before.notes,
      });
      setAutomationUndo({ kind: "extract", draft: before });
      setSortUndo(null);
      setTrimUndo(null);
      setRoleFilter("all");
      const performanceCount = (data.draft.tracks ?? []).filter(
        (track) => track.role !== "safety",
      ).length;
      const safetyCount = (data.draft.tracks ?? []).filter(
        (track) => track.role === "safety",
      ).length;
      const tidalMatched = data.playlist?.tidalMatched ?? 0;
      const tidalKeyed = data.playlist?.tidalKeyed ?? 0;
      settle(
        t(
          tidalMatched === 0
            ? "builder.status.extractedTidalNone"
            : tidalKeyed > 0
              ? "builder.status.extractedTidalKeyed"
              : "builder.status.extractedTidalPopular",
          {
            name: data.playlist?.name ?? t("builder.crate.playlistFallback"),
            performance: performanceCount,
            safety: safetyCount,
            pool: data.playlist?.imported ?? "?",
            keyed: tidalKeyed,
            matched: tidalMatched,
          },
        ),
      );
      await refreshAuthStatus();
    } catch (err) {
      settle(null);
      fail(
        "playlist",
        errorText(err, t, "builder.fail.extract"),
        t("builder.fail.extractHint"),
      );
    } finally {
      setIsExtracting(false);
    }
  }

  const mainTracks = useMemo(
    () => performanceTracks(draft.tracks),
    [draft.tracks],
  );
  const genreSuggestions = useMemo(() => {
    const names = new Set<string>(ID3_GENRE_CATALOG);
    for (const row of libraryRows) {
      const name = row.genre?.trim();
      if (name) names.add(name);
    }
    for (const track of draft.tracks) {
      const name = track.genre?.trim();
      if (name) names.add(name);
    }
    return [...names].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  }, [libraryRows, draft.tracks]);
  const midPinnedCount = useMemo(() => {
    const pins = withoutEndPins(draft.pinnedIds, draft.openerId, draft.closerId);
    if (!pins?.length) return 0;
    const inPerf = new Set(mainTracks.map((track) => track.id));
    return pins.filter((id) => inPerf.has(id)).length;
  }, [draft.pinnedIds, draft.openerId, draft.closerId, mainTracks]);
  const blendMs = blendMsOf(draft.blendMs);
  const filledMs = playedTotalMs(draft.tracks, blendMs);
  const plannedJoins = mainTracks.some((track) => track.transition && track.transition !== "unset");
  const mixLabel = plannedJoins ? t("builder.list.mixPlanned") : formatDuration(blendMs);
  const targetMs = slotTargetMs(draft.durationMinutes);
  const activeGuide = arcGuideFor(t).find((item) => item.phase === activePhase);

  const visibleTimeline = useMemo(() => {
    if (!draft.tracks.length) return [];
    if (roleFilter === "all") return mainTracks;
    return draft.tracks.filter((track) => track.role === roleFilter);
  }, [draft.tracks, mainTracks, roleFilter]);
  const listNeedle = listQuery.trim().toLocaleLowerCase();
  const shownTimeline = useMemo(() => {
    if (!listNeedle) return visibleTimeline;
    return visibleTimeline.filter((track) => setlistMatch(track, listNeedle));
  }, [visibleTimeline, listNeedle]);

  const resolvedPlaylistPool = useMemo(
    () => playlistPoolForDraft(draft, stickSets),
    [draft, stickSets],
  );
  const playlistPoolCount = resolvedPlaylistPool.length;
  // Counts only. Building the pool looks up a cover for every library row, and
  // that used to run on every keystroke in the set.
  const reshuffleOffers = useMemo(() => {
    const performanceCount = mainTracks.length;
    const collectionCount = stickLibraryPoolCount(libraryRows);
    const historyCount = historyPoolCount(stickSets);
    // Prefer the resolved playlist pool (stored or live stick) for "Different".
    const playlistReady =
      playlistPoolCount >= 2 && playlistPoolCount > performanceCount;
    const stickReady = collectionCount >= 2 && collectionCount > performanceCount;
    return {
      different: playlistReady
        ? { ready: true as const, count: playlistPoolCount, fromStick: false }
        : stickReady
          ? { ready: true as const, count: collectionCount, fromStick: true }
          : poolOffer(Math.max(playlistPoolCount, collectionCount), performanceCount),
      // Ready whenever a playlist pool exists — load-as-set may equal the
      // performance until trim; reshuffle still re-packs to the slot.
      playlist:
        playlistPoolCount >= 2
          ? ({ ready: true as const, count: playlistPoolCount } satisfies PoolOffer)
          : ({ ready: false, reason: "missing" } satisfies PoolOffer),
      collection: poolOffer(collectionCount, performanceCount),
      history: poolOffer(historyCount, performanceCount),
    };
  }, [mainTracks.length, playlistPoolCount, libraryRows, stickSets]);

  const positions = useMemo(
    () => setPositionById(draft.tracks),
    [draft.tracks],
  );

  function runSearch(nextQuery = query) {
    const trimmed = nextQuery.trim();
    if (trimmed.length < 2) {
      fail(
        "crate",
        t("builder.fail.queryShort"),
        t("builder.fail.queryShortHint"),
      );
      return;
    }

    if (looksLikeMusicLink(trimmed)) {
      setAddTab("link");
      setLinkUrl(trimmed);
      void importCrateLink(trimmed);
      return;
    }

    clearNotice();
    setStatus(null);
    setCrateSource(null);
    setHasSearched(true);
    startTransition(async () => {
      try {
        const response = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&market=DE`,
        );
        const data = (await response.json()) as {
          tracks?: SearchTrack[];
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || t("builder.fail.search"));
        setResults(data.tracks ?? []);
        if ((data.tracks ?? []).length === 0) {
          setStatus(t("builder.status.noHits"));
        }
      } catch (err) {
        setResults([]);
        fail(
          "crate",
          errorText(err, t, "builder.fail.search"),
          t("builder.fail.searchHint"),
        );
      }
    });
  }

  async function loadTidalCrate(playlistId: string, label?: string) {
    if (!playlistId) return;
    clearNotice();
    setStatus(null);
    setHasSearched(true);
    setAddTab("link");
    startTransition(async () => {
      try {
        const response = await fetch("/api/crate/tidal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playlistId }),
        });
        const data = (await response.json()) as {
          label?: string;
          tracks?: SearchTrack[];
          error?: string;
        };
        if (!response.ok) throw new Error(data.error || t("builder.fail.tidalPlaylist"));
        const tracks = data.tracks ?? [];
        setResults(tracks);
        setCrateSource(
          t("builder.crate.source", {
            kind: "Tidal",
            label: data.label || label || t("builder.crate.playlistFallback"),
          }),
        );
        setStatus(
          t("builder.status.tidalPlaylistLoaded", { tracks: trackCount(tracks.length, t) }),
        );
      } catch (err) {
        setResults([]);
        fail(
          "crate",
          errorText(err, t, "builder.fail.tidalPlaylist"),
          t("builder.fail.tidalPlaylistHint"),
        );
      }
    });
  }

  async function importCrateLink(rawUrl = linkUrl) {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      fail(
        "crate",
        t("builder.fail.linkMissing"),
        t("builder.fail.linkMissingHint"),
      );
      return;
    }
    const lower = trimmed.toLowerCase();
    if (lower.includes("beatport.com") || lower.includes("soundcloud.com")) {
      const store = lower.includes("soundcloud.com") ? "SoundCloud" : "Beatport";
      setHasSearched(true);
      clearNotice();
      setStatus(null);
      startTransition(async () => {
        try {
          const response = await fetch("/api/resolve-link", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: trimmed }),
          });
          const data = (await response.json()) as {
            label?: string;
            message?: string;
            tracks?: SearchTrack[];
            error?: string;
          };
          if (!response.ok) {
            throw new Error(data.error || t("builder.fail.storeLink", { store }));
          }
          const tracks = data.tracks ?? [];
          setResults(tracks);
          setCrateSource(data.label ? `${store}: ${data.label}` : store);
          setStatus(
            data.message ||
              (tracks.length
                ? t("builder.status.storeLoaded", { store })
                : t("builder.status.noTracksInLink")),
          );
        } catch (err) {
          setResults([]);
          setCrateSource(null);
          fail(
            "crate",
            errorText(err, t) || t("builder.fail.storeLink", { store }),
            t("builder.fail.storeLinkHint"),
          );
        }
      });
      return;
    }

    if (lower.includes("tidal.com")) {
      setHasSearched(true);
      startTransition(async () => {
        try {
          const response = await fetch("/api/crate/tidal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: trimmed }),
          });
          const data = (await response.json()) as {
            label?: string;
            tracks?: SearchTrack[];
            error?: string;
          };
          if (!response.ok) throw new Error(data.error || t("builder.fail.tidalLink"));
          setResults(data.tracks ?? []);
          setCrateSource(
            t("builder.crate.source", {
              kind: "Tidal",
              label: data.label || t("builder.crate.playlistFallback"),
            }),
          );
          setStatus(
            t("builder.status.tidalLinkLoaded", {
              tracks: trackCount((data.tracks ?? []).length, t),
            }),
          );
        } catch (err) {
          setResults([]);
          fail(
            "crate",
            errorText(err, t, "builder.fail.tidalLink"),
            t("builder.fail.tidalLinkHint"),
          );
        }
      });
      return;
    }

    clearNotice();
    setStatus(null);
    setHasSearched(true);
    startTransition(async () => {
      try {
        const response = await fetch("/api/crate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: trimmed }),
        });
        const data = (await response.json()) as {
          kind?: "track" | "playlist" | "album";
          label?: string;
          tracks?: SearchTrack[];
          error?: string;
          code?: string;
        };
        if (!response.ok) {
          if (data.code === "AUTH_REQUIRED") {
            setSpotifyConnected(false);
          }
          throw new Error(data.error || t("builder.fail.crateLink"));
        }
        const tracks = data.tracks ?? [];
        setResults(tracks);
        setCrateSource(
          data.kind && data.label
            ? t("builder.crate.source", {
                kind: t(
                  data.kind === "track"
                    ? "builder.crate.kind.track"
                    : data.kind === "album"
                      ? "builder.crate.kind.album"
                      : "builder.crate.kind.playlist",
                ),
                label: data.label,
              })
            : null,
        );
        setStatus(
          tracks.length === 1
            ? t("builder.status.trackLoaded")
            : t("builder.status.tracksLoaded", { tracks: trackCount(tracks.length, t) }),
        );
      } catch (err) {
        setResults([]);
        setCrateSource(null);
        fail(
          "crate",
          errorText(err, t, "builder.fail.crateLink"),
          t("builder.fail.crateLinkHint"),
        );
      }
    });
  }

  function addTrack(track: SearchTrack) {
    if (draft.tracks.some((item) => item.id === track.id)) {
      setStatus(t("builder.status.alreadyIn"));
      return;
    }

    const next: SetTrack = {
      id: track.id,
      name: track.name,
      artists: track.artists,
      album: track.album,
      durationMs: track.durationMs,
      uri: track.uri,
      externalUrl: track.externalUrl,
      imageUrl: track.imageUrl,
      phase: activePhase,
      role: activeRole,
      transition: "unset",
      bpm: "",
      keyCamelot: "",
      note: "",
      comment: "",
      source: track.source ?? "spotify",
      safetyAlt: "",
    };

    setDraft((current) => ({
      ...current,
      tracks: [...current.tracks, next],
    }));
    setStatus(
      t("builder.status.added", {
        name: track.name,
        place: String(performanceTracks([...draft.tracks, next]).length),
        phase: phaseLabel(t, activePhase),
        role: roleLabel(t, activeRole),
      }),
    );
  }

  function addTracksBulk(incoming: SetTrack[]) {
    setDraft((current) => {
      const fresh = uniqueIncomingDraftTracks(
        current.tracks.map((track) => track.id),
        incoming,
      );
      if (!fresh.length) return current;
      return { ...current, tracks: [...current.tracks, ...fresh] };
    });
  }

  function addAllResults() {
    const fresh = results.filter(
      (track) => !draft.tracks.some((item) => item.id === track.id),
    );
    if (!fresh.length) {
      setStatus(t("builder.status.allAlreadyIn"));
      return;
    }
    const mapped: SetTrack[] = fresh.map((track) => ({
      id: track.id,
      name: track.name,
      artists: track.artists,
      album: track.album,
      durationMs: track.durationMs,
      uri: track.uri,
      externalUrl: track.externalUrl,
      imageUrl: track.imageUrl,
      phase: activePhase,
      role: activeRole,
      transition: "unset" as const,
      bpm: "",
      keyCamelot: "",
      note: "",
      comment: "",
      source: track.source ?? "spotify",
      safetyAlt: "",
    }));
    setDraft((current) => ({
      ...current,
      tracks: [...current.tracks, ...mapped],
    }));
    setStatus(
      t("builder.status.addedMany", {
        tracks: trackCount(mapped.length, t),
        phase: phaseLabel(t, activePhase),
        role: roleLabel(t, activeRole),
      }),
    );
  }

  function addManualEntry() {
    const name = manualTitle.trim();
    if (!name) {
      fail(
        "crate",
        t("builder.fail.titleMissing"),
        t("builder.fail.titleMissingHint"),
      );
      return;
    }
    const link = manualLink.trim();
    const id = `manual:${Date.now().toString(36)}`;
    addTracksBulk([
      {
        id,
        name,
        artists: [manualArtist.trim() || "Unknown"],
        album: "Manual",
        durationMs: 0,
        uri: link || id,
        externalUrl: link,
        imageUrl: null,
        phase: activePhase,
        role: activeRole,
        transition: "unset",
        bpm: "",
        keyCamelot: "",
        note: "",
        comment: "",
        source: "manual",
        safetyAlt: "",
      },
    ]);
    setManualTitle("");
    setManualArtist("");
    setManualLink("");
    clearNotice();
    setStatus(
      t("builder.status.added", {
        name,
        place: String(performanceTracks(draft.tracks).length + 1),
        phase: phaseLabel(t, activePhase),
        role: roleLabel(t, activeRole),
      }),
    );
  }

  function addLibraryTrack(incoming: SetTrack, place?: LibraryAddPlace) {
    // An Alternative whose energy contradicts the chosen phase goes to the phase it fits.
    const track =
      incoming.role === "safety"
        ? { ...incoming, phase: bestPhaseFor(incoming, draft.tracks) }
        : incoming;
    const same = draft.tracks.some(
      (item) =>
        item.id === track.id ||
        (item.name.toLowerCase() === track.name.toLowerCase() &&
          item.artists.join(",").toLowerCase() === track.artists.join(",").toLowerCase()),
    );
    if (same) {
      setStatus(t("builder.status.alreadyInNamed", { name: track.name }));
      return;
    }
    const slotAt =
      incoming.role === "safety"
        ? null
        : place != null && "at" in place
          ? place.at
          : null;
    const auto = slotAt == null && place != null && "auto" in place && place.auto;
    const requestedId =
      slotAt == null && place != null && "afterId" in place ? place.afterId : null;
    const autoPlace = auto ? autoInsertAfter(draft.tracks, track) : null;
    const placed = autoPlace ? { ...track, phase: autoPlace.phase } : track;
    const anchorId = auto
      ? autoPlace?.afterId ?? null
      : requestedId && draft.tracks.some((item) => item.id === requestedId)
        ? requestedId
        : null;
    const fresh = uniqueIncomingDraftTracks(
      draft.tracks.map((item) => item.id),
      [placed],
    );
    if (!fresh.length) {
      setStatus(t("builder.status.alreadyInNamed", { name: track.name }));
      return;
    }
    const at = anchorId ? draft.tracks.findIndex((item) => item.id === anchorId) : -1;
    const nextTracks =
      slotAt != null
        ? insertAtPerformanceSlot(draft.tracks, fresh, slotAt)
        : at >= 0
          ? [...draft.tracks.slice(0, at + 1), ...fresh, ...draft.tracks.slice(at + 1)]
          : [...draft.tracks, ...fresh];
    const placeNo =
      placed.role === "safety"
        ? 0
        : performanceTracks(nextTracks).findIndex((item) => item.id === fresh[0]?.id) + 1;
    setDraft((current) => {
      const again = uniqueIncomingDraftTracks(
        current.tracks.map((item) => item.id),
        [placed],
      );
      if (!again.length) return current;
      if (slotAt != null) {
        return { ...current, tracks: insertAtPerformanceSlot(current.tracks, again, slotAt) };
      }
      const here = anchorId ? current.tracks.findIndex((item) => item.id === anchorId) : -1;
      if (here < 0) return { ...current, tracks: [...current.tracks, ...again] };
      const tracks = current.tracks.slice();
      tracks.splice(here + 1, 0, ...again);
      return { ...current, tracks };
    });
    const performance = performanceTracks(draft.tracks);
    const slotAnchor =
      slotAt == null || slotAt <= 1
        ? null
        : performance[Math.min(slotAt, performance.length + 1) - 2] ?? null;
    const anchor =
      placed.role === "safety"
        ? null
        : slotAt != null
          ? slotAnchor
          : at >= 0
            ? draft.tracks[at]
            : null;
    setStatus(
      anchor
        ? t("builder.status.addedAfter", {
            name: placed.name,
            after: anchor.name,
            place: String(placeNo),
            phase: phaseLabel(t, placed.phase),
            role: roleLabel(t, placed.role),
          })
        : t("builder.status.added", {
            name: placed.name,
            place: placed.role === "safety" ? "—" : String(placeNo),
            phase: phaseLabel(t, placed.phase),
            role: roleLabel(t, placed.role),
          }),
    );
  }

  function fillPlanB(picks: { row: LibraryRow; phase: SetPhaseId }[]) {
    if (!picks.length) return;
    addTracksBulk(picks.map(({ row, phase }) => libraryTrackToSetTrack(row, phase, "safety", t)));
    const counts = PHASES.map((phase) => ({
      label: phaseLabel(t, phase.id),
      n: picks.filter((pick) => pick.phase === phase.id).length,
    })).filter((item) => item.n > 0);
    setStatus(
      t("builder.status.planBFilled", {
        count: picks.length,
        parts: counts.map((item) => `${item.label} ${item.n}`).join(", "),
      }),
    );
  }

  function openLibrary() {
    const section = document.getElementById("library-section");
    if (section instanceof HTMLDetailsElement) section.open = true;
    section?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function startSetlistPlayer(id: string) {
    setSetlistLightEpoch((epoch) => epoch + 1);
    setFocusTrackId(id);
  }

  function playLibraryTrack(track: SetTrack) {
    if (previewTransport.trackId === track.id && previewTransport.playing) {
      requestPreviewPause();
      return;
    }
    if (
      focusTrackId === track.id &&
      previewTransport.trackId === track.id &&
      !previewTransport.playing
    ) {
      requestPreviewResume();
      return;
    }
    setLibraryPreview(track);
    setFocusTrackId(track.id);
  }

  function toggleTrackPreview(track: SetTrack) {
    if (previewTransport.trackId === track.id && previewTransport.playing) {
      requestPreviewPause();
      return;
    }
    if (
      focusTrackId === track.id &&
      previewTransport.trackId === track.id &&
      !previewTransport.playing
    ) {
      requestPreviewResume();
      return;
    }
    startSetlistPlayer(track.id);
  }

  function rehearseTrack(track: SetTrack) {
    setRehearsal(true);
    startSetlistPlayer(track.id);
  }

  function patchTrack(id: string, patch: Partial<SetTrack>) {
    setDraft((current) => {
      const tracks = current.tracks.map((track) =>
        track.id === id ? { ...track, ...patch } : track,
      );
      const stampsEnergy = "energyLevel" in patch || "energySource" in patch;
      const filePath = stampsEnergy
        ? current.tracks.find((track) => track.id === id)?.filePath?.trim() || ""
        : "";
      const sourcePool = stampsEnergy
        ? current.sourcePool?.map((track) =>
            track.id === id || (filePath && track.filePath?.trim() === filePath)
              ? {
                  ...track,
                  energyLevel: "energyLevel" in patch ? patch.energyLevel : track.energyLevel,
                  energySource: "energySource" in patch ? patch.energySource : track.energySource,
                }
              : track,
          )
        : current.sourcePool;
      const demoted = patch.role === "safety";
      const promoted = patch.role && patch.role !== "safety";
      return {
        ...current,
        openerId: demoted && current.openerId === id ? null : current.openerId,
        closerId: demoted && current.closerId === id ? null : current.closerId,
        pinnedIds: demoted
          ? withoutEndPins(current.pinnedIds?.filter((item) => item !== id), null, null)
          : current.pinnedIds,
        keptIds: demoted
          ? normalizeKeptIds(current.keptIds?.filter((item) => item !== id))
          : current.keptIds,
        excludedIds: promoted
          ? normalizeExcludedIds(current.excludedIds?.filter((item) => item !== id))
          : current.excludedIds,
        tracks,
        sourcePool,
      };
    });
  }

  function removeTrack(id: string) {
    setFocusTrackId((current) => (current === id ? null : current));
    setDraft((current) => deleteTrackFromSet(current, id));
  }

  function deleteFromPlayer(id: string) {
    if (focusTrackId === id) {
      const { next, prev } = playerNeighbors(draft.tracks, draft.excludedIds, id);
      setFocusTrackId(next?.id ?? prev?.id ?? null);
    }
    removeTrack(id);
  }

  /** Put an Alternative into the performance before or after a playlist track. */
  function placeAlternative(altId: string, relativeId: string, side: "before" | "after") {
    const alt = draft.tracks.find((track) => track.id === altId);
    const relative = draft.tracks.find((track) => track.id === relativeId);
    if (!alt || !relative) return;
    setDraft((current) =>
      placeInPerformance(current, altId, {
        beforeId: side === "before" ? relativeId : null,
        afterId: side === "after" ? relativeId : null,
      }),
    );
    setPlaceFor(null);
    setStatus(
      t(side === "before" ? "builder.status.placedBefore" : "builder.status.placedAfter", {
        name: alt.name,
        relative: relative.name,
      }),
    );
  }

  /** Arrow buttons swap with the neighbour the list shows, not with a hidden row. */
  function moveTrack(id: string, direction: -1 | 1) {
    const index = shownTimeline.findIndex((track) => track.id === id);
    const neighbour = index < 0 ? undefined : shownTimeline[index + direction];
    if (!neighbour) return;
    reorderTrack(id, neighbour.id);
  }

  function reorderTrack(
    activeId: string,
    overId: string,
    amongIds?: readonly string[],
  ) {
    if (!activeId || activeId === overId) return;
    const visibleIds = amongIds ?? shownTimeline.map((track) => track.id);
    setDraft((current) => {
      const tracks = reorderAmongVisible(current.tracks, visibleIds, activeId, overId);
      if (tracks.every((track, index) => track === current.tracks[index])) return current;
      // Pins stay at the ends after a manual drag / arrow move.
      return applySetAnchors({ ...current, tracks });
    });
  }

  function setPhaseNote(phase: SetPhaseId, value: string) {
    setDraft((current) => {
      const notes = { ...current.phaseNote };
      if (!value.trim()) {
        delete notes[phase];
        const empty = Object.keys(notes).length === 0;
        return { ...current, phaseNote: empty ? undefined : notes };
      }
      notes[phase] = value;
      return { ...current, phaseNote: notes };
    });
  }

  async function copyExport() {
    const text = exportSetText(draft, t);
    try {
      await navigator.clipboard.writeText(text);
      clearNotice();
      setStatus(t("builder.status.copied"));
    } catch {
      // Clipboard blocked (permissions, insecure context): hand the text over as a file.
      downloadText(boothFileName(draft.title, "txt"), text, "text/plain");
      fail("export", t("builder.fail.copy"), t("builder.fail.copyHint"));
    }
  }

  function exportPdf() {
    try {
      openSetPdfExport(draft, t);
      setStatus(t("builder.status.pdf"));
    } catch (err) {
      fail(
        "export",
        errorText(err, t, "builder.fail.pdf"),
        t("builder.fail.pdfHint"),
      );
    }
  }

  function exportM3u() {
    downloadText(
      boothFileName(draft.title, "m3u"),
      buildM3u(draft, t),
      "audio/x-mpegurl",
    );
    setStatus(t("builder.status.m3u"));
  }

  function exportRekordbox() {
    try {
      downloadText(
        "SETBUILDER-rekordbox.xml",
        buildRekordboxXmlChecked(draft, t),
        "application/xml",
      );
      setStatus(t("builder.status.rekordbox"));
    } catch (err) {
      fail(
        "export",
        t("builder.fail.xml"),
        errorText(err, t, "builder.fail.xmlHint"),
      );
    }
  }

  const onStickStatus = useCallback((status: StickStatusSlice | null) => {
    stickRootRef.current = status?.healthRoot ?? null;
    setStickReady(Boolean(stickRootRef.current) || stickFileCount() > 0);
    refreshStickHealthRef.current = status?.refreshHealth ?? null;
    setStickHealth((current) => {
      const next = status?.health ?? null;
      if (!next) return current ? null : current;
      if (
        current &&
        current.verdict === next.verdict &&
        current.pioneer === next.pioneer &&
        current.libraryAside === next.libraryAside &&
        (current.audioMissing ?? 0) === (next.audioMissing ?? 0)
      ) {
        return current;
      }
      return next;
    });
  }, []);

  function confirmTake() {
    const kind = pendingTake;
    setPendingTake(null);
    if (kind === "stick") {
      setStickSync(false);
      setStickOpen(true);
    } else if (kind === "sync") {
      setStickSync(true);
      setStickOpen(true);
    }
    else if (kind === "pdf") exportPdf();
    else if (kind === "copy") void copyExport();
    else if (kind === "xml") exportRekordbox();
    else if (kind === "m3u") exportM3u();
  }

  const stickFilesEpoch = useSyncExternalStore(
    subscribeStickFiles,
    getStickFilesEpoch,
    () => 0,
  );
  const stickCovers = useMemo(() => {
    // Epoch bumps after rememberStickFiles; coverUrl reads artwork from that store.
    void stickFilesEpoch;
    return stickCoversByFile(libraryRows.flatMap((row) => (row.stick ? [row.stick] : [])));
  }, [libraryRows, stickFilesEpoch]);
  const playerTracks = useMemo(() => {
    const list =
      libraryPreview && !draft.tracks.some((item) => item.id === libraryPreview.id)
        ? [...draft.tracks, libraryPreview]
        : draft.tracks;
    return list.map((item) => {
      const imageUrl = setTrackImageUrl(item, stickCovers);
      return imageUrl === item.imageUrl ? item : { ...item, imageUrl };
    });
  }, [draft.tracks, libraryPreview, stickCovers]);

  const pendingChecks = useMemo(() => {
    // Epoch bumps after rememberStickFiles / hydrateStickMedia; keep it read so
    // fileInSession results refresh when the session store changes.
    void stickFilesEpoch;
    void stickHandleEpoch;
    void stickAccessTick;
    const root =
      savedVolumeHandle() ??
      (stickRootRef.current as PersistableDir | null);
    // Live desktop volumes skip hydrateStickMedia; paths are served by the API.
    const desktopVolume = Boolean(
      savedVolumeHandle() ||
        (root &&
          (desktopVolumeName(root) || isSafeVolumeName(root.name ?? ""))),
    );
    return pendingTake
      ? assessGigReady({
          tracks: draft.tracks,
          action:
            pendingTake === "stick" || pendingTake === "sync"
              ? "stick"
              : pendingTake === "xml" || pendingTake === "m3u"
                ? "desk"
                : "booth",
          fileInSession: (filePath) =>
            stickFileAvailableForGig(filePath, {
              stickReady,
              desktopVolume,
            }),
          health: stickHealth,
        })
      : [];
  }, [
    pendingTake,
    draft.tracks,
    stickHealth,
    stickFilesEpoch,
    stickHandleEpoch,
    stickReady,
    stickAccessTick,
  ]);

  /** Re-pick the stick folder so gig-ready file paths match this session again. */
  async function reselectStickForGigReady() {
    const existing = await loadPersistedStickHandle();
    const handle =
      existing && (await stickPermission(existing, "read", true))
        ? existing
        : await pickAndRememberStick("read");
    if (!handle) return;
    await enqueueWork(
      async () => {
        const stick = await readStickFromHandle(handle);
        const hydrated = await hydrateStickMedia(
          handle,
          mediaPathsForDraft(draft, stick.library),
        );
        // hydrateStickMedia is a no-op for Pioneer volume names; keep the
        // Live volume handle so gig-ready can treat paths as available.
        if (!hydrated && isSafeVolumeName(handle.name ?? "")) {
          saveVolumeName(handle.name.trim());
        }
        setLibraryRows(stickLibraryRows(stick.library, stick.sets));
        adoptStickSets(stick.sets);
        stickSeenAliveThisSession.current = true;
        stickGoneStreak.current = 0;
        setStickReady(true);
        setStickAccessTick((tick) => tick + 1);
      },
      {
        operation: "stick-reconnect",
        key: `gig-ready:${draft.title}`,
        label: t("builder.work.stickReconnect"),
        target: handle.name,
      },
    );
  }

  async function reselectStickFilesForGigReady(files: File[]) {
    if (!files.length) return;
    await enqueueWork(
      async () => {
        const stick = await readRekordboxStick(files);
        rememberStickFiles(files);
        setLibraryRows(stickLibraryRows(stick.library, stick.sets));
        adoptStickSets(stick.sets);
        stickSeenAliveThisSession.current = true;
        stickGoneStreak.current = 0;
        setStickReady(true);
      },
      {
        operation: "stick-reconnect",
        key: `gig-ready-files:${files[0]?.webkitRelativePath.split("/")[0] ?? "stick"}`,
        label: t("builder.work.stickReconnect"),
        target: files[0]?.webkitRelativePath.split("/")[0],
      },
    );
  }

  const stickLostQuietUntil = useRef(0);
  const stickEjectQuiet = useRef(false);

  function reportStickLost(fromPreview: boolean) {
    if (stickEjectQuiet.current || isStickEjecting()) return;
    if (stickLostOpenRef.current) return;
    if (!stickReady && stickFileCount() === 0) return;
    // Cold start / leftover File handles: not a mid-session drop.
    if (!fromPreview && !stickSeenAliveThisSession.current) return;
    if (!fromPreview && Date.now() < stickLostQuietUntil.current) return;
    if (fromPreview || getPreviewTransportSnapshot().playing) {
      resumePreviewAfterStick.current = true;
      requestPreviewPause();
    }
    if (isStickLostDialogHidden()) return;
    setStickLostOpen(true);
  }

  function afterStickRestored() {
    stickEjectQuiet.current = false;
    stickSeenAliveThisSession.current = true;
    stickGoneStreak.current = 0;
    setStickReady(true);
    setStatus(t("builder.stickLost.restored"));
    if (!resumePreviewAfterStick.current) return;
    resumePreviewAfterStick.current = false;
    window.setTimeout(() => requestPreviewResume(), 80);
  }

  async function restoreStickFromHandle(
    handle: Awaited<ReturnType<typeof loadPersistedStickHandle>>,
    key: string,
  ): Promise<boolean> {
    if (!handle) return false;
    // Prefer soft re-apply into RekordboxStick (label/sets/health + covers).
    const viaPane = await reconnectStickRef.current?.().catch(() => false);
    if (viaPane) {
      afterStickRestored();
      return true;
    }
    await enqueueWork(
      async () => {
        const stick = await readStickFromHandle(handle);
        await hydrateStickMedia(
          handle,
          mediaPathsForDraft(readStoredDraft(), stick.library),
        );
        setLibraryRows(stickLibraryRows(stick.library, stick.sets));
        adoptStickSets(stick.sets);
        const base = readStoredDraft();
        const covered = rehydrateStickCovers(base, stick.library);
        if (covered !== base) setDraft(covered);
        afterStickRestored();
      },
      {
        operation: "stick-reconnect",
        key,
        label: t("builder.work.stickReconnect"),
        target: handle.name,
      },
    );
    return true;
  }

  async function autoReconnectLostStick(): Promise<boolean> {
    const existing = await loadPersistedStickHandle().catch(() => null);
    if (!existing) return false;
    if (!(await stickPermission(existing, "read", true))) return false;
    if ((await probeStickAlive()) !== "alive") return false;
    const pane = await reconnectStickRef.current?.().catch(() => false);
    if (pane) {
      afterStickRestored();
      return true;
    }
    return restoreStickFromHandle(existing, `stick-lost-auto:${draft.title}`);
  }

  async function reconnectLostStick(): Promise<boolean> {
    const pane = await reconnectStickRef.current?.().catch(() => false);
    if (pane) {
      afterStickRestored();
      return true;
    }
    const existing = await loadPersistedStickHandle().catch(() => null);
    const handle =
      existing && (await stickPermission(existing, "read", true))
        ? existing
        : await pickAndRememberStick("read");
    if (!handle) return false;
    return restoreStickFromHandle(handle, `stick-lost:${draft.title}`);
  }

  async function reconnectLostStickFiles(files: File[]): Promise<boolean> {
    if (!files.length) return false;
    await enqueueWork(
      async () => {
        const stick = await readRekordboxStick(files);
        rememberStickFiles(files);
        setLibraryRows(stickLibraryRows(stick.library, stick.sets));
        adoptStickSets(stick.sets);
        afterStickRestored();
      },
      {
        operation: "stick-reconnect",
        key: `stick-lost-files:${files[0]?.webkitRelativePath.split("/")[0] ?? "stick"}`,
        label: t("builder.work.stickReconnect"),
        target: files[0]?.webkitRelativePath.split("/")[0],
      },
    );
    return true;
  }

  useEffect(() => {
    function onWillEject() {
      stickEjectQuiet.current = true;
      stickSeenAliveThisSession.current = false;
      stickGoneStreak.current = 0;
      setStickLostOpen(false);
      setStickReady(false);
    }
    function onStickReleased() {
      setStickReady(false);
      stickGoneStreak.current = 0;
      stickSeenAliveThisSession.current = false;
    }
    window.addEventListener("setbuilder-stick-will-eject", onWillEject);
    window.addEventListener("setbuilder-stick-released", onStickReleased);
    return () => {
      window.removeEventListener("setbuilder-stick-will-eject", onWillEject);
      window.removeEventListener("setbuilder-stick-released", onStickReleased);
    };
  }, []);

  useEffect(() => {
    if (!stickReady && stickFileCount() === 0) {
      stickGoneStreak.current = 0;
      return;
    }
    let cancelled = false;
    const samplePath =
      draft.tracks.find((track) => track.filePath?.trim())?.filePath?.trim() ??
      "";

    async function tick() {
      if (cancelled || stickLostOpenRef.current) return;
      const state = await probeStickAlive(samplePath);
      if (cancelled || stickLostOpenRef.current) return;
      if (state === "alive") {
        stickEjectQuiet.current = false;
        stickSeenAliveThisSession.current = true;
        stickGoneStreak.current = 0;
        return;
      }
      if (state === "idle") {
        stickGoneStreak.current = 0;
        return;
      }
      // Cold start / leftover handles: stay quiet until the stick was alive here.
      if (!stickSeenAliveThisSession.current) {
        stickGoneStreak.current = 0;
        return;
      }
      stickGoneStreak.current += 1;
      const playingStick = getPreviewTransportSnapshot().playing;
      // Preview path opens immediately via onStickMediaLost; poll needs two hits.
      if (playingStick || stickGoneStreak.current >= 2) {
        reportStickLost(false);
      }
    }

    const id = window.setInterval(() => void tick(), 4000);
    const onFocus = () => void tick();
    window.addEventListener("focus", onFocus);
    void tick();
    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
    // stickReady / file epoch / whether the draft still has stick paths.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stickReady, stickFilesEpoch, draft.tracks.length]);

  function replaceTrack(targetId: string, replacementId: string) {
    setDraft((current) => {
      const tracks = swapIntoSlot(current.tracks, targetId, replacementId, t);
      const openerId = current.openerId === targetId ? replacementId : current.openerId;
      const closerId = current.closerId === targetId ? replacementId : current.closerId;
      return {
        ...current,
        openerId,
        closerId,
        pinnedIds: withoutEndPins(
          current.pinnedIds?.map((item) => (item === targetId ? replacementId : item)),
          openerId,
          closerId,
        ),
        keptIds: normalizeKeptIds(
          current.keptIds?.map((item) => (item === targetId ? replacementId : item)),
        ),
        // Replacement enters the performance — drop exclude on both ids.
        excludedIds: normalizeExcludedIds(
          current.excludedIds?.filter(
            (item) => item !== targetId && item !== replacementId,
          ),
        ),
        tracks,
      };
    });
    setReplaceFor(null);
    setExchangeFor(null);
    setStatus(t("builder.status.replaced"));
  }

  function replaceFromLibrary(targetId: string, row: LibraryRow) {
    const target = draft.tracks.find((track) => track.id === targetId);
    if (!target) return;
    const incoming = libraryTrackToSetTrack(row, target.phase, target.role, t);
    setDraft((current) => {
      const tracks = swapIntoSlot(
        [...current.tracks, incoming],
        targetId,
        incoming.id,
        t,
      );
      const openerId = current.openerId === targetId ? incoming.id : current.openerId;
      const closerId = current.closerId === targetId ? incoming.id : current.closerId;
      return {
        ...current,
        openerId,
        closerId,
        pinnedIds: withoutEndPins(
          current.pinnedIds?.map((item) => (item === targetId ? incoming.id : item)),
          openerId,
          closerId,
        ),
        keptIds: normalizeKeptIds(
          current.keptIds?.map((item) => (item === targetId ? incoming.id : item)),
        ),
        excludedIds: normalizeExcludedIds(
          current.excludedIds?.filter((item) => item !== targetId && item !== incoming.id),
        ),
        tracks,
      };
    });
    setReplaceFor(null);
    setExchangeFor(null);
    setStatus(
      t("builder.status.replacedFromLibrary", { name: incoming.name, target: target.name }),
    );
  }

  function replaceFromPool(targetId: string, poolTrack: SourcePoolTrack) {
    const target = draft.tracks.find((track) => track.id === targetId);
    if (!target) return;
    const incoming: SetTrack = {
      id: poolTrack.id,
      name: poolTrack.name,
      artists: poolTrack.artists,
      album: poolTrack.album,
      durationMs: poolTrack.durationMs,
      uri: poolTrack.uri,
      externalUrl: poolTrack.externalUrl,
      imageUrl: poolTrack.imageUrl,
      phase: target.phase,
      role: target.role,
      transition: "unset",
      bpm: poolTrack.bpm || poolTrack.catalogBpm || "",
      keyCamelot: poolTrack.keyCamelot || poolTrack.catalogKey || "",
      energy: poolTrack.energy,
      energyLevel: poolTrack.energyLevel,
      energySource: poolTrack.energySource,
      filePath: poolTrack.filePath,
      source: poolTrack.source,
      note: "",
      comment: "",
      why: "",
      safetyAlt: "",
    };
    setDraft((current) => {
      const existing = current.tracks.find((track) => track.id === incoming.id);
      const tracks = swapIntoSlot(
        existing ? current.tracks : [...current.tracks, incoming],
        targetId,
        incoming.id,
        t,
      );
      const openerId = current.openerId === targetId ? incoming.id : current.openerId;
      const closerId = current.closerId === targetId ? incoming.id : current.closerId;
      return {
        ...current,
        openerId,
        closerId,
        pinnedIds: withoutEndPins(
          current.pinnedIds?.map((item) => (item === targetId ? incoming.id : item)),
          openerId,
          closerId,
        ),
        keptIds: normalizeKeptIds(
          current.keptIds?.map((item) => (item === targetId ? incoming.id : item)),
        ),
        excludedIds: normalizeExcludedIds(
          current.excludedIds?.filter((item) => item !== targetId && item !== incoming.id),
        ),
        tracks,
      };
    });
    setReplaceFor(null);
    setExchangeFor(null);
    setStatus(
      t("builder.status.replacedFromLibrary", { name: incoming.name, target: target.name }),
    );
  }

  function playLibraryRow(row: LibraryRow) {
    playLibraryTrack(libraryTrackToSetTrack(row, "open", "groove", t));
  }

  /** Exchange drawer: preview a playlist-pool track that is not yet in the set. */
  function playPoolTrack(poolTrack: SourcePoolTrack) {
    const wantPath = poolTrack.filePath?.trim() || "";
    const wantTitle = poolTrack.name.trim().toLowerCase();
    const wantArtist = (poolTrack.artists[0] || "").trim().toLowerCase();
    // Pool rows sometimes lack a usable path; borrow the stick file from the library.
    const fromLibrary = libraryRows.find((row) => {
      const path = row.stick?.filePath?.trim();
      if (!path) return false;
      if (wantPath && path === wantPath) return true;
      return (
        row.title.trim().toLowerCase() === wantTitle &&
        (row.artist || "").trim().toLowerCase() === wantArtist
      );
    });
    const filePath = fromLibrary?.stick?.filePath?.trim() || wantPath;
    const imageUrl =
      poolTrack.imageUrl ||
      (fromLibrary ? libraryTrackToSetTrack(fromLibrary, "open", "groove", t).imageUrl : null);
    playLibraryTrack({
      id: poolTrack.id,
      name: poolTrack.name,
      artists: poolTrack.artists,
      album: poolTrack.album || fromLibrary?.stick?.album || "",
      durationMs: poolTrack.durationMs || fromLibrary?.stick?.durationMs || 0,
      uri: filePath || poolTrack.uri,
      externalUrl: poolTrack.externalUrl,
      imageUrl,
      phase: "open",
      role: "groove",
      transition: "unset",
      bpm: poolTrack.bpm || poolTrack.catalogBpm || fromLibrary?.bpm || "",
      keyCamelot: poolTrack.keyCamelot || poolTrack.catalogKey || fromLibrary?.key || "",
      energy: poolTrack.energy ?? fromLibrary?.energy,
      energyLevel: poolTrack.energyLevel,
      energySource: poolTrack.energySource,
      filePath,
      source: poolTrack.source ?? "rekordbox",
      note: "",
      comment: "",
      why: "",
      safetyAlt: "",
    });
  }

  async function matchStreamingLinks() {
    const pending = draft.tracks.filter(
      (track) => !track.externalUrl && track.name.trim(),
    );
    if (!pending.length) {
      setStatus(t("builder.status.allHaveLinks"));
      return;
    }
    setMatchingLinks(true);
    setStatus(t("builder.status.searchingLinks", { done: 0, total: pending.length }));
    const patches = new Map<
      string,
      { externalUrl: string; imageUrl: string | null }
    >();
    let found = 0;
    let failed = 0;
    let firstError = "";
    try {
      for (let i = 0; i < pending.length; i += 4) {
        const chunk = pending.slice(i, i + 4);
        await Promise.all(
          chunk.map(async (track) => {
            const artist = track.artists.filter(
              (name) => name && name !== "Unknown" && name !== "Tidal",
            );
            const query = `${artist.join(" ")} ${track.name}`.trim();
            const response = await fetch(
              `/api/search?q=${encodeURIComponent(query)}&market=DE`,
            );
            if (!response.ok) {
              failed += 1;
              if (!firstError) {
                const body = (await response.json().catch(() => null)) as {
                  error?: string;
                } | null;
                firstError = body?.error ?? "";
              }
              return;
            }
            const data = (await response.json()) as {
              tracks?: Array<{
                name: string;
                artists: string[];
                externalUrl: string;
                imageUrl: string | null;
              }>;
            };
            const match = pickStreamingMatch(
              { name: track.name, artists: track.artists },
              data.tracks ?? [],
            );
            if (!match) return;
            found += 1;
            patches.set(track.id, {
              externalUrl: match.externalUrl,
              imageUrl: match.imageUrl,
            });
          }),
        );
        setStatus(
          t("builder.status.searchingLinks", {
            done: Math.min(i + 4, pending.length),
            total: pending.length,
          }),
        );
      }
      // The search itself failed (e.g. no credentials): say so instead of "no match".
      if (failed === pending.length) {
        throw new Error(firstError || t("builder.fail.spotifySearch"));
      }
      setDraft((current) => ({
        ...current,
        tracks: current.tracks.map((track) => {
          const patch = patches.get(track.id);
          if (!patch) return track;
          // Keep an existing cover (e.g. from the stick) unless Spotify has one.
          return {
            ...track,
            externalUrl: patch.externalUrl,
            imageUrl: patch.imageUrl ?? track.imageUrl,
          };
        }),
      }));
      setStatus(
        found
          ? t("builder.status.linksSet", { found, missing: pending.length - found })
          : t("builder.status.noLink"),
      );
    } catch (err) {
      fail(
        "library",
        errorText(err, t, "builder.fail.spotifySearch"),
        t("builder.fail.spotifySearchHint"),
      );
    } finally {
      setMatchingLinks(false);
    }
  }

  function openSaveSetup() {
    setSettingsOpen(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        saveSetupAnchor.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });
  }

  function saveSetup() {
    const name = draft.title.trim() || t("builder.setups.fallbackName");
    if (name !== draft.title) {
      setDraft((current) => ({ ...current, title: name }));
    }
    const nextDraft = name === draft.title ? draft : { ...draft, title: name };
    const nextSetup: SavedSetup = {
      id:
        setups.find((item) => item.name === name)?.id ||
        `setup-${Date.now().toString(36)}`,
      name,
      savedAt: new Date().toISOString(),
      draft: nextDraft,
    };
    const next = [
      nextSetup,
      ...setups.filter((item) => item.id !== nextSetup.id && item.name !== name),
    ];
    const stored = writeSetups(next);
    setSelectedSetup(nextSetup.id);
    if (!stored) {
      fail("settings", t("builder.fail.setupStorage"), t("builder.fail.setupStorageHint"));
      return;
    }
    clearNotice();
    setStatus(t("builder.status.setupSaved", { name }));
  }

  function loadSetup(id = selectedSetup) {
    const setup = setups.find((item) => item.id === id);
    if (!setup) return;
    const hydrated = hydrateDraft(setup.draft);
    if (!hydrated) return;
    const next = {
      ...hydrated,
      title: hydrated.title.trim() || setup.name,
    };
    setDraft(next);
    setSortUndo(null);
    setTrimUndo(null);
    setReplaceUndo(null);
    setAutomationUndo(null);
    setFocusTrackId(null);
    const needsStick =
      !stickReady && next.tracks.some((track) => track.filePath?.trim());
    setStatus(
      t(
        needsStick
          ? "builder.status.setupNeedsStick"
          : "builder.status.setupLoaded",
        { name: next.title },
      ),
    );
  }

  function deleteSetup() {
    const setup = setups.find((item) => item.id === selectedSetup);
    if (!setup) return;
    const next = setups.filter((item) => item.id !== setup.id);
    writeSetups(next);
    setSelectedSetup("");
    setStatus(t("builder.status.setupDeleted", { name: setup.name }));
  }

  function downloadSetup() {
    const title = draft.title.trim() || "setform";
    const name = title.replace(/[^\w\-]+/g, "-");
    const blob = new Blob(
      [JSON.stringify({ name: title, draft }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${name}.setbuilder.json`;
    link.click();
    URL.revokeObjectURL(url);
    setStatus(t("builder.status.fileDownloaded"));
  }

  function uploadSetup(file: File | null) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as {
          name?: string;
          draft?: SetDraft;
          title?: string;
          tracks?: SetTrack[];
        };
        const incoming = parsed.draft ?? (parsed.tracks ? (parsed as SetDraft) : null);
        if (!incoming?.tracks || !incoming.title) {
          throw new Error(t("builder.fail.notSetup"));
        }
        const name = incoming.title.trim() || parsed.name || t("builder.setups.fallbackName");
        const hydrated = hydrateDraft({ ...incoming, title: name });
        if (!hydrated) {
          throw new Error(t("builder.fail.notSetup"));
        }
        setDraft(hydrated);
        setSortUndo(null);
        setTrimUndo(null);
        setReplaceUndo(null);
        setAutomationUndo(null);
        setStatus(t("builder.status.setupFromFile", { name: hydrated.title }));
      } catch (err) {
        fail(
          "settings",
          errorText(err, t, "builder.fail.file"),
          t("builder.fail.fileHint"),
        );
      }
    };
    reader.onerror = () => {
      fail("settings", t("builder.fail.file"), t("builder.fail.fileHint"));
    };
    reader.readAsText(file);
  }

  function resetSet() {
    setResetOpen(true);
  }

  function confirmReset() {
    setResetOpen(false);
    setDraft(DEFAULT_SET);
    setSortUndo(null);
    setTrimUndo(null);
    setReplaceUndo(null);
    setAutomationUndo(null);
    setFocusTrackId(null);
    setSelectedSetup("");
    setStatus(t("builder.status.reset"));
  }

  function sortSet(technique: SetSortTechnique) {
    beginWork(t("builder.status.sorting"));
    window.setTimeout(() => {
      try {
        const current = readStoredDraft();
        if (technique === "perfectPins") {
          const pins = withoutEndPins(
            current.pinnedIds,
            current.openerId,
            current.closerId,
          );
          const inPerf = new Set(
            current.tracks
              .filter((track) => track.role !== "safety")
              .map((track) => track.id),
          );
          const count = pins?.filter((id) => inPerf.has(id)).length ?? 0;
          if (count < 2) {
            endWork(t("builder.status.sorted.perfectPinsNeed"));
            return;
          }
        }
        const next = reorderDraft(current, technique);
        const changed = next.tracks.some(
          (track, index) => track.id !== current.tracks[index]?.id,
        );
        const pulled = alternativesPulledIntoPerformance(current, next);
        if (changed || pulled > 0) {
          setSortUndo(current);
        }
        setDraft(next);
        const sorted = t(`builder.status.sorted.${technique}`);
        endWork(
          pulled > 0
            ? `${sorted} ${t("builder.status.sorted.pulled", { count: pulled })}`
            : changed
              ? sorted
              : t("builder.status.sorted.unchanged"),
        );
      } catch {
        endWork(null);
        fail("playlist", t("builder.fail.sort"), t("builder.fail.sortHint"));
      }
    }, 0);
  }

  function undoSort() {
    const snapshot = sortUndo;
    if (!snapshot) return;
    setDraft(snapshot);
    setSortUndo(null);
    setStatus(t("builder.sort.undoDone"));
  }

  function reshuffleFrom(source: ReshuffleSource) {
    const current = readStoredDraft();
    const performance = performanceTracks(current.tracks);
    const choice = (() => {
      if (source === "different") {
        const playlist = playlistPoolForDraft(current, stickSets);
        if (playlist.length >= 2 && playlist.length > performance.length) {
          return { pool: playlist, fromStick: false as const, keepPlaylistPool: true };
        }
        const fallback = reshufflePoolForDraft(current, libraryRows);
        if (!fallback) return null;
        return {
          ...fallback,
          keepPlaylistPool: !fallback.fromStick,
        };
      }
      if (source === "playlist") {
        const pool = playlistPoolForDraft(current, stickSets);
        if (pool.length < 2) return null;
        return { pool, fromStick: false as const, keepPlaylistPool: true };
      }
      const pool = sourcePoolFromStickLibrary(
        source === "history" ? historyLibraryRows(stickSets) : libraryRows,
        performance,
      );
      if (pool.length < 2 || pool.length <= performance.length) return null;
      return { pool, fromStick: true as const, keepPlaylistPool: false };
    })();
    if (!choice) {
      setStatus(t("builder.status.reshuffle.unavailable"));
      return;
    }
    const confirmKey =
      source === "history"
        ? "builder.pool.historyConfirm"
        : source === "collection"
          ? "builder.pool.collectionConfirm"
          : choice.fromStick
            ? "builder.tool.reshuffleConfirmStick"
            : "builder.tool.reshuffleConfirm";
    setPendingReshuffle({
      pool: choice.pool,
      keepPlaylistPool: choice.keepPlaylistPool,
      body: t(confirmKey, { pool: choice.pool.length }),
    });
  }

  function confirmReshuffle() {
    const pending = pendingReshuffle;
    if (!pending) return;
    setPendingReshuffle(null);
    const before = readStoredDraft();
    beginWork(t("builder.status.reshuffling"));
    const pool = pending.pool;
    const keepPlaylistPool = pending.keepPlaylistPool;
    window.setTimeout(() => {
      try {
        const next = reshuffleDraftFromPool(
          { ...before, sourcePool: pool },
          t,
        );
        // Stick library/history draws must not overwrite a stored playlist pool.
        setDraft(
          keepPlaylistPool
            ? next
            : { ...next, sourcePool: before.sourcePool },
        );
        setAutomationUndo({ kind: "reshuffle", draft: before });
        setSortUndo(null);
        setTrimUndo(null);
        setFocusTrackId(null);
        endWork(
          t("builder.status.reshuffle.done", {
            pool: pool.length,
            tracks: next.tracks.filter((track) => track.role !== "safety").length,
          }),
        );
      } catch {
        endWork(null);
        fail("playlist", t("builder.fail.reshuffle"), t("builder.fail.reshuffleHint"));
      }
    }, 0);
  }

  function undoAutomation() {
    if (!automationUndo) return;
    const kind = automationUndo.kind;
    setDraft(automationUndo.draft);
    setAutomationUndo(null);
    setStatus(
      t(kind === "extract" ? "builder.extract.undoDone" : "builder.reshuffle.undoDone"),
    );
  }

  async function runEnergyScan(
    targets: SetTrack[],
    options: {
      /** Write the level into the MP3. Background scans only update the draft. */
      write: boolean;
      /** Directory with write permission. Null keeps the draft update and counts a skip. */
      writeRoot: Awaited<ReturnType<typeof loadPersistedStickHandle>>;
      /** Read root. Falls back to the remembered stick when null. */
      root: Awaited<ReturnType<typeof loadPersistedStickHandle>>;
      reuseTags: boolean;
      active?: () => boolean;
      setId?: string | null;
    },
  ): Promise<boolean> {
    const job = ++energyJob.current;
    setAnalyzingEnergy(true);
    let done = 0;
    let skipped = 0;
    let errors = 0;
    let setCount = 0;
    let written = 0;
    let lastLevel: number | null = null;
    let scanPhase: EnergyScan["phase"] = options.reuseTags ? "tags" : "measure";
    const scanSetId =
      options.setId !== undefined ? options.setId : lastLoadedStickSetId.current;
    const reasons = new Map<string, number>();
    const total = targets.length;
    const alive = () =>
      energyJob.current === job &&
      !isRunningWorkCancelled() &&
      (options.active?.() ?? true);
    // Declared before `line`: the first paint reads it immediately.
    const paint = { at: 0 };

    const reportScan = () => {
      if (!alive()) return;
      setEnergyScan({ done, total, phase: scanPhase, setId: scanSetId });
    };

    const line = (final: boolean) => {
      reportScan();
      if (!alive() || !shouldPaint(paint, final)) return;
      if (final && total === 1 && lastLevel != null && errors === 0) {
        setStatus(
          t(written > 0 ? "builder.energy.oneWritten" : "builder.energy.one", {
            name: targets[0]?.name ?? "",
            level: lastLevel,
          }),
        );
        return;
      }
      const base = final
        ? t(options.write ? "builder.energy.done" : "builder.energy.measured", {
            set: setCount,
            written,
            skipped,
            errors,
          })
        : t("builder.energy.progress", { done, total, skipped, errors });
      setStatus(energyStatusLine(base, reasons));
    };
    line(false);

    const pending = new Map<
      string,
      { energy: number; source: "tag" | "measured"; filePath: string }
    >();
    const scanned = new Map<
      string,
      { energy: number; source: "tag" | "measured"; filePath: string }
    >();
    const batchSize = total === 1 ? 1 : total > 24 ? 16 : 8;

    function flush(force: boolean) {
      if (pending.size === 0) return;
      // A newer scan must not throw away levels this one already finished.
      // Those fill gaps only, so they cannot overwrite the newer result.
      if (!force && (!alive() || pending.size < batchSize)) return;
      const batch = new Map(pending);
      pending.clear();
      const mode = alive() ? "replace" : "fill";
      setDraft((current) => applyMeasuredEnergy(current, batch, mode));
      setStickSets((current) =>
        applyMeasuredEnergyToStickSets(current, batch, mode, scanSetId),
      );
    }

    const remember = (
      id: string,
      energy: number,
      source: "tag" | "measured",
      filePath: string,
    ) => {
      lastLevel = energy;
      const hit = { energy, source, filePath };
      pending.set(id, hit);
      scanned.set(id, hit);
      flush(false);
    };

    const noteSkip = (key: MessageKey) => {
      skipped += 1;
      const message = t(key);
      reasons.set(message, (reasons.get(message) ?? 0) + 1);
    };

    const writeLevel = async (
      file: File,
      handle: StickTrackFile["handle"],
      path: string,
      energy: number,
    ) => {
      if (!alive()) return;
      if (!options.write) return;
      if (!handle || !options.writeRoot) {
        noteSkip("builder.energy.skipNoFile");
        return;
      }
      if (!isWritableMp3(file, path)) {
        noteSkip("builder.energy.skipNotMp3");
        return;
      }
      scanPhase = "write";
      reportScan();
      if (!alive()) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!alive()) return;
      const tagged = writeEnergy(bytes, energy);
      await writeVerifiedStickFileBytes(handle, tagged, {
        root: options.writeRoot,
        relativePath: path,
      });
      written += 1;
    };

    try {
      for (const track of targets) {
        if (!alive()) return false;
        const path = track.filePath!.trim();
        try {
          const resolved = await resolveTrackAudio(path, options.writeRoot ?? options.root);
          if (!alive()) return false;
          if (!resolved) {
            noteSkip("builder.energy.skipNoFile");
            done += 1;
            line(false);
            await yieldToUi();
            continue;
          }

          const pathKey = track.filePath?.trim();
          const draftTracks = readStoredDraft().tracks;
          const latest =
            draftTracks.find((item) => item.id === track.id) ??
            (pathKey
              ? draftTracks.find((item) => item.filePath?.trim() === pathKey)
              : undefined) ??
            track;
          if (options.reuseTags && hasKnownEnergy(latest) && latest.energyLevel != null) {
            remember(
              track.id,
              latest.energyLevel,
              latest.energySource === "tag" ? "tag" : "measured",
              path,
            );
            setCount += 1;
            await writeLevel(resolved.file, resolved.handle, path, latest.energyLevel);
            if (!alive()) return false;
            done += 1;
            line(false);
            await yieldToUi();
            continue;
          }

          if (options.reuseTags) {
            const tagged = await energyTagFromFile(resolved.file);
            if (tagged != null) {
              remember(track.id, tagged, "tag", path);
              setCount += 1;
              done += 1;
              line(false);
              await yieldToUi();
              continue;
            }
            if (!alive()) return false;
          }

          scanPhase = "measure";
          reportScan();
          const energy = await analyzeFileEnergy(resolved.file);
          remember(track.id, energy, "measured", path);
          if (!alive()) return false;
          setCount += 1;

          await writeLevel(resolved.file, resolved.handle, path, energy);
          if (!alive()) return false;
        } catch (error) {
          errors += 1;
          const message = energyScanFailure(error, t);
          reasons.set(message, (reasons.get(message) ?? 0) + 1);
        }
        done += 1;
        line(false);
        await yieldToUi();
      }
      flush(true);
      line(true);
      return alive();
    } finally {
      flush(true);
      if (scanned.size) {
        const finishedIds = new Set(scanned.keys());
        const finished = targets
          .filter((track) => finishedIds.has(track.id))
          .map((track) => {
            const hit = scanned.get(track.id);
            return hit
              ? { ...track, energyLevel: hit.energy, energySource: hit.source, filePath: hit.filePath }
              : track;
          });
        void persistFinishedEnergyScans(options.writeRoot ?? options.root, finished, finishedIds).catch(
          () => undefined,
        );
      }
      if (energyJob.current === job) {
        setAnalyzingEnergy(false);
        setEnergyScan(null);
        if (!alive()) setStatus(t("builder.energy.cancelled"));
      }
    }
  }

  function energyTargets() {
    const withPath = readStoredDraft().tracks.filter((track) => track.filePath?.trim());
    return {
      withPath,
      missing: withPath.filter((track) => !hasKnownEnergy(track)),
      known: withPath.filter((track) => hasKnownEnergy(track)),
    };
  }

  async function stickForEnergy() {
    const live =
      (stickRootRef.current as PersistableDir | null) ?? savedVolumeHandle();
    const stick = live ?? (await loadPersistedStickHandle().catch(() => null));
    if (!stick && stickFileCount() === 0) {
      setStatus(t("builder.energy.noStick"));
      return undefined;
    }
    return stick;
  }

  function adoptStickSets(next: RekordboxStickSet[]) {
    setStickEnergyTagsReady(false);
    setStickCuesReady(false);
    setStickSets((current) => {
      const withEnergy = preserveKnownEnergy(current, next);
      const merged = preserveKnownCues(current, withEnergy);
      queueMicrotask(() => {
        void (async () => {
          const stick =
            (stickRootRef.current as PersistableDir | null) ??
            savedVolumeHandle() ??
            (await loadPersistedStickHandle().catch(() => null));
          let ready = merged;
          if (stick) {
            const cueCached = await applyPersistedCueCache(merged, stick).catch(() => null);
            if (cueCached) {
              ready = cueCached;
              setStickSets(ready);
            }
          }
          // Magic Cue starts cue reads as soon as the library is open. Do not
          // wait for energy tags or the energy cache before that pass.
          if (stickCuesFullyKnown(ready)) setStickCuesReady(true);
          const cueHydrate = hydrateStickSetCues(ready);
          if (stick) {
            const energyCached = await applyPersistedEnergyCache(ready, stick).catch(() => null);
            if (energyCached) {
              ready = energyCached.sets;
              stickEnergyCheckedPaths.current = energyCached.energyCheckedPaths;
              setStickSets((current) => preserveKnownCues(current, ready));
            } else {
              stickEnergyCheckedPaths.current = new Set();
            }
          } else {
            stickEnergyCheckedPaths.current = new Set();
          }
          await Promise.all([hydrateStickSetEnergy(ready), cueHydrate]);
        })();
      });
      return merged;
    });
  }

  async function hydrateStickSetEnergy(sets: RekordboxStickSet[]): Promise<boolean> {
    const gen = ++stickEnergyHydrate.current;
    const paint = { at: 0 };
    let held = false;
    const tracks = sets.flatMap((set) => set.tracks);
    try {
      const stick =
        (stickRootRef.current as PersistableDir | null) ??
        savedVolumeHandle() ??
        (await loadPersistedStickHandle().catch(() => null));
      if (!stick || gen !== stickEnergyHydrate.current) return gen === stickEnergyHydrate.current;
      const skip = stickEnergyCheckedPaths.current;
      const pending = tracks.filter(
        (track) =>
          Boolean(track.filePath?.trim()) &&
          !hasKnownEnergy(track) &&
          !skip.has(track.filePath.trim()),
      );
      const measured = await missingStickEnergyFromFiles(
        sets,
        stick,
        (done, total, levels) => {
          if (gen !== stickEnergyHydrate.current || total <= 0) return;
          if (!held) {
            held = true;
            beginWork(t("builder.stick.tags", { done, total }));
            setEnergyScan({ done, total, phase: "tags", setId: null });
          }
          if (!shouldPaint(paint, done === total)) return;
          setEnergyScan({ done, total, phase: "tags", setId: null });
          setStatus(t("builder.stick.tags", { done, total }));
          if (!levels?.size) return;
          const partial = taggedEnergyFromLevels(tracks, levels);
          if (partial.size) {
            setStickSets((current) =>
              applyMeasuredEnergyToStickSets(current, partial, "fill"),
            );
          }
        },
        skip,
      );
      const finished = pending.map((track) => {
        const hit = measured.get(track.id);
        return hit
          ? { ...track, energyLevel: hit.energy, energySource: hit.source }
          : track;
      });
      void persistFinishedEnergyScans(
        stick,
        finished,
        new Set(finished.map((track) => track.id)),
      ).catch(() => undefined);
      if (gen !== stickEnergyHydrate.current) return false;
      if (measured.size) {
        setStickSets((current) => applyMeasuredEnergyToStickSets(current, measured, "fill"));
      }
      return true;
    } finally {
      if (gen === stickEnergyHydrate.current) {
        setStickEnergyTagsReady(true);
        setEnergyScan((current) =>
          current?.phase === "tags" && current.setId == null ? null : current,
        );
        if (held) endWork(t("builder.stick.ready"));
      } else if (held) {
        cancelWork();
      }
    }
  }

  async function hydrateStickSetCues(sets: RekordboxStickSet[]) {
    const gen = ++stickCueHydrate.current;
    const paint = { at: 0 };
    let held = false;
    try {
      const stick =
        (stickRootRef.current as PersistableDir | null) ??
        savedVolumeHandle() ??
        (await loadPersistedStickHandle().catch(() => null));
      if (!stick || gen !== stickCueHydrate.current) return;
      const inputs = unreadStickTracksForCues(sets);
      const unreadPaths = new Set(inputs.map((track) => track.filePath));
      const cached = uniqueStickCueTracks(sets).filter((track) => !unreadPaths.has(track.filePath));
      const io = stickPlaylistMagicIo(stick, {
        isCancelled: () => gen !== stickCueHydrate.current,
      });
      if (!inputs.length) {
        if (cached.length) {
          void scanStickCuesWithCache(stick, cached, io).then((hits) => {
            if (gen !== stickCueHydrate.current) return;
            const presence = new Map<string, boolean>();
            const details = new Map<
              string,
              { cues: { slot: number; timeMs: number; name: string; endMs?: number }[] | null }
            >();
            for (const [path, hit] of hits) {
              presence.set(path, hit.hasCues);
              details.set(path, { cues: hit.cues ? [...hit.cues] : null });
            }
            if (presence.size) {
              setStickSets((current) => applyCuePresenceToStickSets(current, presence));
              void persistFinishedCueScans(stick, cached, presence, details).catch(() => undefined);
            }
          });
        }
        return;
      }
      const hits = await readPlaylistCueScan(inputs, io, (done, total, map) => {
        if (gen !== stickCueHydrate.current || total <= 0) return;
        if (!held) {
          held = true;
          beginWork(t("builder.stick.cues", { done, total }));
          setCueScan({ done, total, setId: null });
        }
        if (!shouldPaint(paint, done === total)) return;
        setCueScan({ done, total, setId: null });
        setStatus(t("builder.stick.cues", { done, total }));
        if (map?.size) {
          setStickSets((current) => applyCuePresenceToStickSets(current, new Map(map)));
        }
      });
      const presence = new Map<string, boolean>();
      const details = new Map<
        string,
        { cues: { slot: number; timeMs: number; name: string; endMs?: number }[] | null }
      >();
      for (const [path, hit] of hits) {
        presence.set(path, hit.hasCues);
        details.set(path, { cues: hit.cues ? [...hit.cues] : null });
      }
      if (presence.size) {
        if (gen === stickCueHydrate.current) {
          setStickSets((current) => applyCuePresenceToStickSets(current, presence));
        }
        void persistFinishedCueScans(stick, inputs, presence, details).catch(() => undefined);
      }
      if (cached.length) {
        void scanStickCuesWithCache(stick, cached, io).then((verified) => {
          if (gen !== stickCueHydrate.current) return;
          const nextPresence = new Map<string, boolean>();
          const nextDetails = new Map<
            string,
            { cues: { slot: number; timeMs: number; name: string; endMs?: number }[] | null }
          >();
          for (const [path, hit] of verified) {
            nextPresence.set(path, hit.hasCues);
            nextDetails.set(path, { cues: hit.cues ? [...hit.cues] : null });
          }
          if (nextPresence.size) {
            setStickSets((current) => applyCuePresenceToStickSets(current, nextPresence));
            void persistFinishedCueScans(stick, cached, nextPresence, nextDetails).catch(() => undefined);
          }
        });
      }
      if (gen !== stickCueHydrate.current) return;
    } finally {
      if (gen === stickCueHydrate.current) {
        setStickCuesReady(true);
        setCueScan((current) => (current?.setId == null ? null : current));
        if (held) endWork(t("builder.stick.ready"));
      } else if (held) {
        cancelWork();
      }
    }
  }

  async function readEnergyTags() {
    const { withPath } = energyTargets();
    if (!withPath.length) {
      setStatus(t("builder.energy.noFile"));
      return;
    }
    setAnalyzingEnergy(true);
    await queueHeavy(
      () => readEnergyTagsNow(withPath, lastLoadedStickSetId.current),
      {
        operation: "energy-tags",
        key: withPath.map((track) => track.filePath || track.id).join("|"),
        label: t("builder.work.energyTags"),
        target: trackCount(withPath.length, t),
      },
    ).finally(() => setAnalyzingEnergy(false));
  }

  async function readEnergyTagsNow(
    withPath: SetTrack[],
    setId: string | null = lastLoadedStickSetId.current,
  ) {
    const job = ++energyJob.current;
    setAnalyzingEnergy(true);
    const alive = () => energyJob.current === job && !isRunningWorkCancelled();
    const scanSetId = setId;
    const total = withPath.length;
    const report = (done: number) => {
      if (!alive()) return;
      setEnergyScan({ done, total, phase: "tags", setId: scanSetId });
    };
    try {
      const stick = await stickForEnergy();
      if (stick === undefined) return;
      const levels = new Map<string, number>();
      let done = 0;
      const paint = { at: 0 };
      report(0);
      setStatus(t("builder.energy.tags", { done: 0, total }));
      for (const track of withPath) {
        if (!alive()) return;
        const path = track.filePath!.trim();
        try {
          const resolved = await resolveTrackAudio(path, stick);
          if (resolved) {
            const energy = await energyTagFromFile(resolved.file);
            if (energy != null) levels.set(track.id, energy);
          }
        } catch {
          // An unreadable file keeps the level already in the set.
        }
        done += 1;
        report(done);
        if (alive() && shouldPaint(paint, done === total)) {
          setStatus(t("builder.energy.tags", { done, total }));
        }
        await yieldToUi();
      }
      if (!alive()) return;
      const measured = new Map(
        [...levels].map(([id, energy]) => {
          const path =
            withPath.find((track) => track.id === id)?.filePath?.trim() ?? "";
          return [id, { energy, source: "tag" as const, filePath: path }];
        }),
      );
      setDraft(applyMeasuredEnergy(readStoredDraft(), measured, "replace"));
      setStickSets((current) =>
        applyMeasuredEnergyToStickSets(current, measured, "replace", scanSetId),
      );
      const finished = withPath.map((track) => {
        const energy = levels.get(track.id);
        return energy != null
          ? { ...track, energyLevel: energy, energySource: "tag" as const }
          : track;
      });
      void persistFinishedEnergyScans(
        stick,
        finished,
        new Set(finished.map((track) => track.id)),
      ).catch(() => undefined);
      setStatus(t("builder.energy.tagsDone", { found: levels.size, total }));
    } finally {
      if (energyJob.current === job) {
        setAnalyzingEnergy(false);
        setEnergyScan(null);
      }
    }
  }

  async function startMeasureScan(
    targets: SetTrack[],
    mode: "missing" | "all",
    setId: string | null,
    queueKey: string,
    targetLabel: string,
  ) {
    const stick = await stickForEnergy();
    if (stick === undefined) return;
    // Only "Fehlende messen" / measure-missing writes levels into MP3s
    // (same writeEnergy path as "In MP3 schreiben"). "Alle neu berechnen"
    // stays measure-only so a full remeasure does not rewrite every file.
    const writeMissing = mode === "missing";
    const writeRoot =
      writeMissing && stick ? await ensureStickWriteAccess(stick) : null;
    const denied = writeMissing && Boolean(stick) && !writeRoot;
    if (denied) setStatus(t("builder.energy.denied"));
    if (writeRoot) requestPreviewPause();
    setAnalyzingEnergy(true);
    await queueHeavy(
      async () => {
        const finished = await runEnergyScan(targets, {
          write: Boolean(writeRoot),
          writeRoot,
          reuseTags: mode === "missing",
          root: writeRoot ?? stick,
          setId,
        });
        if (denied && finished) setStatus(t("builder.energy.denied"));
      },
      {
        operation: "energy-measure",
        key: queueKey,
        label: t(
          mode === "missing"
            ? "builder.work.energyMissing"
            : "builder.work.energyAll",
        ),
        target: targetLabel,
      },
    ).finally(() => setAnalyzingEnergy(false));
  }

  async function measureEnergy(mode: "missing" | "all") {
    const { withPath, missing } = energyTargets();
    if (!withPath.length) {
      setStatus(t("builder.energy.noFile"));
      return;
    }
    const targets = mode === "missing" ? missing : withPath;
    if (!targets.length) {
      setStatus(t("builder.energy.noneMissing"));
      return;
    }
    await startMeasureScan(
      targets,
      mode,
      lastLoadedStickSetId.current,
      `${mode}:${targets.map((track) => track.filePath || track.id).join("|")}`,
      trackCount(targets.length, t),
    );
  }

  function playlistEnergyTargets(set: RekordboxStickSet) {
    const withPath = stickSetEnergyTargets(set);
    return {
      withPath,
      missing: withPath.filter((track) => !hasKnownEnergy(track)),
      known: withPath.filter((track) => hasKnownEnergy(track)),
    };
  }

  async function readPlaylistEnergyTags(set: RekordboxStickSet) {
    const { withPath } = playlistEnergyTargets(set);
    if (!withPath.length) {
      setStatus(t("builder.energy.noFile"));
      return;
    }
    setAnalyzingEnergy(true);
    await queueHeavy(
      () => readEnergyTagsNow(withPath, set.id),
      {
        operation: "energy-tags",
        key: `playlist:${set.id}`,
        label: t("builder.work.energyTags"),
        target: set.name,
      },
    ).finally(() => setAnalyzingEnergy(false));
  }

  async function measurePlaylistEnergy(
    set: RekordboxStickSet,
    mode: "missing" | "all",
  ) {
    const { withPath, missing } = playlistEnergyTargets(set);
    if (!withPath.length) {
      setStatus(t("builder.energy.noFile"));
      return;
    }
    const targets = mode === "missing" ? missing : withPath;
    if (!targets.length) {
      setStatus(t("builder.energy.noneMissing"));
      return;
    }
    await startMeasureScan(
      targets,
      mode,
      set.id,
      `playlist:${mode}:${set.id}`,
      set.name,
    );
  }

  async function writePlaylistEnergy(set: RekordboxStickSet) {
    const { known } = playlistEnergyTargets(set);
    if (!known.length) {
      setStatus(t("builder.energy.noneKnown"));
      return;
    }
    const stick = await stickForEnergy();
    if (stick === undefined || !stick) {
      setStatus(t("builder.energy.noStick"));
      return;
    }
    const writeRoot = await ensureStickWriteAccess(stick);
    if (!writeRoot) {
      setStatus(t("builder.energy.denied"));
      return;
    }
    setAnalyzingEnergy(true);
    await queueHeavy(
      () => writeEnergyNow(known, writeRoot, set.id),
      {
        operation: "energy-write",
        key: `playlist:${set.id}`,
        label: t("builder.work.energyWrite"),
        target: set.name,
      },
    ).finally(() => setAnalyzingEnergy(false));
  }

  function patchDraftCuesFromMagic(written: readonly PlaylistMagicWrite[]) {
    if (!written.length) return;
    const byPath = new Map(written.map((item) => [item.filePath, item.cues]));
    setDraft((current) => ({
      ...current,
      tracks: current.tracks.map((track) => {
        const path = track.filePath?.trim() || "";
        const cues = path ? byPath.get(path) : undefined;
        return cues ? { ...track, cues } : track;
      }),
    }));
    setLibraryPreview((current) => {
      if (!current) return current;
      const path = current.filePath?.trim() || "";
      const cues = path ? byPath.get(path) : undefined;
      return cues ? { ...current, cues } : current;
    });
  }

  function playlistMagicStatus(
    result: { written: readonly PlaylistMagicWrite[]; failed: number },
    pass: PlaylistMagicPass,
    skippedExisting = 0,
  ) {
    const passLabel = pass === "out" ? t("library.stick.magicOut") : t("library.stick.magicMix");
    if (!result.written.length) {
      setStatus(
        result.failed
          ? t("library.stick.magicFailed", { failed: String(result.failed) })
          : t("library.stick.magicNone"),
      );
      return;
    }
    const done =
      skippedExisting > 0
        ? t("library.stick.magicDoneSkip", {
            written: String(result.written.length),
            skipped: String(skippedExisting),
            pass: passLabel,
          })
        : t("library.stick.magicDone", {
            written: String(result.written.length),
            pass: passLabel,
          });
    setStatus(
      result.failed
        ? `${done} ${t("library.stick.magicFailed", { failed: String(result.failed) })}`
        : done,
    );
  }

  function patchStickCuePresence(presence: ReadonlyMap<string, boolean>, setId?: string) {
    if (!presence.size) return;
    setStickSets((current) => applyCuePresenceToStickSets(current, presence, setId));
  }

  async function playlistMagicReadRoot() {
    const stick = await stickForEnergy();
    if (stick === undefined || !stick) {
      setStatus(t("library.stick.magicNoStick"));
      return null;
    }
    return stick;
  }

  async function playlistMagicWriteRoot() {
    const stick = await playlistMagicReadRoot();
    if (!stick) return null;
    const writeRoot = await ensureStickWriteAccess(stick);
    if (!writeRoot) {
      setStatus(t("library.stick.magicNoStick"));
      return null;
    }
    return writeRoot;
  }

  async function readPlaylistCues(set: RekordboxStickSet) {
    const inputs = stickTracksForMagic(set.tracks);
    if (!inputs.length) {
      setStatus(t("library.stick.magicNoFile"));
      return;
    }
    const root = await playlistMagicReadRoot();
    if (!root) return;
    const io = stickPlaylistMagicIo(root, {
      yieldEach: yieldToUi,
      isCancelled: isRunningWorkCancelled,
    });
    await queueHeavy(
      async () => {
        const hits = await readPlaylistCueScan(inputs, io, (done, total) => {
          setCueScan({ done, total, setId: set.id });
        });
        const presence = new Map<string, boolean>();
        const details = new Map<
          string,
          { cues: { slot: number; timeMs: number; name: string; endMs?: number }[] | null }
        >();
        for (const [path, hit] of hits) {
          presence.set(path, hit.hasCues);
          details.set(path, { cues: hit.cues ? [...hit.cues] : null });
        }
        patchStickCuePresence(presence, set.id);
        void persistFinishedCueScans(root, inputs, presence, details).catch(() => undefined);
        const coverage = { known: [...presence.values()].filter(Boolean).length, total: presence.size };
        setStatus(
          t("library.stick.magicReadDone", {
            known: String(coverage.known),
            total: String(coverage.total),
          }),
        );
      },
      {
        operation: "magic-cues",
        key: `magic:read:${set.id}`,
        label: t("library.stick.magicRead"),
        target: set.name,
      },
    ).finally(() => setCueScan(null));
  }

  async function writePlaylistMagicMode(
    set: RekordboxStickSet,
    pass: PlaylistMagicPass,
    mode: "missing" | "all",
  ) {
    const withPath = set.tracks.filter((track) => track.filePath.trim());
    const targets =
      mode === "missing" ? withPath.filter((track) => !hasKnownCues(track)) : withPath;
    const inputs = stickTracksForMagic(targets);
    if (!withPath.length) {
      setStatus(t("library.stick.magicNoFile"));
      return;
    }
    if (!inputs.length) {
      setStatus(t("library.stick.magicNoneMissing"));
      return;
    }
    const root = await playlistMagicWriteRoot();
    if (!root) return;
    const io = stickPlaylistMagicIo(root, {
      yieldEach: yieldToUi,
      isCancelled: isRunningWorkCancelled,
    });
    await queueHeavy(
      async () => {
        const scan = await scanPlaylistMagic(inputs, io);
        const ready = tracksForPlaylistMagicWrite(scan, mode === "missing" ? "skip" : "replace");
        if (!ready.length) {
          setStatus(
            mode === "missing" ? t("library.stick.magicNoneMissing") : t("library.stick.magicNone"),
          );
          return;
        }
        const result = await writePlaylistMagic(ready, pass, (key) => t(key), io);
        patchDraftCuesFromMagic(result.written);
        patchStickCuePresence(
          new Map(result.written.map((item) => [item.filePath, true])),
          set.id,
        );
        playlistMagicStatus(
          result,
          pass,
          mode === "missing" ? scan.existingCount : 0,
        );
      },
      {
        operation: "magic-cues",
        key: `magic:${mode}:${pass}:${set.id}`,
        label:
          mode === "missing"
            ? pass === "out"
              ? t("library.stick.magicMissingOut")
              : t("library.stick.magicMissingMix")
            : pass === "out"
              ? t("library.stick.magicAllOut")
              : t("library.stick.magicAllMix"),
        target: set.name,
      },
    );
  }

  async function writeEnergyToFiles() {
    const { known } = energyTargets();
    if (!known.length) {
      setStatus(t("builder.energy.noneKnown"));
      return;
    }
    const stick = await stickForEnergy();
    if (stick === undefined || !stick) {
      setStatus(t("builder.energy.noStick"));
      return;
    }
    const writeRoot = await ensureStickWriteAccess(stick);
    if (!writeRoot) {
      setStatus(t("builder.energy.denied"));
      return;
    }
    setAnalyzingEnergy(true);
    await queueHeavy(
      () => writeEnergyNow(known, writeRoot, lastLoadedStickSetId.current),
      {
        operation: "energy-write",
        key: known.map((track) => track.filePath || track.id).join("|"),
        label: t("builder.work.energyWrite"),
        target: trackCount(known.length, t),
      },
    ).finally(() => setAnalyzingEnergy(false));
  }

  async function writeEnergyNow(
    known: SetTrack[],
    writeRoot: NonNullable<Awaited<ReturnType<typeof loadPersistedStickHandle>>>,
    setId: string | null = lastLoadedStickSetId.current,
  ) {
    requestPreviewPause();
    const job = ++energyJob.current;
    setAnalyzingEnergy(true);
    const alive = () => energyJob.current === job && !isRunningWorkCancelled();
    const scanSetId = setId;
    const total = known.length;
    const report = (done: number) => {
      if (!alive()) return;
      setEnergyScan({ done, total, phase: "write", setId: scanSetId });
    };
    let written = 0;
    let skipped = 0;
    let lastReason = "";
    try {
      let done = 0;
      const paint = { at: 0 };
      report(0);
      setStatus(t("builder.energy.writeProgress", { done: 0, total, written: 0 }));
      for (const track of known) {
        if (!alive()) return;
        const path = track.filePath!.trim();
        const level = track.energyLevel;
        try {
          const resolved = await resolveTrackAudio(path, writeRoot);
          if (!alive()) return;
          if (
            resolved?.handle &&
            level != null &&
            isWritableMp3(resolved.file, path)
          ) {
            const bytes = new Uint8Array(await resolved.file.arrayBuffer());
            if (!alive()) return;
            await writeVerifiedStickFileBytes(
              resolved.handle,
              writeEnergy(bytes, level),
              { root: writeRoot, relativePath: path },
            );
            void refreshEnergyCacheAfterWrite(writeRoot, {
              id: track.id,
              filePath: path,
              energyLevel: level,
              energySource: track.energySource ?? "tag",
            }).catch(() => undefined);
            written += 1;
          } else {
            skipped += 1;
          }
        } catch (error) {
          skipped += 1;
          lastReason = energyWriteReason(error, t);
        }
        done += 1;
        report(done);
        if (alive() && shouldPaint(paint, done === total)) {
          setStatus(t("builder.energy.writeProgress", { done, total, written }));
        }
        await yieldToUi();
      }
      if (alive()) {
        const line = t("builder.energy.writeDone", { written, skipped });
        setStatus(lastReason && written === 0 ? `${line} · ${lastReason}` : line);
      }
    } finally {
      if (energyJob.current === job) {
        setAnalyzingEnergy(false);
        setEnergyScan(null);
      }
    }
  }

  function stickId3Comment(track: SetTrack): string {
    const path = track.filePath?.trim();
    if (!path) return "";
    return (
      libraryRows.find((row) => row.stick?.filePath?.trim() === path)?.comment?.trim() ??
      ""
    );
  }

  function mp3CommentValue(track: SetTrack): string {
    if (track.id in mp3Comments) return mp3Comments[track.id];
    return id3CommentDraft(
      stickId3Comment(track),
      hasKnownEnergy(track) ? track.energyLevel : undefined,
    );
  }

  async function writeTrackTags(track: SetTrack) {
    const path = track.filePath?.trim();
    if (!path) return;
    const stick = await stickForEnergy();
    if (stick === undefined || !stick) {
      setStatus(t("builder.energy.noStick"));
      return;
    }
    const writeRoot = await ensureStickWriteAccess(stick);
    if (!writeRoot) {
      setStatus(t("builder.energy.denied"));
      return;
    }
    requestPreviewPause();
    await queueHeavy(
      async () => {
        try {
          const resolved = await resolveTrackAudio(path, writeRoot);
          if (!resolved?.handle) {
            setStatus(t("builder.energy.skipNoFile"));
            return;
          }
          if (!isWritableMp3(resolved.file, path)) {
            setStatus(t("builder.energy.skipNotMp3"));
            return;
          }
          const bytes = new Uint8Array(await resolved.file.arrayBuffer());
          const artist = track.artists.map((name) => name.trim()).filter(Boolean).join(", ");
          const bpm = parseBpm(track.bpm);
          const musical = camelotMusicalLabel(track.keyCamelot);
          const comment = mp3CommentValue(track);
          await writeVerifiedStickFileBytes(
            resolved.handle,
            writeTags(bytes, {
              title: track.name,
              artist,
              album: track.album,
              ...(comment.trim() || hasKnownEnergy(track) ? { comment } : {}),
              ...(typeof track.genre === "string" ? { genre: track.genre } : {}),
              ...(track.rating != null ? { rating: track.rating } : {}),
              ...(track.color != null ? { color: track.color } : {}),
              ...(bpm != null ? { bpm } : {}),
              ...(track.keyCamelot.trim()
                ? {
                    openKey: track.keyCamelot.trim(),
                    ...(musical ? { keyLabel: musical } : {}),
                  }
                : {}),
              ...(hasKnownEnergy(track) && track.energyLevel != null
                ? { energy: track.energyLevel }
                : {}),
            }),
            { root: writeRoot, relativePath: path },
          );
          setStatus(t("builder.tags.written", { name: track.name }));
        } catch (error) {
          setStatus(tagWriteStatus(track.name, error, t));
        }
      },
      {
        operation: "tag-write",
        key: path,
        label: t("builder.work.tagWrite"),
        target: track.name,
      },
    );
  }

  async function recalculateTrackEnergy(track: SetTrack) {
    if (!track.filePath?.trim()) return;
    setAnalyzingEnergy(true);
    await queueHeavy(async () => {
      let started = false;
      try {
        const stick = await stickForEnergy();
        if (stick === undefined) return;
        const writeRoot =
          stick && (await stickPermission(stick, "readwrite", false)) ? stick : null;
        started = true;
        await runEnergyScan([track], {
          write: writeRoot != null,
          writeRoot,
          reuseTags: false,
          root: stick,
          setId: lastLoadedStickSetId.current,
        });
      } finally {
        if (!started) setAnalyzingEnergy(false);
      }
    }, {
      operation: "energy-track",
      key: track.id,
      label: t("builder.work.energyTrack"),
      target: track.name,
    }).finally(() => setAnalyzingEnergy(false));
  }

  function fitSlot() {
    setDraft((current) => {
      const resolved = draftWithPlaylistPool(current, stickSets);
      const result = fitToSlot(resolved, t);
      const slotMs = current.durationMinutes * 60_000;
      const under = result.beforeMs < slotMs;
      if (!result.moved && !result.added) {
        if (result.beforeMs > slotMs * 1.05) {
          setStatus(t("builder.status.fitStuck"));
        } else if (under) {
          setStatus(t("builder.status.fillStuck"));
        } else {
          setStatus(t("builder.status.fits"));
        }
        return resolved;
      }
      setTrimUndo(
        result.restore.length
          ? { before: current, restore: result.restore }
          : null,
      );
      if (result.moved && result.added) {
        setStatus(
          t("builder.status.fitAdjusted", {
            before: formatDuration(result.beforeMs),
            after: formatDuration(result.afterMs),
            moved: trackCount(result.moved, t),
            added: trackCount(result.added, t),
          }),
        );
      } else if (result.added) {
        setStatus(
          t("builder.status.filled", {
            before: formatDuration(result.beforeMs),
            after: formatDuration(result.afterMs),
            added: trackCount(result.added, t),
          }),
        );
      } else {
        setStatus(
          t("builder.status.trimmed", {
            before: formatDuration(result.beforeMs),
            after: formatDuration(result.afterMs),
            kept: trackCount(result.kept, t),
            moved: trackCount(result.moved, t),
          }),
        );
      }
      return result.draft;
    });
  }

  function commitDurationMinutes(minutes: number) {
    const clamped = Math.min(MAX_DURATION, Math.max(MIN_DURATION, Math.round(minutes)));
    setDraft((c) =>
      c.durationMinutes === clamped ? c : { ...c, durationMinutes: clamped },
    );
  }

  function fillBestMatches() {
    setDraft((current) => {
      const resolved = draftWithPlaylistPool(current, stickSets);
      const result = fillWithBestMatches(resolved, t);
      if (!result.added) {
        if (result.idle === "unfit") setStatus(t("builder.status.fillNoMatch"));
        else if (result.idle === "full") setStatus(t("builder.status.fits"));
        else setStatus(t("builder.status.fillStuck"));
        return resolved;
      }
      setTrimUndo(
        result.restore.length
          ? { before: current, restore: result.restore }
          : null,
      );
      setStatus(
        t("builder.status.filled", {
          before: formatDuration(result.beforeMs),
          after: formatDuration(result.afterMs),
          added: trackCount(result.added, t),
        }),
      );
      return result.draft;
    });
  }

  function undoTrim() {
    const snapshot = trimUndo;
    if (!snapshot) return;
    setDraft((current) => undoFitSnapshot(current, snapshot));
    setTrimUndo(null);
    setStatus(t("builder.trim.undoDone"));
  }

  function undoTrimOne(id: string) {
    const snapshot = trimUndo;
    if (!snapshot?.restore.length) return;
    const item = snapshot.restore.find((row) => row.id === id && row.role !== "safety");
    if (!item) return;
    const rest = snapshot.restore.filter((row) => row.id !== id);
    const stillOut = rest.filter((row) => row.role !== "safety");
    setDraft((current) => undoTrimToSlot(current, [item], stillOut));
    setTrimUndo(rest.length ? { ...snapshot, restore: rest } : null);
    if (!rest.length) setStatus(t("builder.trim.undoDone"));
  }

  function assignRoles() {
    setDraft((current) => {
      setStatus(t("builder.status.roles"));
      return distributeRoles(current, t);
    });
  }

  function renderSetups() {
    return (
      <section className="setups-bar" aria-label={t("builder.setups.aria")}>
        <div className="panel-head">
          <h2>{t("builder.settings.title")}</h2>
          <p>{t("builder.setups.intro")}</p>
        </div>

        <div className="setups-zone">
          <h3 className="setups-zone-title">{t("builder.setups.sectionServices")}</h3>
          <ConnectionSetup onStatus={noteSettings} />
          <FieldNoticeView notice={localNotice("connect")} />
        </div>

        <div className="setups-zone">
          <h3 className="setups-zone-title">{t("builder.setups.sectionBrief")}</h3>
          <div className="setups-toolbar">
            <label ref={saveSetupAnchor} className="setup-field setups-toolbar-name">
              <span>{t("builder.setups.name")}</span>
              <div className="setups-inline">
                <input
                  value={draft.title}
                  readOnly
                  placeholder={t("builder.brief.titlePlaceholder")}
                  aria-label={t("builder.setups.nameAria")}
                  title={t("builder.setups.nameHint")}
                />
                <button type="button" className="btn" onClick={saveSetup}>
                  {t("common.save")}
                </button>
              </div>
            </label>

            <label className="setup-field setups-toolbar-load">
              <span>{t("builder.setups.stored")}</span>
              <div className="setups-inline">
                <select
                  value={selectedSetup}
                  onChange={(event) => setSelectedSetup(event.target.value)}
                  aria-label={t("builder.setups.selectAria")}
                >
                  <option value="">{t("builder.setups.choose")}</option>
                  {setups.map((setup) => (
                    <option key={setup.id} value={setup.id}>
                      {setup.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!selectedSetup}
                  onClick={() => loadSetup()}
                >
                  {t("common.load")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!selectedSetup}
                  onClick={deleteSetup}
                >
                  {t("common.delete")}
                </button>
              </div>
            </label>

            <div className="setup-field setups-toolbar-file">
              <span>{t("builder.setups.fileTitle")}</span>
              <div className="setups-inline setups-inline-wrap">
                <button type="button" className="btn ghost" onClick={downloadSetup}>
                  {t("builder.setups.download")}
                </button>
                <label className="btn ghost file-btn">
                  {t("common.open")}
                  <input
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(event) => {
                      uploadSetup(event.target.files?.[0] ?? null);
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn ghost danger"
                  title={t("library.menu.resetHint")}
                  onClick={resetSet}
                >
                  {t("library.menu.reset")}
                </button>
              </div>
              <p className="setups-toolbar-hint">{t("builder.setups.fileHint")}</p>
            </div>
          </div>
          <FieldNoticeView notice={localNotice("settings")} />
        </div>

        <AppUpdateCard variant="strip" />
      </section>
    );
  }

  function renderConnection() {
    const spotifyState =
      spotifyConnected === null
        ? t("builder.conn.checking")
        : spotifyConnected
          ? t("builder.conn.connected")
          : t("builder.conn.notConnected");
    const tidalState =
      tidalConnected === null
        ? t("builder.conn.checking")
        : tidalConnected
          ? t("builder.conn.connected")
          : t("builder.conn.notConnected");
    const body = (
      <div className="crate-connect builder-card builder-stack">
        <div className="crate-connect-row">
        <div className="import-actions">
          {spotifyConnected ? (
            <button
              type="button"
              className="btn ghost"
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                setSpotifyConnected(false);
                setMyPlaylists([]);
                setStatus(t("builder.conn.spotifyDisconnected"));
              }}
            >
              {t("builder.conn.disconnectSpotify")}
            </button>
          ) : (
            <a className="button-link" href="/api/auth/login">
              {t("builder.conn.connectSpotify")}
            </a>
          )}
          {tidalConnected ? (
            <button
              type="button"
              className="btn ghost"
              onClick={async () => {
                await fetch("/api/auth/tidal/logout", { method: "POST" });
                setTidalConnected(false);
                setStatus(t("builder.conn.tidalDisconnected"));
              }}
            >
              {t("builder.conn.disconnectTidal")}
            </button>
          ) : (
            <a className="button-link tidal-login" href="/api/auth/tidal/login">
              {t("builder.conn.connectTidal")}
            </a>
          )}
        </div>
        <p className="panel-inline-status builder-status">
          {t("builder.conn.state", { spotify: spotifyState, tidal: tidalState })}
        </p>
        </div>
        {spotifyConnected && tidalConnected ? null : (
          <p className="builder-note">{t("builder.conn.hint")}</p>
        )}
        {addTab === "link" ? (
          <p className="builder-note crate-add-aside">{t("builder.link.hint")}</p>
        ) : null}
      </div>
    );
    // Keep connect out of the way until something is actually linked.
    // null = still checking — treat like disconnected so the card does not flash open.
    if (spotifyConnected !== true && tidalConnected !== true) {
      return (
        <details className="explain-fold nested optional-connect">
          <summary>
            <span>{t("builder.conn.optional")}</span>
            <em className="fold-toggle" />
          </summary>
          <div className="explain-body">{body}</div>
        </details>
      );
    }
    return body;
  }

  // Demotions: still Alternatives, restore remembers a performance role + place.
  // Fills: currently in the performance, restore would park them as Alternatives.
  // Never show a fill's alt-array index as "Platz 74".
  const trimUndoLive =
    trimUndo?.restore.filter((item) => {
      if (item.role === "safety") return false;
      const track = draft.tracks.find((row) => row.id === item.id);
      return track?.role === "safety";
    }) ?? [];
  const fillUndoLive =
    trimUndoLive.length > 0
      ? []
      : (trimUndo?.restore.filter((item) => {
          if (item.role !== "safety") return false;
          const track = draft.tracks.find((row) => row.id === item.id);
          return Boolean(track && track.role !== "safety");
        }) ?? []);
  const undoBanners = stackedSetUndoBanners({
    replace: Boolean(replaceUndo),
    automation: Boolean(automationUndo),
    sort: Boolean(sortUndo),
    trim: trimUndoLive.length > 0 || fillUndoLive.length > 0,
  });

  return (
    <div className="set-shell">
      {authNote ? <p className="banner status">{authNote}</p> : null}
      <header className="hero">
        <div className="hero-bar">
          <p className="brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="brand-mark"
              src="/logo.svg"
              alt=""
              width={36}
              height={36}
            />
            SETBUILDER
          </p>
          <div className="topbar">
            <div className="set-switch" role="group" aria-label={t("builder.setups.topAria")}>
              <label className="set-switch-pick">
                <span>{t("builder.setups.topLabel")}</span>
                <select
                  value={selectedSetup}
                  onChange={(event) => {
                    const id = event.target.value;
                    setSelectedSetup(id);
                    if (id) loadSetup(id);
                  }}
                  aria-label={t("builder.setups.selectAria")}
                  disabled={setups.length === 0}
                >
                  <option value="">
                    {setups.length === 0
                      ? t("builder.setups.topEmpty")
                      : t("builder.setups.topChoose")}
                  </option>
                  {setups.map((setup) => (
                    <option key={setup.id} value={setup.id}>
                      {setup.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn ghost"
                title={t("library.menu.resetHint")}
                onClick={resetSet}
              >
                {t("builder.setups.scratch")}
              </button>
            </div>
            <LanguageSwitch />
          </div>
        </div>
        <div className="hero-work">
        <div className="hero-copy">
          <h1>{t("builder.hero.title")}</h1>
          <p className="hero-manifesto-lead">{t("builder.hero.manifestoLead")}</p>
        </div>
        <div className="hero-meta" aria-label={t("builder.brief.aria")}>
          <label className="hero-meta-title">
            <span>{t("builder.brief.title")}</span>
            <input
              value={draft.title}
              placeholder={t("builder.brief.titlePlaceholder")}
              aria-label={t("builder.brief.title")}
              onChange={(e) =>
                setDraft((c) => ({ ...c, title: e.target.value }))
              }
            />
          </label>
          <Tip text={t("builder.brief.durationHint")}>
            <label>
              <span>{t("builder.brief.duration")}</span>
              <input
                type="number"
                min={MIN_DURATION}
                max={MAX_DURATION}
                inputMode="numeric"
                value={durationText ?? draft.durationMinutes}
                onChange={(e) => {
                  // Let the field go empty while typing; the draft follows valid values.
                  const text = e.target.value;
                  setDurationText(text);
                  const minutes = Number(text);
                  if (
                    text &&
                    Number.isFinite(minutes) &&
                    minutes >= MIN_DURATION &&
                    minutes <= MAX_DURATION
                  ) {
                    commitDurationMinutes(minutes);
                  }
                }}
                onBlur={() => {
                  const minutes = Number(durationText);
                  if (
                    durationText !== null &&
                    durationText !== "" &&
                    Number.isFinite(minutes)
                  ) {
                    commitDurationMinutes(minutes);
                  }
                  setDurationText(null);
                }}
              />
            </label>
          </Tip>
          <label>
            <span>{t("builder.brief.blend")}</span>
            <select
              value={blendMs}
              title={t("builder.brief.blendHint")}
              onChange={(event) => {
                const next = blendMsOf(Number(event.target.value));
                setDraft((current) => ({ ...current, blendMs: next }));
              }}
            >
              {BLEND_PRESETS.map((ms) => (
                <option key={ms} value={ms}>
                  {ms === 30_000
                    ? t("builder.brief.blend.30000")
                    : ms === 60_000
                      ? t("builder.brief.blend.60000")
                      : ms === 240_000
                        ? t("builder.brief.blend.240000")
                        : t("builder.brief.blend.120000")}
                </option>
              ))}
            </select>
          </label>
          <details className="hero-meta-more">
            <summary>
              <span className="hero-meta-more-label">{t("builder.brief.more")}</span>
              <Hint className="hero-meta-more-hint" text={t("builder.brief.moreHint")} />
            </summary>
            <div className="hero-meta-more-grid">
              <label>
                <span>{t("builder.brief.vibe")}</span>
                <input
                  value={draft.vibe}
                  placeholder={t("builder.brief.vibePlaceholder")}
                  onChange={(e) =>
                    setDraft((c) => ({ ...c, vibe: e.target.value }))
                  }
                />
              </label>
              <label>
                <span>{t("builder.brief.venue")}</span>
                <input
                  value={draft.venue}
                  placeholder={t("builder.brief.venuePlaceholder")}
                  onChange={(e) =>
                    setDraft((c) => ({ ...c, venue: e.target.value }))
                  }
                />
              </label>
              <label>
                <span>{t("builder.brief.slotKind")}</span>
                <select
                  className={
                    draft.slotKind ? undefined : "hero-meta-select-empty"
                  }
                  value={draft.slotKind ?? ""}
                  onChange={(e) => {
                    const value = e.target.value;
                    const slotKind = (
                      value === "warmup" ||
                      value === "support" ||
                      value === "peaktime" ||
                      value === "closing"
                        ? value
                        : undefined
                    ) as SetSlotKind | undefined;
                    setDraft((c) => ({ ...c, slotKind }));
                  }}
                >
                  <option value="">{t("builder.brief.slotKindEmpty")}</option>
                  {SLOT_KINDS.map((kind) => (
                    <option key={kind.id} value={kind.id} title={slotHint(t, kind.id)}>
                      {slotLabel(t, kind.id)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t("builder.brief.audience")}</span>
                <input
                  value={draft.audience}
                  placeholder={t("builder.brief.audiencePlaceholder")}
                  onChange={(e) =>
                    setDraft((c) => ({ ...c, audience: e.target.value }))
                  }
                />
              </label>
              <label>
                <span>{t("builder.brief.gear")}</span>
                <input
                  value={draft.gear}
                  placeholder={t("builder.brief.gearPlaceholder")}
                  onChange={(e) =>
                    setDraft((c) => ({ ...c, gear: e.target.value }))
                  }
                />
              </label>
              <label className="hero-meta-notes">
                <span>{t("builder.brief.notes")}</span>
                <textarea
                  rows={2}
                  value={draft.notes ?? ""}
                  placeholder={t("builder.brief.notesPlaceholder")}
                  onChange={(e) =>
                    setDraft((c) => ({ ...c, notes: e.target.value }))
                  }
                />
              </label>
            </div>
          </details>
        </div>
        </div>
      </header>

      {!persisted ? (
        <p className="banner error" role="alert">
          {t("builder.storage.blocked")}
        </p>
      ) : null}

      {displayedStatus || workQueue.energyPlaylistJobs.length || energyScan || cueScan ? (
        <div className="banner status" role="status" aria-live="polite" aria-busy={statusHeld || energyBusy}>
          {displayedStatus ? <p>{displayedStatus}</p> : null}
          <EnergyScanQueue jobs={workQueue.energyPlaylistJobs} scan={energyScan} />
          {energyScan && !workQueue.energyPlaylistJobs.length ? (
            <EnergyProgressBar
              done={energyScan.done}
              total={energyScan.total}
              label={t("builder.energy.progressAria", {
                done: energyScan.done,
                total: energyScan.total,
              })}
            />
          ) : null}
          {cueScan && !workQueue.magicPlaylistJobs.length ? (
            <EnergyProgressBar
              done={cueScan.done}
              total={cueScan.total}
              label={t("library.stick.magicProgressAria", {
                done: cueScan.done,
                total: cueScan.total,
              })}
            />
          ) : null}
        </div>
      ) : null}

      <AppUpdateCard variant="banner" />

      <PlaylistDeleteDialog
        open={pendingDelete !== null}
        name={pendingDelete?.name ?? ""}
        busy={deleteBusy}
        phase={deletePhase}
        error={deleteError}
        done={deleteDone}
        canRestore={deleteCanRestore}
        restoring={deleteRestoring}
        onClose={() => {
          if (deleteBusy || deleteRestoring) return;
          setPendingDelete(null);
          setDeleteDone(null);
          setDeleteError(null);
          setDeletePhase(null);
          setDeleteCanRestore(false);
          setDeleteRestoreName(null);
        }}
        onConfirm={() => {
          void confirmDeleteStickPlaylist();
        }}
        onRestore={() => {
          void restoreStickAfterDeleteFailure();
        }}
      />

      <PlaylistLoadDialog
        open={pendingStickSet !== null}
        name={pendingStickSet?.name ?? ""}
        onClose={() => setPendingStickSet(null)}
        onReplace={() => {
          if (pendingStickSet) applyLoadedStickSet(pendingStickSet, "replace");
        }}
        onMerge={() => {
          if (pendingStickSet) applyLoadedStickSet(pendingStickSet, "merge");
        }}
      />

      {undoBanners.includes("replace") && replaceUndo ? (
        <div className="set-undo stick-reload" role="status">
          <div className="stick-reload-copy">
            <strong className="set-undo-title">{t("builder.playlist.replacedTitle")}</strong>
            <p className="set-undo-meta">{t("builder.playlist.replacedBody")}</p>
          </div>
          <div className="stick-reload-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDraft((current) => undoPlaylistLoad(current, replaceUndo));
                setReplaceUndo(null);
                setStatus(t("builder.playlist.undoDone"));
              }}
            >
              {t("builder.playlist.undo")}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setReplaceUndo(null)}
            >
              {t("builder.playlist.dismiss")}
            </button>
          </div>
        </div>
      ) : null}

      <details id="library-section" className="explain-fold section-fold" open>
        <summary>
          <span>{t("builder.library.title")}</span>
          <em>
            {mainTracks.length
              ? t("builder.library.keys", {
                  done: mainTracks.filter((track) => track.keyCamelot).length,
                  total: mainTracks.length,
                })
              : t("builder.library.firstStep")}
          </em>
        </summary>
        <LibraryPanel
          draft={draft}
          rows={libraryRows}
          onRows={(rows) => {
            setLibraryRows(rows);
            const library = rows.flatMap((row) => (row.stick ? [row.stick] : []));
            showStickMerge(library, t("builder.stick.ready"));
          }}
          onApply={(next, message) => {
            setDraft(next);
            clearNotice();
            const library = libraryRows.flatMap((row) => (row.stick ? [row.stick] : []));
            showStickMerge(library, message);
          }}
          onStickSets={adoptStickSets}
          onStickStatus={onStickStatus}
          chooseStick={chooseStickRef}
          reconnectStick={reconnectStickRef}
          onSyncStick={() => setPendingTake("sync")}
        />
      </details>

      <details className="explain-fold section-fold" open>
        <summary
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("button")) {
              event.preventDefault();
            }
          }}
        >
          <span className="build-section-title">
            {t("builder.build.title")}
            <button
              type="button"
              className="build-guide-open"
              aria-expanded={guideOpen}
              aria-controls="set-guide"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setGuideOpen(true);
              }}
            >
              {t("builder.guide.title")}
            </button>
          </span>
          <em>
            {t("builder.build.summary", {
              performance: mainTracks.length,
              safety: draft.tracks.length - mainTracks.length,
            })}
          </em>
        </summary>
        {guideOpen ? <SetGuideDrawer onClose={() => setGuideOpen(false)} /> : null}
        {iconsLegendOpen ? (
          <SetRowIconsDrawer onClose={() => setIconsLegendOpen(false)} />
        ) : null}
        <section className="crate-workspace" aria-label={t("builder.build.title")}>
          <div className="panel-head">
            <div>
              <h2>{t("builder.build.title")}</h2>
            </div>
          </div>

          <div className="library-panel stick-sets-host">
            {stickSets.length > 0 ? (
              <StickSetList
                sets={stickSets}
                pending={deleteBusy}
                energyScan={energyScan}
                energyBusy={energyBusy}
                energyJobs={workQueue.energyPlaylistJobs}
                energyTagsReady={stickEnergyTagsReady}
                tagsProgress={
                  energyScan?.phase === "tags" && energyScan.setId == null
                    ? energyScan
                    : null
                }
                stickReady={stickReady}
                onTake={requestStickSet}
                onDelete={requestDeleteStickPlaylist}
                onChooseStick={openStickPicker}
                onReadEnergy={(set) => void readPlaylistEnergyTags(set)}
                onMeasureMissing={(set) => void measurePlaylistEnergy(set, "missing")}
                onMeasureAll={(set) => void measurePlaylistEnergy(set, "all")}
                onWriteEnergy={(set) => void writePlaylistEnergy(set)}
                magicJobs={workQueue.magicPlaylistJobs}
                cueScan={cueScan}
                cuesProgress={cueScan?.setId == null ? cueScan : null}
                cuesReady={stickCuesReady}
                onReadCues={(set) => void readPlaylistCues(set)}
                onMissingMix={(set) => void writePlaylistMagicMode(set, "mix", "missing")}
                onMissingOut={(set) => void writePlaylistMagicMode(set, "out", "missing")}
                onAllMix={(set) => void writePlaylistMagicMode(set, "mix", "all")}
                onAllOut={(set) => void writePlaylistMagicMode(set, "out", "all")}
              />
            ) : (
              <section className="library-browser stick-sets builder-card" aria-label={t("builder.playlist.title")}>
                <h3 className="library-browser-title">
                  <span className="library-browser-heading">{t("builder.playlist.title")}</span>
                </h3>
                <p className="builder-note">{t("builder.playlist.empty")}</p>
              </section>
            )}
          </div>

          <details className="explain-fold nested crate-add">
            <summary>
              <span>{t("builder.add.title")}</span>
              <em className="fold-toggle" />
            </summary>
            <div className="explain-body crate-add-body">
              {libraryRows.length > 0 ? (
                <LibraryBrowser
                  draft={draft}
                  rows={libraryRows}
                  onAddTrack={addLibraryTrack}
                  onPlayTrack={playLibraryTrack}
                  playingId={previewTransport.playing ? previewTransport.trackId : null}
                />
              ) : (
                <p className="builder-note">{t("builder.add.empty")}</p>
              )}
              <details className="explain-fold nested crate-add-backup">
                <summary>
                  <span>{t("builder.add.backup")}</span>
                  <em className="fold-toggle" />
                </summary>
                <div className="explain-body crate-add-backup-body">
                  <p className="builder-note">{t("builder.add.backupNote")}</p>
                  {addTab === "auto" ? null : (
                    <div className="add-target">
                      <span className="add-target-label">{t("builder.add.target")}</span>
                      <select
                        value={activePhase}
                        onChange={(event) =>
                          setActivePhase(event.target.value as SetPhaseId)
                        }
                        aria-label={t("builder.add.phaseAria")}
                      >
                        {PHASES.map((phase) => (
                          <option key={phase.id} value={phase.id}>
                            {phaseLabel(t, phase.id)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={activeRole}
                        onChange={(event) =>
                          setActiveRole(event.target.value as TrackRole)
                        }
                        aria-label={t("builder.add.roleAria")}
                      >
                        {TRACK_ROLES.map((role) => (
                          <option key={role.id} value={role.id}>
                            {roleLabel(t, role.id)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div
                    className="seg crate-add-tabs"
                    role="tablist"
                    aria-label={t("builder.add.tabsAria")}
                    onKeyDown={(event) =>
                      moveTab(event, ["link", "search", "manual", "auto"] as const, addTab, (id) => {
                        setAddTab(id);
                        clearNotice();
                      })
                    }
                  >
                    {(["link", "search", "manual", "auto"] as const).map((id, index, all) => (
                      <Tip
                        key={id}
                        text={t(`builder.add.tab.${id}.hint`)}
                        end={index === all.length - 1}
                      >
                        <button
                          type="button"
                          role="tab"
                          id={`add-tab-${id}`}
                          tabIndex={addTab === id ? 0 : -1}
                          aria-selected={addTab === id}
                          aria-controls={`add-panel-${id}`}
                          className={addTab === id ? "seg-item active" : "seg-item"}
                          onClick={() => {
                            setAddTab(id);
                            clearNotice();
                          }}
                        >
                          {t(`builder.add.tab.${id}.label`)}
                        </button>
                      </Tip>
                    ))}
                  </div>

                  <div
                    className="crate-add-panel"
                    id={`add-panel-${addTab}`}
                    role="tabpanel"
                    aria-labelledby={`add-tab-${addTab}`}
                  >
              {addTab === "search" ? (
                <>
                  <form
                    className="search-row"
                    onSubmit={(event) => {
                      event.preventDefault();
                      runSearch();
                    }}
                  >
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={t("builder.search.placeholder")}
                      aria-label={t("builder.search.aria")}
                    />
                    <button type="submit" disabled={isPending}>
                      {isPending ? t("builder.search.busy") : t("builder.search.submit")}
                    </button>
                  </form>
                  {!hasSearched ? (
                    <p className="builder-note">{t("builder.crate.emptySearch")}</p>
                  ) : (
                    <p className="builder-note crate-add-aside">{t("builder.search.hint")}</p>
                  )}
                </>
              ) : null}

              {addTab === "link" ? (
                <>
                  <form
                    className="search-row"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void importCrateLink();
                    }}
                  >
                    <input
                      value={linkUrl}
                      onChange={(event) => setLinkUrl(event.target.value)}
                      placeholder={t("builder.link.placeholder")}
                      aria-label={t("builder.link.aria")}
                    />
                    <button type="submit" disabled={isPending}>
                      {isPending ? t("builder.link.busy") : t("common.load")}
                    </button>
                  </form>
                  {tidalConnected && tidalPlaylists.length > 0 ? (
                    <div className="playlist-picker">
                      <label>
                        <span>{t("builder.link.tidalPlaylists")}</span>
                        <select
                          value=""
                          aria-label={t("builder.link.tidalPickAria")}
                          onChange={(event) => {
                            const id = event.target.value;
                            if (!id) return;
                            const picked = tidalPlaylists.find((item) => item.id === id);
                            void loadTidalCrate(id, picked?.name);
                          }}
                        >
                          <option value="">{t("builder.link.pickOption")}</option>
                          {tidalPlaylists.map((playlist) => (
                            <option key={playlist.id} value={playlist.id}>
                              {playlist.name}
                              {playlist.trackCount != null ? ` (${playlist.trackCount})` : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                  {spotifyConnected && myPlaylists.length > 0 ? (
                    <div className="playlist-picker">
                      <label>
                        <span>{t("builder.link.spotifyPlaylists")}</span>
                        <select
                          value=""
                          aria-label={t("builder.link.spotifyPickAria")}
                          onChange={(event) => {
                            const id = event.target.value;
                            if (!id) return;
                            const url = `https://open.spotify.com/playlist/${id}`;
                            setLinkUrl(url);
                            void importCrateLink(url);
                          }}
                        >
                          <option value="">{t("builder.link.pickOption")}</option>
                          {myPlaylists.map((playlist) => (
                            <option key={playlist.id} value={playlist.id}>
                              {playlist.name} ({playlist.trackCount})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                  {!hasSearched ? (
                    <p className="builder-note">{t("builder.crate.emptyLink")}</p>
                  ) : null}
                </>
              ) : null}

              {addTab === "search" || addTab === "link" ? (
                <>
                  <FieldNoticeView notice={localNotice("crate")} />
                  {crateSource ? (
                    <div className="crate-source-bar">
                      <span>{crateSource}</span>
                      {results.length > 1 ? (
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={addAllResults}
                        >
                          {t("builder.crate.addAll", { count: results.length })}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {hasSearched && results.length === 0 ? (
                    <p className="builder-note">{t("builder.crate.none")}</p>
                  ) : null}
                  {hasSearched && results.length > 0 ? (
                    <ul className="result-list">
                      {results.map((track) => (
                        <li key={track.id}>
                          <div className="track-main">
                            <TrackArt url={track.imageUrl} />
                            <div>
                              <strong>{track.name}</strong>
                              <span>
                                <SourceBadge
                                  source={track.source || "spotify"}
                                  tip={t("builder.row.sourceTip")}
                                  inline
                                />
                                {track.artists.join(", ")}
                                {track.durationMs
                                  ? ` · ${formatDuration(track.durationMs)}`
                                  : ""}
                              </span>
                            </div>
                          </div>
                          <button type="button" onClick={() => addTrack(track)}>
                            {t("builder.crate.add")}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {addTab === "link" ? renderConnection() : null}
                </>
              ) : null}

              {addTab === "manual" ? (
                <>
                  <form
                    className="manual-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      addManualEntry();
                    }}
                  >
                    <label className="manual-field">
                      <span>{t("builder.manual.title")}</span>
                      <input
                        value={manualTitle}
                        onChange={(event) => setManualTitle(event.target.value)}
                        placeholder={t("builder.manual.title")}
                        aria-label={t("builder.manual.title")}
                      />
                    </label>
                    <label className="manual-field">
                      <span>{t("builder.manual.artist")}</span>
                      <input
                        value={manualArtist}
                        onChange={(event) => setManualArtist(event.target.value)}
                        placeholder={t("builder.manual.artist")}
                        aria-label={t("builder.manual.artist")}
                      />
                    </label>
                    <label className="manual-field is-wide">
                      <span>{t("builder.manual.link")}</span>
                      <input
                        value={manualLink}
                        onChange={(event) => setManualLink(event.target.value)}
                        placeholder={t("builder.manual.linkPlaceholder")}
                        aria-label={t("builder.link.aria")}
                      />
                    </label>
                    <button type="submit" className="btn manual-form-btn">
                      {t("builder.manual.add")}
                    </button>
                  </form>
                  <FieldNoticeView notice={localNotice("crate")} />
                </>
              ) : null}

              {addTab === "auto" ? (
                <>
                  <p className="builder-note">{t("builder.auto.note")}</p>
                  {draft.tracks.length > 0 ? (
                    <p className="builder-note">
                      {t("builder.auto.replaces", {
                        tracks: trackCount(draft.tracks.length, t),
                      })}
                    </p>
                  ) : null}
                  {spotifyConnected && myPlaylists.length > 0 ? (
                    <div className="playlist-picker">
                      <label>
                        <span>{t("builder.auto.ownPlaylists")}</span>
                        <select
                          value=""
                          onChange={(event) => {
                            const id = event.target.value;
                            if (!id) return;
                            setPlaylistUrl(`https://open.spotify.com/playlist/${id}`);
                            clearNotice();
                          }}
                          aria-label={t("builder.auto.pickAria")}
                        >
                          <option value="">{t("builder.auto.pickOption")}</option>
                          {myPlaylists.map((playlist) => (
                            <option key={playlist.id} value={playlist.id}>
                              {playlist.name} ({playlist.trackCount})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                  <form
                    className="search-row"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void extractFromPlaylist();
                    }}
                  >
                    <input
                      value={playlistUrl}
                      onChange={(event) => setPlaylistUrl(event.target.value)}
                      placeholder={t("builder.auto.placeholder")}
                      aria-label={t("builder.auto.linkAria")}
                    />
                    <button type="submit" disabled={isExtracting || !playlistUrl.trim()}>
                      {isExtracting ? t("builder.auto.busy") : t("builder.auto.submit")}
                    </button>
                  </form>
                  <FieldNoticeView notice={localNotice("playlist")} />
                  {renderConnection()}
                  <details className="explain-fold nested">
                    <summary>
                      <span>{t("builder.auto.how")}</span>
                      <em className="fold-toggle" />
                    </summary>
                    <div className="explain-body">
                      <ol className="explain-steps">
                        {extractStepsFor(t).map((step) => (
                          <li key={step.title}>
                            <strong>{step.title}</strong>
                            <span>{step.body}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </details>
                </>
              ) : null}
                  </div>
                </div>
              </details>
            </div>
          </details>

          <div className="set-chrome">
            <div className="set-bar">
              <div
                className="seg crate-view-tabs"
                role="tablist"
                aria-label={t("builder.view.aria")}
                onKeyDown={(event) =>
                  moveTab(event, ["list", "roles", "keys"] as const, crateView, setCrateView)
                }
              >
                {(["list", "roles", "keys"] as const).map((id, index, all) => (
                  <Tip
                    key={id}
                    text={t(`builder.view.${id}.hint`)}
                    end={index === all.length - 1}
                  >
                    <button
                      type="button"
                      role="tab"
                      id={`set-tab-${id}`}
                      tabIndex={crateView === id ? 0 : -1}
                      aria-selected={crateView === id}
                      aria-controls={`set-view-${id}`}
                      className={crateView === id ? "seg-item active" : "seg-item"}
                      onClick={() => setCrateView(id)}
                    >
                      {t(`builder.view.${id}.label`)}
                    </button>
                  </Tip>
                ))}
              </div>
              <div className="set-bar-end">
                <SetMenus
                  canExport={draft.tracks.length > 0}
                  onSaveSet={openSaveSetup}
                  onExportPdf={() => setPendingTake("pdf")}
                  onExportM3u={() => setPendingTake("m3u")}
                  onExportRekordbox={() => setPendingTake("xml")}
                  onWriteStick={() => setPendingTake("stick")}
                  onSyncStick={() => setPendingTake("sync")}
                  onCopyText={() => setPendingTake("copy")}
                />
                {draft.tracks.length > 0 ? (
                  <Tip text={t("library.menu.resetHint")} end>
                    <button
                      type="button"
                      className="btn ghost danger"
                      onClick={resetSet}
                    >
                      {t("library.menu.reset")}
                    </button>
                  </Tip>
                ) : null}
              </div>
              <GigReadyDialog
                open={pendingTake !== null}
                checks={pendingChecks}
                onClose={() => setPendingTake(null)}
                onContinue={confirmTake}
                continueLabel={
                  pendingTake === "stick" || pendingTake === "sync"
                    ? t("builder.ready.continueStick")
                    : undefined
                }
                onReselectStick={reselectStickForGigReady}
                onReselectStickFiles={reselectStickFilesForGigReady}
              />
              <StickWriteDialog
                open={stickOpen}
                onClose={() => {
                  setStickOpen(false);
                  setStickSync(false);
                }}
                draft={draft}
                sync={stickSync}
              />
              <ResetSetDialog
                open={resetOpen}
                onClose={() => setResetOpen(false)}
                onConfirm={confirmReset}
              />
              <ReshuffleConfirmDialog
                open={pendingReshuffle !== null}
                body={pendingReshuffle?.body ?? ""}
                onClose={() => setPendingReshuffle(null)}
                onConfirm={confirmReshuffle}
              />
              <StickDisconnectDialog
                open={stickLostOpen}
                onClose={() => {
                  resumePreviewAfterStick.current = false;
                  stickLostQuietUntil.current = Date.now() + 20_000;
                  setStickLostOpen(false);
                }}
                onAutoReconnect={autoReconnectLostStick}
                onReconnect={reconnectLostStick}
                onReconnectFiles={reconnectLostStickFiles}
              />
            </div>
            {draft.tracks.length > 0 ? (
              <SetTools>
                <div className="set-tools-group">
                  <SetSortMenu
                    disabled={mainTracks.length < 2}
                    onSort={sortSet}
                    pinnedCount={midPinnedCount}
                  />
                  <SetReshuffleMenu
                    different={reshuffleOffers.different}
                    playlist={reshuffleOffers.playlist}
                    collection={reshuffleOffers.collection}
                    history={reshuffleOffers.history}
                    onPick={reshuffleFrom}
                  />
                </div>
                <div className="set-tools-group">
                  <Tip
                    text={t(
                      filledMs < targetMs
                        ? "builder.tool.fitTipUnder"
                        : plannedJoins
                          ? "builder.tool.fitTipPlan"
                          : "builder.tool.fitTip",
                      { mix: formatDuration(blendMs) },
                    )}
                  >
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={fitSlot}
                      disabled={
                        draft.tracks.length === 0 ||
                        (filledMs <= targetMs * 1.05 && filledMs >= targetMs)
                      }
                    >
                      {t("builder.tool.fit")}
                    </button>
                  </Tip>
                  <Tip text={t("builder.tool.fillMatchesTip")}>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={fillBestMatches}
                      disabled={
                        draft.tracks.length === 0 || filledMs >= targetMs
                      }
                    >
                      {t("builder.tool.fillMatches")}
                    </button>
                  </Tip>
                </div>
                <div className="set-tools-group set-tools-icons">
                  <SetEnergyMenu
                    busy={energyBusy}
                    stickReady={stickReady}
                    tagsReady={draftEnergyTagsReady}
                    tagsProgress={
                      energyScan?.phase === "tags" && energyScan.setId == null
                        ? energyScan
                        : null
                    }
                    onChooseStick={openStickPicker}
                    fileCount={
                      draft.tracks.filter((track) => track.filePath?.trim())
                        .length
                    }
                    missingCount={
                      draft.tracks.filter(
                        (track) =>
                          track.filePath?.trim() && !hasKnownEnergy(track),
                      ).length
                    }
                    knownCount={
                      draft.tracks.filter(
                        (track) =>
                          track.filePath?.trim() && hasKnownEnergy(track),
                      ).length
                    }
                    onReadTags={() => void readEnergyTags()}
                    onMeasureMissing={() => void measureEnergy("missing")}
                    onMeasureAll={() => void measureEnergy("all")}
                    onWrite={() => void writeEnergyToFiles()}
                  />
                  <span className="set-energy-readout">
                    <span>
                      {t("builder.energy.coverage", {
                        known: setEnergyCoverage.known,
                        total: setEnergyCoverage.total,
                      })}
                    </span>
                    {energyScan ? (
                      <EnergyProgressBar
                        done={energyScan.done}
                        total={energyScan.total}
                        label={t("builder.energy.progressAria", {
                          done: energyScan.done,
                          total: energyScan.total,
                        })}
                      />
                    ) : null}
                  </span>
                </div>
                <div className="set-tools-group set-tools-icons">
                  <SetMatchLinksButton
                    canMatch={draft.tracks.length > 0}
                    matchingLinks={matchingLinks}
                    onMatchLinks={() => void matchStreamingLinks()}
                  />
                </div>
              </SetTools>
            ) : null}
          </div>
          <FieldNoticeView notice={localNotice("library")} />
          <FieldNoticeView notice={localNotice("export")} />

          {undoBanners.includes("automation") && automationUndo ? (
            <div className="set-undo stick-reload" role="status">
              <div className="stick-reload-copy">
                <strong className="set-undo-title">
                  {t(
                    automationUndo.kind === "extract"
                      ? "builder.extract.undoTitle"
                      : "builder.reshuffle.undoTitle",
                  )}
                </strong>
                <p className="set-undo-meta">
                  {t(
                    automationUndo.kind === "extract"
                      ? "builder.extract.undoBody"
                      : "builder.reshuffle.undoBody",
                  )}
                </p>
              </div>
              <div className="stick-reload-actions">
                <button type="button" className="btn" onClick={undoAutomation}>
                  {t("builder.sort.undo")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setAutomationUndo(null)}
                >
                  {t("builder.sort.dismiss")}
                </button>
              </div>
            </div>
          ) : null}

          {undoBanners.includes("sort") && sortUndo ? (
            <div className="set-undo stick-reload" role="status">
              <div className="stick-reload-copy">
                <strong className="set-undo-title">{t("builder.sort.undoTitle")}</strong>
                <p className="set-undo-meta">{t("builder.sort.undoBody")}</p>
              </div>
              <div className="stick-reload-actions">
                <button type="button" className="btn" onClick={undoSort}>
                  {t("builder.sort.undo")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => setSortUndo(null)}
                >
                  {t("builder.sort.dismiss")}
                </button>
              </div>
            </div>
          ) : null}

          {undoBanners.includes("trim") ? (
            <div className="set-undo stick-reload set-undo-compact" role="status">
              {(() => {
                const items = trimUndoLive.length ? trimUndoLive : fillUndoLive;
                const isFill = !trimUndoLive.length;
                const sample = items.slice(0, 3);
                const rest = items.slice(3);
                const placeOf = (item: (typeof items)[number]) => {
                  if (typeof item.place === "number" && item.place >= 0) return item.place + 1;
                  if (!isFill) return item.index + 1;
                  const idx = draft.tracks
                    .filter((track) => track.role !== "safety")
                    .findIndex((track) => track.id === item.id);
                  return idx >= 0 ? idx + 1 : 0;
                };
                const row = (item: (typeof items)[number]) => {
                  const track = draft.tracks.find((entry) => entry.id === item.id);
                  const name = track?.name ?? item.id;
                  const playing =
                    previewTransport.trackId === item.id && previewTransport.playing;
                  return (
                    <li key={item.id}>
                      {track ? (
                        <Tip
                          text={
                            playing ? t("builder.row.pauseTip") : t("builder.row.playTip")
                          }
                        >
                          <button
                            type="button"
                            className={
                              focusTrackId === item.id
                                ? "icon-action set-undo-play is-playing"
                                : "icon-action set-undo-play"
                            }
                            onClick={() => toggleTrackPreview(track)}
                            aria-label={
                              playing
                                ? t("builder.row.pauseAria", { name })
                                : t("builder.row.playAria", { name })
                            }
                          >
                            <ActionIcon name={playing ? "pause" : "play"} />
                          </button>
                        </Tip>
                      ) : null}
                      <span className="set-undo-track">{name}</span>
                      <span className="set-undo-place">
                        {t(isFill ? "builder.trim.fillUndoPlace" : "builder.trim.undoPlace", {
                          position: placeOf(item),
                        })}
                      </span>
                      {isFill ? null : (
                        <button
                          type="button"
                          className="btn ghost set-undo-one"
                          aria-label={t("builder.trim.undoOneAria", { name })}
                          onClick={() => undoTrimOne(item.id)}
                        >
                          {t("builder.trim.undoOne")}
                        </button>
                      )}
                    </li>
                  );
                };
                return (
                  <>
                    <div className="set-undo-head">
                      <strong className="set-undo-title">
                        {items.length === 1
                          ? t(isFill ? "builder.trim.fillUndoTitle" : "builder.trim.undoTitle")
                          : t(isFill ? "builder.trim.fillUndoBodyMany" : "builder.trim.undoBodyMany", {
                              count: items.length,
                            })}
                      </strong>
                      <div className="stick-reload-actions">
                        <button type="button" className="btn" onClick={undoTrim}>
                          {t(trimUndoLive.length ? "builder.trim.undo" : "builder.trim.fillUndo")}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => setTrimUndo(null)}
                        >
                          {t("builder.trim.dismiss")}
                        </button>
                      </div>
                    </div>
                    <p className="set-undo-meta">
                      {t(isFill ? "builder.trim.fillUndoHint" : "builder.trim.undoHint")}
                    </p>
                    <ul className="set-undo-list">
                      {sample.map(row)}
                    </ul>
                    {rest.length ? (
                      <details className="set-undo-more">
                        <summary>
                          {t("builder.trim.undoShowRest", { count: rest.length })}
                        </summary>
                        <ul className="set-undo-list">{rest.map(row)}</ul>
                      </details>
                    ) : null}
                  </>
                );
              })()}
            </div>
          ) : null}

          {crateView === "list" ? (
            <div
              id="set-view-list"
              className="crate-view crate-list"
              role="tabpanel"
              aria-labelledby="set-tab-list"
            >
              <div className="crate-list-head">
                <div
                  className="seg crate-list-filter"
                  role="group"
                  aria-label={t("builder.list.filterAria")}
                >
                  <Tip text={t("builder.list.filterSetTitle")}>
                    <button
                      type="button"
                      className={roleFilter === "all" ? "seg-item active" : "seg-item"}
                      onClick={() => setRoleFilter("all")}
                    >
                      {t("builder.list.filterSet")}
                    </button>
                  </Tip>
                  {TRACK_ROLES.map((role, index, all) => (
                    <Tip
                      key={role.id}
                      text={roleHint(t, role.id)}
                      end={index === all.length - 1}
                    >
                      <button
                        type="button"
                        className={
                          roleFilter === role.id ? "seg-item active" : "seg-item"
                        }
                        onClick={() => setRoleFilter(role.id)}
                      >
                        {roleLabel(t, role.id)}
                      </button>
                    </Tip>
                  ))}
                </div>
                {(() => {
                  const listStatus =
                    roleFilter === "all"
                      ? (() => {
                          const playingMs = playedTotalMs(visibleTimeline, blendMs);
                          const overMs = overlapPlannedTotalMs(visibleTimeline, blendMs);
                          const tooLong = playingOverSlot(playingMs, targetMs);
                          const tooShort = playingUnderSlot(playingMs, targetMs);
                          const freeMs = slotFreeMs(playingMs, targetMs);
                          const withBlend = overMs >= 1000;
                          return t(
                            tooLong
                              ? withBlend
                                ? "builder.list.headAllLongBlend"
                                : "builder.list.headAllLong"
                              : tooShort
                                ? withBlend
                                  ? "builder.list.headAllShortBlend"
                                  : "builder.list.headAllShort"
                                : withBlend
                                  ? "builder.list.headAllBlend"
                                  : "builder.list.headAll",
                            {
                              tracks: trackCount(visibleTimeline.length, t),
                              duration: formatDuration(playingMs),
                              over: formatDuration(overMs),
                              free: formatDuration(freeMs),
                              mix: mixLabel,
                              slot: formatDuration(targetMs),
                            },
                          );
                        })()
                      : t("builder.list.headRole", {
                          role: roleLabel(t, roleFilter),
                          tracks: trackCount(visibleTimeline.length, t),
                          duration: formatDuration(
                            visibleTimeline.reduce(
                              (sum, track) => sum + trackPlayedMs(track, blendMs),
                              0,
                            ),
                          ),
                        });
                  const statusTip =
                    roleFilter === "all" ? t("builder.list.statusTip") : listStatus;
                  return (
                    <Tip text={statusTip} className="builder-status-tip">
                      <p
                        className="panel-inline-status builder-status"
                        title={statusTip}
                      >
                        {listStatus}
                      </p>
                    </Tip>
                  );
                })()}
                <div className="list-head-tools">
                  <div
                    className="seg list-density"
                    role="group"
                    aria-label={t("builder.list.densityAria")}
                  >
                    <Tip text={t("builder.list.densityTitle")}>
                      <button
                        type="button"
                        className={
                          listDensity === "comfortable" ? "seg-item active" : "seg-item"
                        }
                        aria-pressed={listDensity === "comfortable"}
                        onClick={() => chooseListDensity("comfortable")}
                      >
                        {t("builder.list.comfortable")}
                      </button>
                    </Tip>
                    <Tip text={t("builder.list.densityTitle")} end>
                      <button
                        type="button"
                        className={listDensity === "compact" ? "seg-item active" : "seg-item"}
                        aria-pressed={listDensity === "compact"}
                        onClick={() => chooseListDensity("compact")}
                      >
                        {t("builder.list.compact")}
                      </button>
                    </Tip>
                  </div>
                  <Hint
                    className="list-icons-hint"
                    text={t("builder.list.iconsLegendAria")}
                    end
                    onMarkClick={() => setIconsLegendOpen(true)}
                    markExpanded={iconsLegendOpen}
                    markControls="set-row-icons-guide"
                  />
                </div>
                {shownTimeline.length > 0 ? (
                  <Tip text={t("builder.list.detailsTitle")} className="list-details-tip" end>
                    <button
                      type="button"
                      className="list-setting list-details-toggle"
                      aria-pressed={
                        shownTimeline.length > 0 &&
                        shownTimeline.every((track) => openDetails.has(track.id))
                      }
                      disabled={shownTimeline.length === 0}
                      onClick={() => {
                        const allOpen = shownTimeline.every((track) =>
                          openDetails.has(track.id),
                        );
                        if (allOpen) {
                          // Close lower bodies; in Kompakt also fold rows back.
                          setOpenDetails(new Set());
                          if (listDensity === "compact") {
                            setExpandedRows(new Set());
                          }
                          return;
                        }
                        const ids = shownTimeline.map((track) => track.id);
                        setOpenDetails(new Set(ids));
                        if (listDensity === "compact") {
                          setExpandedRows((current) => {
                            const next = new Set(current);
                            for (const id of ids) next.add(id);
                            return next;
                          });
                        }
                      }}
                    >
                      {shownTimeline.length > 0 &&
                      shownTimeline.every((track) => openDetails.has(track.id))
                        ? t("builder.list.detailsClose")
                        : t("builder.list.detailsOpen")}
                    </button>
                  </Tip>
                ) : null}
                <div className="crate-list-query">
                  <input
                    type="search"
                    value={listQuery}
                    onChange={(event) => setListQuery(event.target.value)}
                    placeholder={t("builder.list.filterQuery")}
                    aria-label={t("builder.list.filterQueryAria")}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>
              {visibleTimeline.length === 0 ? (
                <div className="empty">
                  {roleFilter !== "all" && draft.tracks.length > 0 ? (
                    <>
                      <p>
                        {t("builder.list.emptyRole", {
                          role: roleLabel(t, roleFilter),
                        })}
                      </p>
                      <p>{t("builder.list.emptyRoleHint")}</p>
                    </>
                  ) : (
                    <>
                      <p>{t("builder.list.empty")}</p>
                      <p>{t("builder.list.emptyHint")}</p>
                    </>
                  )}
                </div>
              ) : shownTimeline.length === 0 ? (
                <p className="crate-list-filter-empty" role="status">
                  {t("analysis.harmonic.filterEmpty")}
                </p>
              ) : (
            <ol
              className={"manual-list" + (listDensity === "compact" ? " is-compact" : "")}
              data-density={listDensity}
            >
              {shownTimeline.map((track) => {
                const detailsOpen = openDetails.has(track.id);
                // Compact one-liner until Details expands into Comfortable chrome
                // (+ Zuklappen). Native <details> summary then matches Comfortable.
                const rowExpanded =
                  listDensity !== "compact" || expandedRows.has(track.id);
                const rowCompact = !rowExpanded;
                const toolsOpen = openToolRows.has(track.id);
                // Compact one-liner: extras stay mounted; CSS shows them when the
                // row is wide enough or when “…Mehr” is open.
                const extraToolsClass = rowCompact ? "compact-extra" : "";
                return (
                <li
                  key={`${track.role}-${track.id}`}
                  id={`track-${track.id}`}
                  data-set-track={track.id}
                  className={[
                    "manual-row",
                    rowCompact ? "is-compact" : "",
                    listDensity === "compact" && rowExpanded ? "is-compact-open" : "",
                    rowCompact && toolsOpen ? "is-tools-open" : "",
                    focusTrackId === track.id ? "focused" : "",
                    dragId === track.id ? "is-dragging" : "",
                    overId === track.id && dragId !== track.id ? "is-over" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    if (overId !== track.id) setOverId(track.id);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const from =
                      event.dataTransfer.getData("text/plain") ||
                      dragIdRef.current ||
                      "";
                    if (from) reorderTrack(from, track.id);
                    dragIdRef.current = null;
                    setDragId(null);
                    setOverId(null);
                  }}
                >
                  <span className="manual-index">
                    <em className="set-pos">{positions.get(track.id) ?? "—"}</em>
                    <Tip text={t("builder.row.dragTitle")}>
                      <button
                        type="button"
                        className="drag-handle"
                        draggable
                        aria-label={t("builder.row.dragAria", {
                          name: track.name,
                        })}
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/plain", track.id);
                          event.dataTransfer.effectAllowed = "move";
                          dragIdRef.current = track.id;
                          const id = track.id;
                          requestAnimationFrame(() => setDragId(id));
                        }}
                        onDragEnd={() => {
                          dragIdRef.current = null;
                          setDragId(null);
                          setOverId(null);
                        }}
                      >
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                      </button>
                    </Tip>
                  </span>
                  <div className="manual-body">
                    <div className="manual-row-main">
                      <div className="manual-select-wrap">
                        <button
                          type="button"
                          className="manual-select"
                          onClick={() => startSetlistPlayer(track.id)}
                        >
                          <TrackArt
                            url={setTrackImageUrl(track, stickCovers)}
                            size={rowCompact ? 32 : 44}
                          />
                          <span className="manual-copy">
                            <span className="manual-title-line">
                              <strong
                                title={
                                  track.durationMs
                                    ? `${track.name} · ${formatDuration(track.durationMs)}`
                                    : track.name
                                }
                              >
                                {track.name}
                              </strong>
                              {draft.openerId === track.id ? (
                                <em className="anchor-pill is-opener">{t("builder.row.openerBadge")}</em>
                              ) : null}
                              {draft.closerId === track.id ? (
                                <em className="anchor-pill is-closer">{t("builder.row.closerBadge")}</em>
                              ) : null}
                              {draft.keptIds?.includes(track.id) ? (
                                <em className="anchor-pill is-keep">{t("builder.row.keepBadge")}</em>
                              ) : null}
                              {draft.pinnedIds?.includes(track.id) ? (
                                <em className="anchor-pill is-pin">{t("builder.row.pinBadge")}</em>
                              ) : null}
                              {draft.unsortedIds?.includes(track.id) ? (
                                <em className="anchor-pill is-unsort">{t("builder.row.unsortBadge")}</em>
                              ) : null}
                              {draft.excludedIds?.includes(track.id) ? (
                                <em className="anchor-pill is-exclude">{t("builder.row.excludeBadge")}</em>
                              ) : null}
                            </span>
                            <span
                              className="manual-artist-line"
                              title={
                                artistLine(track.artists, t) +
                                (track.durationMs
                                  ? ` · ${formatDuration(trackPlayedMs(track, blendMs))}`
                                  : "")
                              }
                            >
                              {artistLine(track.artists, t)}
                              {track.durationMs
                                ? ` · ${formatDuration(trackPlayedMs(track, blendMs))}`
                                : ""}
                            </span>
                            {rowCompact ? (
                              <span className="compact-inline-meta">
                                <SourceBadge
                                  source={track.source}
                                  tip={t("builder.row.sourceTip")}
                                  inline
                                />
                                <span
                                  className="td-values"
                                  title={trackDetailsSummary(track, t)}
                                >
                                  {trackDetailsSummary(track, t)}
                                </span>
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </div>
                      <div className="manual-controls">
                        <div className="manual-meta">
                          <Tip text={t("builder.row.phaseHint")} className="compact-omit">
                            <select
                              value={track.phase}
                              onChange={(e) =>
                                patchTrack(track.id, {
                                  phase: e.target.value as SetPhaseId,
                                })
                              }
                              aria-label={t("builder.row.phaseAria", {
                                name: track.name,
                              })}
                            >
                              {PHASES.map((phase) => (
                                <option key={phase.id} value={phase.id}>
                                  {phaseLabel(t, phase.id)}
                                </option>
                              ))}
                            </select>
                          </Tip>
                          <Tip text={t("builder.row.roleHint")} className="compact-omit">
                            <select
                              value={track.role}
                              onChange={(e) => {
                                const role = e.target.value as TrackRole;
                                patchTrack(track.id, {
                                  role,
                                  why: t("analysis.why.manual"),
                                  // Same rule as in the Rollen view: an Alternative sits in the phase its energy fits.
                                  ...(role === "safety"
                                    ? {
                                        phase: bestPhaseFor(
                                          track,
                                          draft.tracks.filter(
                                            (item) => item.id !== track.id,
                                          ),
                                        ),
                                      }
                                    : {}),
                                });
                              }}
                              aria-label={t("builder.row.roleAria", {
                                name: track.name,
                              })}
                            >
                              {TRACK_ROLES.map((role) => (
                                <option key={role.id} value={role.id}>
                                  {roleLabel(t, role.id)}
                                </option>
                              ))}
                            </select>
                          </Tip>
                        </div>
                        <div className="timeline-tools">
                          <Tip
                            text={
                              previewTransport.trackId === track.id &&
                              previewTransport.playing
                                ? t("builder.row.pauseTip")
                                : t("builder.row.playTip")
                            }
                          >
                            <button
                              type="button"
                              className={
                                focusTrackId === track.id
                                  ? "icon-action is-playing"
                                  : "icon-action"
                              }
                              onClick={() => toggleTrackPreview(track)}
                              aria-label={
                                previewTransport.trackId === track.id &&
                                previewTransport.playing
                                  ? t("builder.row.pauseAria", {
                                      name: track.name,
                                    })
                                  : t("builder.row.playAria", {
                                      name: track.name,
                                    })
                              }
                            >
                              {previewTransport.trackId === track.id &&
                              previewTransport.playing ? (
                                <ActionIcon name="pause" />
                              ) : (
                                <ActionIcon name="play" />
                              )}
                            </button>
                          </Tip>
                          {track.role !== "safety" ? (
                            <Tip
                              className={extraToolsClass}
                              text={t("builder.row.rehearseTip")}
                            >
                              <button
                                type="button"
                                className={
                                  rehearsal && focusTrackId === track.id
                                    ? "icon-action is-playing"
                                    : "icon-action"
                                }
                                onClick={() => rehearseTrack(track)}
                                aria-label={t("builder.row.rehearse")}
                                aria-pressed={rehearsal && focusTrackId === track.id}
                              >
                                <ActionIcon name="rehearse" />
                              </button>
                            </Tip>
                          ) : null}
                          <Tip
                            className={extraToolsClass}
                            text={t("builder.row.moveUpTip")}
                          >
                            <button
                              type="button"
                              className="icon-action"
                              onClick={() => moveTrack(track.id, -1)}
                              aria-label={t("builder.row.moveUpAria", { name: track.name })}
                            >
                              <ActionIcon name="up" />
                            </button>
                          </Tip>
                          <Tip
                            className={extraToolsClass}
                            text={t("builder.row.moveDownTip")}
                          >
                            <button
                              type="button"
                              className="icon-action"
                              onClick={() => moveTrack(track.id, 1)}
                              aria-label={t("builder.row.moveDownAria", { name: track.name })}
                            >
                              <ActionIcon name="down" />
                            </button>
                          </Tip>
                          {track.filePath?.trim() ? (
                            <span className={extraToolsClass || undefined}>
                              <TrackEnergyMenu
                                name={track.name}
                                busy={energyPendingIds.has(track.id)}
                                level={hasKnownEnergy(track) ? track.energyLevel : undefined}
                                onMeasure={() => void recalculateTrackEnergy(track)}
                                onSetLevel={(level) =>
                                  patchTrack(track.id, {
                                    energyLevel: level,
                                    energySource: "manual",
                                  })
                                }
                              />
                            </span>
                          ) : null}
                          {track.role === "safety" ? (
                            <Tip text={t("builder.row.placeInSetTip")}>
                              <button
                                type="button"
                                className="icon-action"
                                aria-expanded={placeFor === track.id}
                                aria-label={t("builder.row.placeInSet")}
                                onClick={() => {
                                  setReplaceFor(null);
                                  setExchangeFor(null);
                                  setPlaceFor((current) =>
                                    current === track.id ? null : track.id,
                                  );
                                }}
                              >
                                <ActionIcon name="place" />
                              </button>
                            </Tip>
                          ) : (
                            <>
                              <Tip
                                text={
                                  playlistPoolCount >= 2
                                    ? t("builder.row.exchangeTitle")
                                    : t("builder.row.exchangeMissing")
                                }
                              >
                                <button
                                  type="button"
                                  className="icon-action"
                                  aria-expanded={exchangeFor === track.id}
                                  aria-label={t("builder.row.exchange")}
                                  disabled={playlistPoolCount < 2}
                                  onClick={() => {
                                    setPlaceFor(null);
                                    setReplaceFor(null);
                                    setExchangeFor((current) =>
                                      current === track.id ? null : track.id,
                                    );
                                  }}
                                >
                                  <ActionIcon name="exchange" />
                                </button>
                              </Tip>
                              <Tip text={t("builder.row.replaceTitle")}>
                                <button
                                  type="button"
                                  className="icon-action"
                                  aria-expanded={replaceFor === track.id}
                                  aria-label={t("builder.row.replace")}
                                  onClick={() => {
                                    setPlaceFor(null);
                                    setExchangeFor(null);
                                    setReplaceFor((current) =>
                                      current === track.id ? null : track.id,
                                    );
                                  }}
                                >
                                  <ActionIcon name="replace" />
                                </button>
                              </Tip>
                            </>
                          )}
                          {track.role !== "safety" ? (
                            <Tip
                              className={extraToolsClass}
                              text={
                                draft.openerId === track.id
                                  ? t("builder.row.clearOpenerTip")
                                  : t("builder.row.setOpenerTitle")
                              }
                            >
                              <button
                                type="button"
                                className={
                                  draft.openerId === track.id
                                    ? "icon-action is-anchor"
                                    : "icon-action"
                                }
                                aria-label={
                                  draft.openerId === track.id
                                    ? t("builder.row.clearOpener")
                                    : t("builder.row.setOpener")
                                }
                                aria-pressed={draft.openerId === track.id}
                                onClick={() =>
                                  setDraft((current) =>
                                    current.openerId === track.id
                                      ? clearOpener(current)
                                      : pinOpener(current, track.id),
                                  )
                                }
                              >
                                <ActionIcon name="opener" />
                              </button>
                            </Tip>
                          ) : null}
                          {track.role !== "safety" ? (
                            <Tip
                              className={extraToolsClass}
                              text={
                                draft.closerId === track.id
                                  ? t("builder.row.clearCloserTip")
                                  : t("builder.row.setCloserTitle")
                              }
                            >
                              <button
                                type="button"
                                className={
                                  draft.closerId === track.id
                                    ? "icon-action is-anchor"
                                    : "icon-action"
                                }
                                aria-label={
                                  draft.closerId === track.id
                                    ? t("builder.row.clearCloser")
                                    : t("builder.row.setCloser")
                                }
                                aria-pressed={draft.closerId === track.id}
                                onClick={() =>
                                  setDraft((current) =>
                                    current.closerId === track.id
                                      ? clearCloser(current)
                                      : pinCloser(current, track.id),
                                  )
                                }
                              >
                                <ActionIcon name="closer" />
                              </button>
                            </Tip>
                          ) : null}
                          <Tip
                            text={
                              draft.keptIds?.includes(track.id)
                                ? t("builder.row.clearKeepTip")
                                : track.role === "safety"
                                  ? t("builder.row.setKeepFromAltTitle")
                                  : t("builder.row.setKeepTitle")
                            }
                          >
                            <button
                              type="button"
                              className={
                                draft.keptIds?.includes(track.id)
                                  ? "icon-action is-keep"
                                  : "icon-action"
                              }
                              aria-label={
                                draft.keptIds?.includes(track.id)
                                  ? t("builder.row.clearKeep")
                                  : t("builder.row.setKeep")
                              }
                              aria-pressed={Boolean(draft.keptIds?.includes(track.id))}
                              onClick={() => {
                                const fromAlt = track.role === "safety";
                                setDraft((current) => toggleKeep(current, track.id));
                                if (fromAlt && !draft.keptIds?.includes(track.id)) {
                                  setStatus(
                                    t("builder.status.keptFromAlt", { name: track.name }),
                                  );
                                }
                              }}
                            >
                              <ActionIcon name="keep" />
                            </button>
                          </Tip>
                          <Tip
                            text={
                              draft.pinnedIds?.includes(track.id)
                                ? t("builder.row.clearPinTip")
                                : track.role === "safety"
                                  ? t("builder.row.setPinFromAltTitle")
                                  : t("builder.row.setPinTitle")
                            }
                          >
                            <button
                              type="button"
                              className={
                                draft.pinnedIds?.includes(track.id)
                                  ? "icon-action is-anchor"
                                  : "icon-action"
                              }
                              aria-label={
                                draft.pinnedIds?.includes(track.id)
                                  ? t("builder.row.clearPin")
                                  : t("builder.row.setPin")
                              }
                              aria-pressed={Boolean(draft.pinnedIds?.includes(track.id))}
                              onClick={() => {
                                const fromAlt = track.role === "safety";
                                setDraft((current) => toggleKeepPin(current, track.id));
                                if (fromAlt && !draft.pinnedIds?.includes(track.id)) {
                                  setStatus(
                                    t("builder.status.pinnedFromAlt", { name: track.name }),
                                  );
                                }
                              }}
                            >
                              <ActionIcon name="pin" />
                            </button>
                          </Tip>
                          <Tip
                            className={extraToolsClass}
                            text={
                              draft.unsortedIds?.includes(track.id)
                                ? t("builder.row.unsortClearTip")
                                : t("builder.row.unsortTip")
                            }
                          >
                            <button
                              type="button"
                              className={
                                draft.unsortedIds?.includes(track.id)
                                  ? "icon-action is-unsort"
                                  : "icon-action"
                              }
                              aria-label={
                                draft.unsortedIds?.includes(track.id)
                                  ? t("builder.row.unsortClear")
                                  : t("builder.row.unsort")
                              }
                              aria-pressed={Boolean(draft.unsortedIds?.includes(track.id))}
                              onClick={() =>
                                setDraft((current) => toggleUnsort(current, track.id))
                              }
                            >
                              <ActionIcon name="unsort" />
                            </button>
                          </Tip>
                          <Tip
                            className={extraToolsClass}
                            text={
                              draft.excludedIds?.includes(track.id)
                                ? t("builder.row.clearExcludeTip")
                                : t("builder.row.setExcludeTitle")
                            }
                          >
                            <button
                              type="button"
                              className={
                                draft.excludedIds?.includes(track.id)
                                  ? "icon-action is-exclude"
                                  : "icon-action"
                              }
                              aria-label={
                                draft.excludedIds?.includes(track.id)
                                  ? t("builder.row.clearExclude")
                                  : t("builder.row.setExclude")
                              }
                              aria-pressed={Boolean(draft.excludedIds?.includes(track.id))}
                              onClick={() => {
                                const wasExcluded = draft.excludedIds?.includes(track.id);
                                setDraft((current) =>
                                  toggleExclude(
                                    current,
                                    track.id,
                                    t("analysis.why.excluded"),
                                  ),
                                );
                                setStatus(
                                  t(
                                    wasExcluded
                                      ? "builder.status.excludeCleared"
                                      : "builder.status.excluded",
                                    { name: track.name },
                                  ),
                                );
                              }}
                            >
                              <ActionIcon name="exclude" />
                            </button>
                          </Tip>
                          {listDensity === "compact" && rowCompact ? (
                            <Tip
                              className="compact-tools-toggle-tip"
                              text={
                                toolsOpen
                                  ? t("builder.list.fewerToolsTip")
                                  : t("builder.list.moreToolsTip")
                              }
                            >
                              <button
                                type="button"
                                className={
                                  toolsOpen
                                    ? "icon-action is-tools-toggle is-open"
                                    : "icon-action is-tools-toggle"
                                }
                                aria-expanded={toolsOpen}
                                aria-label={
                                  toolsOpen
                                    ? t("builder.list.fewerTools")
                                    : t("builder.list.moreTools")
                                }
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  toggleToolRow(track.id);
                                }}
                              >
                                <ActionIcon name="more" />
                              </button>
                            </Tip>
                          ) : null}
                          <span className="timeline-tools-tail">
                            {listDensity === "compact" && rowCompact ? (
                              <Tip
                                className="compact-details-tip"
                                text={t("builder.list.detailsTitle")}
                              >
                                <button
                                  type="button"
                                  className={
                                    detailsOpen
                                      ? "compact-details-btn is-open"
                                      : "compact-details-btn"
                                  }
                                  aria-expanded={detailsOpen}
                                  aria-label={
                                    detailsOpen
                                      ? t("builder.list.detailsClose")
                                      : t("builder.list.detailsOpen")
                                  }
                                  onClick={() => toggleTrackDetails(track.id)}
                                >
                                  <span>{t("builder.list.details")}</span>
                                  <span
                                    className="compact-details-chevron"
                                    aria-hidden="true"
                                  />
                                </button>
                              </Tip>
                            ) : null}
                            {listDensity === "compact" && rowExpanded ? (
                              <Tip
                                className="compact-details-tip"
                                text={t("builder.list.collapseRowTip")}
                                end
                              >
                                <button
                                  type="button"
                                  className="compact-details-btn is-collapse"
                                  aria-label={t("builder.list.collapseRow")}
                                  onClick={() => collapseTrackRow(track.id)}
                                >
                                  <span>{t("builder.list.collapseRow")}</span>
                                </button>
                              </Tip>
                            ) : null}
                            <Tip text={t("builder.row.removeTip")} end>
                              <button
                                type="button"
                                className="icon-action danger"
                                onClick={() => removeTrack(track.id)}
                                aria-label={t("builder.row.removeAria", {
                                  name: track.name,
                                })}
                              >
                                <ActionIcon name="remove" />
                              </button>
                            </Tip>
                          </span>
                        </div>
                      </div>
                    </div>
                    {rowCompact && (track.role !== "safety" || track.why) ? (
                      <div className="manual-subline">
                        {track.role !== "safety" ? (
                          <MixJoinLine tracks={mainTracks} track={track} />
                        ) : null}
                        {track.why ? (
                          <p className="why-inline">
                            <strong>{t("builder.row.why")}</strong>{" "}
                            {localizeWhy(track.why, t)}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    {replaceFor === track.id ? (
                      <ReplaceMenu
                        tracks={draft.tracks}
                        targetId={track.id}
                        onReplace={replaceTrack}
                        onClose={() => setReplaceFor(null)}
                        library={libraryRows}
                        onReplaceFromLibrary={replaceFromLibrary}
                        onPlayRow={playLibraryRow}
                        onPlayTrack={toggleTrackPreview}
                        playingId={
                          previewTransport.playing ? previewTransport.trackId : null
                        }
                      />
                    ) : null}
                    {exchangeFor === track.id ? (
                      <ReplaceMenu
                        tracks={draft.tracks}
                        targetId={track.id}
                        onReplace={replaceTrack}
                        onClose={() => setExchangeFor(null)}
                        playlistOnly
                        playlistPool={resolvedPlaylistPool}
                        onReplaceFromPool={replaceFromPool}
                        onPlayPool={playPoolTrack}
                        onPlayTrack={toggleTrackPreview}
                        playingId={
                          previewTransport.playing ? previewTransport.trackId : null
                        }
                      />
                    ) : null}
                    {placeFor === track.id ? (
                      <PlaceInSetMenu
                        tracks={draft.tracks}
                        altId={track.id}
                        onPlace={(relativeId, side) =>
                          placeAlternative(track.id, relativeId, side)
                        }
                        onClose={() => setPlaceFor(null)}
                      />
                    ) : null}
                    <details
                      className="track-details"
                      open={openDetails.has(track.id)}
                      onToggle={(event) => {
                        const open = event.currentTarget.open;
                        setOpenDetails((current) => {
                          if (current.has(track.id) === open) return current;
                          const next = new Set(current);
                          if (open) next.add(track.id);
                          else next.delete(track.id);
                          return next;
                        });
                      }}
                    >
                      <summary>
                        <span className="td-label">{t("builder.row.details")}</span>
                        {rowCompact ? null : (
                          <SourceBadge
                            source={track.source}
                            tip={t("builder.row.sourceTip")}
                            inline
                          />
                        )}
                        <span className="td-values">{trackDetailsSummary(track, t)}</span>
                        {!rowCompact && track.role !== "safety" ? (
                          <MixJoinLine tracks={mainTracks} track={track} />
                        ) : null}
                        {!rowCompact && track.why ? (
                          <span className="why-inline">
                            <strong>{t("builder.row.why")}</strong>{" "}
                            {localizeWhy(track.why, t)}
                          </span>
                        ) : null}
                      </summary>
                    <div className="track-meta-line">
                    <button
                      type="button"
                      className="track-id3-toggle"
                      title={t("builder.row.mp3TagsTip")}
                      aria-expanded={false}
                      onClick={(event) => {
                        const fold = event.currentTarget
                          .closest(".track-details")
                          ?.querySelector(".track-id3-fold");
                        if (!(fold instanceof HTMLDetailsElement)) return;
                        fold.open = !fold.open;
                        event.currentTarget.setAttribute("aria-expanded", String(fold.open));
                      }}
                    >
                      <i className="track-id3-chevron" aria-hidden />
                      {t("builder.row.mp3Tags")}
                    </button>
                    <label className="manual-comment">
                      <span>{t("builder.row.setNote")}</span>
                      <textarea
                        value={track.comment || ""}
                        rows={1}
                        placeholder={t("builder.row.setNotePlaceholder")}
                        title={t("builder.row.setNoteTip")}
                        onChange={(e) =>
                          patchTrack(track.id, {
                            comment: e.target.value,
                          })
                        }
                      />
                    </label>
                    <div className="manual-extra">
                      <label className="manual-length">
                        <span>{t("builder.row.bpmLabel")}</span>
                        <input
                          className="manual-bpm"
                          value={track.bpm}
                          onChange={(e) =>
                            patchTrack(track.id, { bpm: e.target.value })
                          }
                          placeholder={t("builder.row.bpmPlaceholder")}
                          aria-label={t("builder.row.bpmAria", { name: track.name })}
                          title={t("builder.row.bpmHint")}
                        />
                      </label>
                      <label className="manual-length">
                        <span>{t("builder.row.keyLabel")}</span>
                        <select
                          className="manual-key"
                          value={track.keyCamelot}
                          onChange={(e) =>
                            patchTrack(track.id, { keyCamelot: e.target.value })
                          }
                          aria-label={t("builder.row.keyAria", { name: track.name })}
                          title={t("builder.row.keyHint")}
                        >
                        <option value="">{t("builder.row.keyOption")}</option>
                        {CAMELOT_CODES.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                        </select>
                      </label>
                      <select
                        value={hasKnownEnergy(track) ? (track.energyLevel ?? "") : ""}
                        onChange={(e) => {
                          const energyLevel = e.target.value
                            ? Number(e.target.value)
                            : undefined;
                          patchTrack(track.id, {
                            energyLevel,
                            energySource: energyLevel != null ? "manual" : undefined,
                          });
                          setMp3Comments((current) => {
                            if (!(track.id in current)) return current;
                            return {
                              ...current,
                              [track.id]:
                                energyLevel != null
                                  ? applyEnergyToken(current[track.id], energyLevel)
                                  : current[track.id],
                            };
                          });
                        }}
                        aria-label={t("builder.row.energyAria", { name: track.name })}
                        title={t("builder.row.energyHint")}
                      >
                        <option value="">{t("builder.row.energyOption")}</option>
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((level) => (
                          <option key={level} value={level}>
                            {t("builder.row.energy", { level })}
                          </option>
                        ))}
                      </select>
                      <div className="manual-transition">
                        <label className="manual-length">
                          <span>{t("builder.row.blendLabel")}</span>
                          <select
                            value={track.transition}
                            onChange={(e) =>
                              patchTrack(
                                track.id,
                                transitionOverlapPatch(e.target.value as TransitionVerb),
                              )
                            }
                            aria-label={t("builder.row.transitionAria", { name: track.name })}
                            title={t("builder.row.transitionHint")}
                          >
                            {TRANSITIONS.map((item) => (
                              <option
                                key={item.id}
                                value={item.id}
                                title={transitionHint(t, item.id)}
                              >
                                {transitionLabel(t, item.id)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="manual-length">
                          <span>{t("builder.row.length")}</span>
                          <OverlapField
                            className="manual-overlap"
                            transition={track.transition}
                            overlapMs={track.overlapMs}
                            blendMs={blendMs}
                            durationMs={track.durationMs}
                            title={t("builder.row.overlapHint")}
                            ariaLabel={t("builder.row.length")}
                            onCommit={(ms) => patchTrack(track.id, { overlapMs: ms })}
                          />
                        </label>
                      </div>
                    </div>
                    </div>
                    <details
                      className="track-id3-fold"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <summary tabIndex={-1} aria-hidden="true">
                        {t("builder.row.mp3Tags")}
                      </summary>
                    <div className="track-id3-panel">
                    <div className="track-id3">
                      <label>
                        <span>{t("builder.row.titleLabel")}</span>
                        <input
                          value={track.name}
                          onChange={(e) =>
                            patchTrack(track.id, { name: e.target.value })
                          }
                          aria-label={t("builder.row.titleAria", { name: track.name })}
                        />
                      </label>
                      <label>
                        <span>{t("builder.row.artistLabel")}</span>
                        <input
                          value={track.artists.join(", ")}
                          onChange={(e) =>
                            patchTrack(track.id, {
                              artists: e.target.value.split(",").map((name) => name.trim()),
                            })
                          }
                          aria-label={t("builder.row.artistAria", { name: track.name })}
                        />
                      </label>
                      <label>
                        <span>{t("builder.row.albumLabel")}</span>
                        <input
                          value={track.album}
                          onChange={(e) =>
                            patchTrack(track.id, { album: e.target.value })
                          }
                          aria-label={t("builder.row.albumAria", { name: track.name })}
                        />
                      </label>
                      <label className="id3-genre">
                        <span>{t("builder.row.genreLabel")}</span>
                        <Id3GenreField
                          value={track.genre ?? ""}
                          suggestions={genreSuggestions}
                          placeholder={t("builder.row.genrePlaceholder")}
                          ariaLabel={t("builder.row.genreAria", { name: track.name })}
                          onChange={(genre) => patchTrack(track.id, { genre })}
                        />
                      </label>
                    </div>
                    <div className="id3-genre-picks" role="group" aria-label={t("builder.row.genreLabel")}>
                      {ID3_GENRE_CHIPS.map((name) => (
                        <button
                          key={name}
                          type="button"
                          className="id3-genre-chip"
                          aria-pressed={track.genre === name}
                          onClick={() =>
                            patchTrack(track.id, {
                              genre: track.genre === name ? "" : name,
                            })
                          }
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                    <div className="id3-crate">
                      <span className="id3-crate-label">{t("builder.row.colorLabel")}</span>
                      <div
                        className="id3-colors"
                        role="radiogroup"
                        aria-label={t("builder.row.colorAria", { name: track.name })}
                      >
                        <button
                          type="button"
                          className="id3-color-chip"
                          aria-pressed={!track.color}
                          onClick={() => patchTrack(track.id, { color: 0 })}
                        >
                          <span className="id3-color-swatch is-none" aria-hidden />
                          {t("library.filter.colorNone")}
                        </button>
                        {ID3_COLORS.map((color) => (
                          <button
                            key={color.id}
                            type="button"
                            className="id3-color-chip"
                            aria-pressed={track.color === color.id}
                            onClick={() =>
                              patchTrack(track.id, {
                                color: track.color === color.id ? 0 : color.id,
                              })
                            }
                          >
                            <span
                              className="id3-color-swatch"
                              style={{ background: REKORDBOX_COLOR_HEX[color.id] }}
                              aria-hidden
                            />
                            {t(color.key)}
                          </button>
                        ))}
                      </div>
                      <span className="id3-crate-label">{t("builder.row.starsLabel")}</span>
                      <div
                        className="id3-stars"
                        role="radiogroup"
                        aria-label={t("builder.row.starsAria", {
                          name: track.name,
                          n: track.rating ?? 0,
                        })}
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className="id3-star"
                            aria-pressed={(track.rating ?? 0) >= n}
                            title={t("builder.row.starsAria", { name: track.name, n })}
                            onClick={() =>
                              patchTrack(track.id, {
                                rating: track.rating === n ? 0 : n,
                              })
                            }
                          >
                            {(track.rating ?? 0) >= n ? "★" : "☆"}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="manual-comment">
                      <span>{t("builder.row.mp3Comment")}</span>
                      <textarea
                        value={mp3CommentValue(track)}
                        rows={1}
                        placeholder={t("builder.row.mp3CommentPlaceholder")}
                        title={t("builder.row.mp3CommentTip")}
                        onChange={(e) =>
                          setMp3Comments((current) => ({
                            ...current,
                            [track.id]: e.target.value,
                          }))
                        }
                      />
                    </label>
                    {track.filePath?.trim() ? (
                      <div className="id3-write-row">
                        <button
                          type="button"
                          className="btn ghost"
                          title={t("builder.row.writeTagsTip")}
                          onClick={() => void writeTrackTags(track)}
                        >
                          {t("builder.row.writeTags")}
                        </button>
                        <span className="id3-write-hint">{t("builder.row.writeTagsHint")}</span>
                      </div>
                    ) : null}
                    </div>
                    </details>
                    </details>
                  </div>
                </li>
                );
              })}
            </ol>
              )}
            </div>
          ) : null}

          {crateView === "roles" ? (
            <div id="set-view-roles" className="crate-view" role="tabpanel" aria-labelledby="set-tab-roles">
          <RoleCrates
            embedded
            tracks={draft.tracks}
            positions={positions}
            activeRole={activeRole}
            focusedTrackId={focusTrackId}
            onSelectRole={(role) => {
              setActiveRole(role);
              setRoleFilter(role);
            }}
            onReplace={replaceTrack}
            onRemove={removeTrack}
            library={libraryRows}
            onAssignRoles={assignRoles}
            canAssignRoles={mainTracks.length >= 2}
            onSetPhase={(id, phase) =>
              patchTrack(id, { phase, why: t("analysis.why.manual") })
            }
            onFillPlanB={fillPlanB}
            onOpenLibrary={openLibrary}
            onPlayLibrary={playLibraryRow}
            playingLibraryId={previewTransport.playing ? previewTransport.trackId : null}
            onAddAlternative={(row, phase) =>
              addLibraryTrack(libraryTrackToSetTrack(row, phase, "safety", t))
            }
            onMoveRole={(id, role) => {
              const moving = draft.tracks.find((item) => item.id === id);
              patchTrack(id, {
                role,
                why: t("analysis.why.manual"),
                // Landing in Alternativen: keep the phase if the energy fits, else take the best one.
                ...(role === "safety" && moving
                  ? { phase: bestPhaseFor(moving, draft.tracks.filter((item) => item.id !== id)) }
                  : {}),
              });
              setActiveRole(role);
              setRoleFilter(role);
            }}
            onFocusTrack={(id) => {
              setFocusTrackId(id);
              const track = draft.tracks.find((item) => item.id === id);
              if (track) {
                setActivePhase(track.phase);
                setActiveRole(track.role);
                setRoleFilter(track.role);
                requestAnimationFrame(() => {
                  document
                    .getElementById(`track-${id}`)
                    ?.scrollIntoView({ behavior: "smooth", block: "center" });
                });
              }
            }}
          />
            </div>
          ) : null}

          {crateView === "keys" ? (
            <div id="set-view-keys" className="crate-view" role="tabpanel" aria-labelledby="set-tab-keys">
      <section className="curve" aria-label={t("builder.curve.aria")}>
        <div className="curve-head">
          <h2>{t("builder.curve.title")}</h2>
          <p
            className={filledMs > targetMs ? "curve-overrun" : undefined}
            role={filledMs > targetMs ? "status" : undefined}
          >
            {t(
              filledMs > targetMs ? "builder.curve.summaryOver" : "builder.curve.summary",
              {
                duration: formatDuration(filledMs),
                minutes: draft.durationMinutes,
                performance: mainTracks.length,
                safety: draft.tracks.filter((track) => track.role === "safety").length,
              },
            )}
          </p>
          {filledMs > targetMs ? (
            <strong className="curve-overrun-warning">
              {t("builder.curve.overrun", {
                duration: formatDuration(filledMs - targetMs),
              })}
            </strong>
          ) : null}
        </div>
        <details className="explain-fold nested principles">
          <summary>
            <span>{t("builder.curve.principles")}</span>
            <em className="fold-toggle" />
          </summary>
          <div className="explain-body">
            <p>{t("builder.curve.principlesIntro")}</p>
            <ul className="explain-steps">
              {prepPrinciplesFor(t).map((item) => (
                <li key={item.title}>
                  <strong>{item.title}</strong>
                  <span>{item.body}</span>
                </li>
              ))}
            </ul>
          </div>
        </details>
        <div className="phase-grid">
          {PHASES.map((phase) => {
            const actual = phaseDurationMs(draft.tracks, phase.id, blendMs);
            const target = targetMs * phase.share;
            const ratio = target > 0 ? actual / target : 0;
            const minutes = Math.round(target / 60000);
            const active = activePhase === phase.id;
            const label = t("builder.curve.phaseLabel", {
              phase: phaseLabel(t, phase.id),
              actual: formatDuration(actual),
              minutes,
            });
            const overrun =
              ratio > 1
                ? t("builder.curve.phaseOverrun", {
                    duration: formatDuration(actual - target),
                  })
                : "";
            const clickHint = `${t("builder.curve.phaseClick", { label })}${
              overrun ? ` ${overrun}` : ""
            }`;
            const peek = playableQueue(draft.tracks, draft.excludedIds).filter(
              (track) => track.phase === phase.id && track.name.trim(),
            );
            const peekShown = peek.slice(0, 3);
            const peekMore = peek.length - peekShown.length;
            return (
              <div key={phase.id} className="phase-slot">
                <button
                  type="button"
                  className={["curve-seg", active ? "active" : "", ratio > 1 ? "over" : ""]
                    .filter(Boolean)
                    .join(" ")}
                  title={label}
                  aria-label={clickHint}
                  aria-pressed={active}
                  onClick={() => setActivePhase(phase.id)}
                >
                  <i style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
                </button>
                <button
                  type="button"
                  className={["phase", active ? "active" : "", ratio > 1 ? "over" : ""]
                    .filter(Boolean)
                    .join(" ")}
                  aria-pressed={active}
                  title={clickHint}
                  onClick={() => setActivePhase(phase.id)}
                >
                  <strong>{phaseLabel(t, phase.id)}</strong>
                  <span className="phase-hint">{phaseHint(t, phase.id)}</span>
                  <em>
                    {t("builder.curve.phaseTime", {
                      actual: formatDuration(actual),
                      minutes,
                    })}
                  </em>
                  {overrun ? <b className="phase-overrun">{overrun}</b> : null}
                  {peekShown.length > 0 ? (
                    <ul className="phase-peek">
                      {peekShown.map((track) => (
                        <li key={track.id} title={track.name.trim()}>
                          {track.name.trim()}
                        </li>
                      ))}
                      {peekMore > 0 ? <li className="phase-peek-more">+{peekMore}</li> : null}
                    </ul>
                  ) : null}
                </button>
                <label className="phase-purpose">
                  <input
                    value={draft.phaseNote?.[phase.id] ?? ""}
                    placeholder={t("builder.phase.purposePlaceholder")}
                    aria-label={t("builder.phase.purpose", {
                      phase: phaseLabel(t, phase.id),
                    })}
                    onChange={(event) => setPhaseNote(phase.id, event.target.value)}
                  />
                </label>
              </div>
            );
          })}
        </div>
        <p className="curve-note">
          {t(plannedJoins ? "builder.curve.notePlan" : "builder.curve.note", {
            mix: formatDuration(blendMs),
          })}
        </p>
        {activeGuide ? (
          <p className="guide-line">
            <strong>
              {phaseWindowLabel(draft.durationMinutes, activePhase, t)}
            </strong>{" "}
            — {activeGuide.focus}
          </p>
        ) : null}
      </section>
              <EnergyPath
                tracks={draft.tracks}
                onPlayTrack={toggleTrackPreview}
                activeId={focusTrackId}
                playingId={
                  previewTransport.playing ? previewTransport.trackId : null
                }
              />
              <HarmonicPath
                tracks={draft.tracks}
                onSort={sortSet}
                onReorder={reorderTrack}
                pinnedCount={midPinnedCount}
                embedded
                onPlayTrack={toggleTrackPreview}
                activeId={focusTrackId}
                playingId={
                  previewTransport.playing ? previewTransport.trackId : null
                }
              />
            </div>
          ) : null}
        </section>
      </details>

      <details
        className="explain-fold section-fold"
        open={settingsOpen}
        onToggle={(event) => setSettingsOpen(event.currentTarget.open)}
      >
        <summary>
          <span>{t("builder.settings.title")}</span>
          <em>{settingsNoteText}</em>
        </summary>
        {renderSetups()}
      </details>

      <PreviewPlayer
        tracks={playerTracks}
        currentId={focusTrackId}
        lightEpoch={setlistLightEpoch}
        onChange={(id) => setFocusTrackId(id)}
        onClose={() => {
          setFocusTrackId(null);
          setRehearsal(false);
        }}
        blendMs={blendMs}
        onStickMediaLost={() => reportStickLost(true)}
        onCues={(id, cues) => {
          patchTrack(id, { cues });
          // A library or pool preview is not in the set. The player reads that
          // copy, so cue edits have to land here or Structure looks dead.
          setLibraryPreview((current) => (current?.id === id ? { ...current, cues } : current));
        }}
        rehearsal={
          rehearsal
            ? {
                onTransition: (id, value) => patchTrack(id, transitionOverlapPatch(value)),
                onOverlap: (id, overlapMs) => patchTrack(id, { overlapMs }),
                onNote: (id, value) => patchTrack(id, { comment: value }),
              }
            : null
        }
        actions={{
          trackIds: draft.tracks.map((item) => item.id),
          pinnedIds: draft.pinnedIds,
          keptIds: draft.keptIds,
          excludedIds: draft.excludedIds,
          unsortedIds: draft.unsortedIds,
          openerId: draft.openerId,
          closerId: draft.closerId,
          onKeep: (id) => setDraft((current) => toggleKeep(current, id)),
          onExclude: (id) =>
            setDraft((current) =>
              current.excludedIds?.includes(id)
                ? restoreExcludedTrack(current, id)
                : toggleExclude(current, id, t("analysis.why.excluded")),
            ),
          onPin: (id) => setDraft((current) => toggleKeepPin(current, id)),
          onUnsort: (id) => setDraft((current) => toggleUnsort(current, id)),
          onDelete: deleteFromPlayer,
          onMove: (id, direction) => moveTrack(id, direction),
          onExchange: (id) => {
            setPlaceFor(null);
            setReplaceFor(null);
            setExchangeFor((current) => (current === id ? null : id));
          },
          onReplace: (id) => {
            setPlaceFor(null);
            setExchangeFor(null);
            setReplaceFor((current) => (current === id ? null : id));
          },
          onPlace: (id) => {
            setReplaceFor(null);
            setExchangeFor(null);
            setPlaceFor((current) => (current === id ? null : id));
          },
          exchangeReady: playlistPoolCount >= 2,
          safetyIds: draft.tracks.filter((item) => item.role === "safety").map((item) => item.id),
          onOpener: (id) =>
            setDraft((current) => {
              if (current.openerId === id) return clearOpener(current);
              const track = current.tracks.find((item) => item.id === id);
              const ready = track?.role === "safety" ? placeInPerformance(current, id) : current;
              return pinOpener(
                {
                  ...ready,
                  unsortedIds: normalizeUnsortedIds(
                    ready.unsortedIds?.filter((item) => item !== id),
                  ),
                },
                id,
              );
            }),
          onCloser: (id) =>
            setDraft((current) => {
              if (current.closerId === id) return clearCloser(current);
              const track = current.tracks.find((item) => item.id === id);
              const ready = track?.role === "safety" ? placeInPerformance(current, id) : current;
              return pinCloser(
                {
                  ...ready,
                  unsortedIds: normalizeUnsortedIds(
                    ready.unsortedIds?.filter((item) => item !== id),
                  ),
                },
                id,
              );
            }),
        }}
      />
    </div>
  );
}
