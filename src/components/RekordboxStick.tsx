"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FieldNoticeView, type FieldNotice } from "@/components/FieldNotice";
import {
  readRekordboxStick,
  stickLibraryRows,
  type RekordboxStickSet,
  type StickTrack,
} from "@/lib/rekordbox-stick";
import { errorText, LocalizedError } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/react";
import { rememberStickFiles } from "@/lib/stick-audio";
import { requestPreviewPause } from "@/lib/preview-transport";
import { formatDuration, trackCount } from "@/lib/set";
import {
  isAbsentStickMiss,
  isPickerBlocked,
  isStickEjecting,
  loadPersistedStickHandle,
  pickAndRememberStick,
  prepareStickEject,
  readStickFromHandle,
  requestStickEject,
  requestStickRepair,
  rememberStickHandle,
  stickKeepOnLoadFail,
  stickPermission,
  stickPicker,
  stickShowErrorNotice,
} from "@/lib/stick-session";
import { ActionIcon } from "@/components/ActionIcon";
import { Hint } from "@/components/Hint";
import { SetEnergyMenu, SetMagicCueMenu } from "@/components/SetTakeaway";
import { StickHealthCard } from "@/components/StickHealthCard";
import { probeStickAlive } from "@/lib/stick-alive";
import { inspectStick, inspectStickFiles, pdbSummaryOf, type StickHealth } from "@/lib/stick-health";
import {
  checkStickPlaylists,
  playlistsFromStickSets,
  usbAudioGapCount,
  usbCheckBlocksReady,
  type StickUsbCheck,
} from "@/lib/stick-usb-check";
import { inspectStickUsb, inspectStickUsbFiles } from "@/lib/stick-usb-probe";
import { isStickReadBusy } from "@/lib/stick-busy";
import {
  energyJobForPlaylist,
  enqueueWork,
  magicJobForPlaylist,
  type WorkJobSnapshot,
} from "@/lib/work-queue";
import {
  prepareStickForPlayers,
  restorePlayerLibrary,
  type DirLike,
  type StickPrepareReporter,
} from "@/lib/rekordbox-stick-write";
import {
  listStickSnapshots,
  restoreStickSnapshot,
  syncStickSnapshots,
  type StickSnapshotInfo,
} from "@/lib/stick-snapshot";
import {
  clearSavedVolumeName,
  desktopVolumeName,
  localStickVolume,
  readSavedVolumeName,
  savedVolumeHandle,
  saveVolumeName,
  type PioneerVolumeInfo,
} from "@/lib/stick-volume-client";
import {
  desktopStickToOpen,
  desktopVolumeUnmounted,
  formatMacBytes,
  isSafeVolumeName,
  pdbTooLargeToParse,
  stickVolumeFlag,
  stickVolumeName,
} from "@/lib/stick-volumes";
import {
  hasKnownEnergy,
  stickEnergyCoverage,
  type EnergyScan,
} from "@/lib/energy";
import {
  hasKnownCues,
  stickCueCoverage,
  type CueScan,
} from "@/lib/playlist-magic-cues";


export type StickStatusSlice = {
  health: StickHealth;
  usbCheck?: StickUsbCheck | null;
  checkingHealth: boolean;
  healthRoot: DirLike | null;
  refreshHealth: () => void | Promise<void>;
  onPrepare?: (report?: StickPrepareReporter) => void | Promise<void>;
  onRestoreLibrary?: (report?: StickPrepareReporter) => void | Promise<void>;
  onEject?: () => void | Promise<void>;
  onRepair?: () => void | Promise<void>;
};

type Props = {
  busy: boolean;
  onIndexed: (
    rows: Array<{
      artist: string;
      title: string;
      key: string;
      bpm: string;
      energy?: number;
      stick?: StickTrack;
    }>,
  ) => void;
  onStickStatus?: (status: StickStatusSlice | null) => void;
  /** Playlists and history, so Build set can start from one. */
  onSets?: (sets: RekordboxStickSet[]) => void;
  /** Filled with the existing folder picker. Null when this pane is unmounted. */
  chooseStick?: RefObject<(() => void) | null>;
  /**
   * Soft restore: remembered handle + permission prompt, no directory picker.
   * True when label/sets/health are live again. Null when this pane is unmounted.
   */
  reconnectStick?: RefObject<(() => Promise<boolean>) | null>;
  /** Collection XML playlists, when the DJ loaded a rekordbox collection. */
  collectionSets?: RekordboxStickSet[] | null;
  onSyncStick?: () => void;
  onLoadCollection?: () => void;
};

/** Fills `{name}` placeholders of a translated text with elements (code, strong …). */
function rich(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).map((chunk, index) => {
    const name = /^\{(\w+)\}$/.exec(chunk)?.[1];
    return name && name in parts ? <Fragment key={index}>{parts[name]}</Fragment> : chunk;
  });
}

/** What went wrong, kept as data so the notice follows the language switcher. */
type StickError =
  | { kind: "noSets" }
  | { kind: "empty" }
  | { kind: "blocked" }
  | { kind: "gone" }
  | { kind: "read"; error: unknown }
  | { kind: "health"; error: unknown };

type LoadPhase = "idle" | "picking" | "listing" | "reading";

export function StickSetList({
  sets,
  pending = false,
  energyScan = null,
  energyBusy = false,
  energyJobs = [],
  magicJobs = [],
  energyTagsReady = true,
  tagsProgress = null,
  cueScan = null,
  cuesProgress = null,
  cuesReady = true,
  stickReady = false,
  onTake,
  onDelete,
  onChooseStick,
  onReadEnergy,
  onMeasureMissing,
  onMeasureAll,
  onWriteEnergy,
  onReadCues,
  onMissingMix,
  onMissingOut,
  onAllMix,
  onAllOut,
}: {
  sets: RekordboxStickSet[];
  pending?: boolean;
  energyScan?: EnergyScan | null;
  energyBusy?: boolean;
  energyJobs?: readonly WorkJobSnapshot[];
  magicJobs?: readonly WorkJobSnapshot[];
  /** False while ID3 energy is still being read after a stick load. */
  energyTagsReady?: boolean;
  /** Unique files already opened while energy tags are still loading. */
  tagsProgress?: { done: number; total: number } | null;
  cueScan?: CueScan | null;
  /** Unique files already opened while hot cues are still loading. */
  cuesProgress?: { done: number; total: number } | null;
  /** False while hot cues are still being read after a stick load. */
  cuesReady?: boolean;
  stickReady?: boolean;
  onTake: (set: RekordboxStickSet) => void;
  onDelete?: (set: RekordboxStickSet) => void;
  onChooseStick?: () => void;
  onReadEnergy?: (set: RekordboxStickSet) => void;
  onMeasureMissing?: (set: RekordboxStickSet) => void;
  onMeasureAll?: (set: RekordboxStickSet) => void;
  onWriteEnergy?: (set: RekordboxStickSet) => void;
  onReadCues?: (set: RekordboxStickSet) => void;
  onMissingMix?: (set: RekordboxStickSet) => void;
  onMissingOut?: (set: RekordboxStickSet) => void;
  onAllMix?: (set: RekordboxStickSet) => void;
  onAllOut?: (set: RekordboxStickSet) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "playlist" | "history">("all");
  const kindLabel = (set: RekordboxStickSet) =>
    t(set.kind === "history" ? "library.stick.history" : "library.stick.playlist");
  const needle = query.trim().toLowerCase();
  const bothKinds =
    sets.some((set) => set.kind === "playlist") &&
    sets.some((set) => set.kind === "history");
  const visible = sets.filter((set) => {
    if (kind !== "all" && set.kind !== kind) return false;
    if (!needle) return true;
    return `${set.name} ${set.path}`.toLowerCase().includes(needle);
  });
  const kinds = [
    ["all", "library.stick.kindAll"],
    ["playlist", "library.stick.kindPlaylist"],
    ["history", "library.stick.kindHistory"],
  ] as const;

  function latestHistoryTrack(set: RekordboxStickSet) {
    if (set.kind !== "history" || !set.tracks.length) return "";
    // Play order from export.pdb — last row is the most recent track in the session.
    for (const row of [...set.tracks].reverse()) {
      const track = [row.artist, row.title].filter(Boolean).join(" — ");
      if (track) return track;
    }
    return "";
  }

  return (
    <details className="explain-fold nested stick-sets-fold" open>
      <summary>
        <h3 className="library-browser-title">
          <Hint className="library-browser-heading" text={t("builder.playlist.note")}>
            {t("builder.playlist.title")}
          </Hint>
          <span className="library-browser-meta">
            {t("library.stick.setsCount", { shown: visible.length, total: sets.length })}
          </span>
        </h3>
        <em className="fold-toggle" />
      </summary>
      <div className="explain-body stick-sets-body">
        <div className="library-browser-toolbar">
          <span className="library-search-field">
            <input
              type="search"
              value={query}
              placeholder={t("library.stick.filterPlaceholder")}
              aria-label={t("library.stick.filterAria")}
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
          {bothKinds ? (
            <label className="library-playlist-pick">
              <span className="sr-only">{t("library.stick.filterAria")}</span>
              <select
                value={kind}
                aria-label={t("library.stick.filterAria")}
                onChange={(event) => setKind(event.target.value as "all" | "playlist" | "history")}
              >
                {kinds.map(([id, key]) => (
                  <option key={id} value={id}>
                    {t(key)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        {visible.length ? (
          <ul className="library-list">
            {visible.map((set) => {
              const ms = set.tracks.reduce((sum, track) => sum + track.durationMs, 0);
              const recent = latestHistoryTrack(set);
              const withPath = set.tracks.filter((track) => track.filePath.trim());
              const coverage = stickEnergyCoverage(withPath);
              const scan =
                energyScan && energyScan.setId === set.id ? energyScan : null;
              const energyJob = energyJobForPlaylist(energyJobs, set.id);
              const magicJob = magicJobForPlaylist(magicJobs, set.id);
              const fileCount = withPath.length;
              const knownCount = withPath.filter(hasKnownEnergy).length;
              const showEnergy = fileCount > 0;
              const tagsPending = showEnergy && !energyTagsReady;
              const energyScanning = Boolean(scan) || energyJob?.status === "running";
              const energyPartial =
                showEnergy &&
                energyTagsReady &&
                coverage.known > 0 &&
                coverage.known < coverage.total;
              const energyMissing =
                showEnergy && energyTagsReady && coverage.known === 0 && coverage.total > 0;
              const energyComplete =
                showEnergy && energyTagsReady && coverage.total > 0 && coverage.known >= coverage.total;
              const showFraction = showEnergy && !energyComplete;
              const fractionKnown = scan ? scan.done : coverage.known;
              const fractionTotal = scan ? scan.total : coverage.total;
              const cueCoverage = stickCueCoverage(withPath);
              const cueScanForSet = cueScan && cueScan.setId === set.id ? cueScan : null;
              const cuesPending = showEnergy && !cuesReady;
              const magicBusy = Boolean(cueScanForSet) || magicJob?.status === "running";
              const cuesPartial =
                showEnergy &&
                cuesReady &&
                cueCoverage.known > 0 &&
                cueCoverage.known < cueCoverage.total;
              const cuesMissing =
                showEnergy && cuesReady && cueCoverage.known === 0 && cueCoverage.total > 0;
              const cuesComplete =
                showEnergy && cuesReady && cueCoverage.total > 0 && cueCoverage.known >= cueCoverage.total;
              const showCueFraction = showEnergy && !cuesComplete;
              const cueFractionKnown = cueScanForSet ? cueScanForSet.done : cueCoverage.known;
              const cueFractionTotal = cueScanForSet ? cueScanForSet.total : cueCoverage.total;
              const cueMissingCount = withPath.filter((track) => !hasKnownCues(track)).length;
              return (
                <li key={set.id}>
                  <div className="stick-set-copy">
                    <strong>{set.name}</strong>
                    <div className="stick-set-meta">
                      <span className="stick-set-kind">{kindLabel(set)}</span>
                      <em>
                        {" · "}
                        {trackCount(set.tracks.length, t)}
                        {ms ? ` · ${formatDuration(ms)}` : ""}
                      </em>
                      {recent ? (
                        <span className="stick-set-history-track">{` · ${recent}`}</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="stick-set-actions">
                    {showEnergy ? (
                    <div
                      className={[
                        "stick-set-energy",
                        energyComplete ? "is-complete" : "",
                        energyPartial ? "is-incomplete" : "",
                        energyMissing && !energyScanning ? "is-missing" : "",
                        tagsPending ? "is-pending" : "",
                        energyScanning ? "is-busy" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <SetEnergyMenu
                        className="stick-set-energy-menu"
                        ariaLabel={`${t("builder.energy.playlistAria", { name: set.name })}. ${t("builder.energy.coverageAria", { known: coverage.known, total: coverage.total })}`}
                        busy={Boolean(energyJob) || (energyBusy && energyJobs.length === 0)}
                        busyHint={
                          energyJob
                            ? energyJob.status === "running"
                              ? t("builder.work.energyBusyNamed", { name: set.name })
                              : t("builder.work.energyQueueWaiting", {
                                  position: energyJob.position,
                                })
                            : undefined
                        }
                        stickReady={stickReady}
                        tagsReady={energyTagsReady}
                        tagsProgress={tagsProgress}
                        onChooseStick={onChooseStick}
                        fileCount={fileCount}
                        missingCount={withPath.filter((track) => !hasKnownEnergy(track)).length}
                        knownCount={knownCount}
                        onReadTags={() => onReadEnergy?.(set)}
                        onMeasureMissing={() => onMeasureMissing?.(set)}
                        onMeasureAll={() => onMeasureAll?.(set)}
                        onWrite={() => onWriteEnergy?.(set)}
                      />
                      <span
                        className="stick-set-energy-label"
                        title={t("builder.energy.coverageAria", {
                          known: fractionKnown,
                          total: fractionTotal,
                        })}
                      >
                        {showFraction ? `${fractionKnown}/${fractionTotal}` : ""}
                      </span>
                    </div>
                    ) : null}
                    {showEnergy ? (
                    <div
                      className={[
                        "stick-set-magic",
                        cuesComplete ? "is-complete" : "",
                        cuesPartial ? "is-incomplete" : "",
                        cuesMissing && !magicBusy ? "is-missing" : "",
                        cuesPending ? "is-pending" : "",
                        magicBusy ? "is-busy" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <SetMagicCueMenu
                        className="stick-set-magic-menu"
                        ariaLabel={`${t("library.stick.magicAria", { name: set.name })}. ${t("library.stick.magicCoverageAria", { known: cueCoverage.known, total: cueCoverage.total })}`}
                        busy={Boolean(magicJob)}
                        busyHint={
                          magicJob
                            ? magicJob.status === "running"
                              ? t("library.stick.magicBusyNamed", { name: set.name })
                              : t("library.stick.magicQueueWaiting", {
                                  position: magicJob.position,
                                })
                            : undefined
                        }
                        stickReady={stickReady}
                        cuesReady={cuesReady}
                        cuesProgress={cuesProgress}
                        onChooseStick={onChooseStick}
                        fileCount={fileCount}
                        missingCount={cueMissingCount}
                        onRead={() => onReadCues?.(set)}
                        onMissingMix={() => onMissingMix?.(set)}
                        onMissingOut={() => onMissingOut?.(set)}
                        onAllMix={() => onAllMix?.(set)}
                        onAllOut={() => onAllOut?.(set)}
                      />
                      <span
                        className="stick-set-magic-label"
                        title={t("library.stick.magicCoverageAria", {
                          known: cueFractionKnown,
                          total: cueFractionTotal,
                        })}
                      >
                        {showCueFraction ? `${cueFractionKnown}/${cueFractionTotal}` : ""}
                      </span>
                    </div>
                    ) : null}
                    <button
                      type="button"
                      className="btn ghost stick-set-load"
                      disabled={pending || set.tracks.length === 0}
                      onClick={() => onTake(set)}
                    >
                      {t("library.stick.loadSet")}
                    </button>
                    {onDelete && /^(playlist|history):\d+$/.test(set.id) ? (
                      <button
                        type="button"
                        className="icon-action danger stick-set-delete"
                        disabled={pending}
                        aria-label={t("library.stick.deleteAria", { name: set.name })}
                        title={t("library.stick.deleteAria", { name: set.name })}
                        onClick={() => onDelete(set)}
                      >
                        <ActionIcon name="remove" />
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="builder-note">
            {needle
              ? t("library.stick.filterEmpty", { query: query.trim() })
              : t("library.stick.filterNone")}
          </p>
        )}
      </div>
    </details>
  );
}

export function RekordboxStick({
  busy,
  onIndexed,
  onStickStatus,
  onSets,
  chooseStick: chooseStickRef,
  reconnectStick: reconnectStickRef,
  collectionSets = null,
  onSyncStick,
  onLoadCollection,
}: Props) {
  const { t, locale } = useI18n();
  const [phase, setPhase] = useState<LoadPhase>("idle");
  const [loadingName, setLoadingName] = useState<string | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [volumes, setVolumes] = useState<PioneerVolumeInfo[] | null>(null);
  const [error, setError] = useState<StickError | null>(null);
  const [health, setHealth] = useState<StickHealth | null>(null);
  const [usbCheck, setUsbCheck] = useState<StickUsbCheck | null>(null);
  const [stickSets, setStickSets] = useState<RekordboxStickSet[]>([]);
  const [snapshots, setSnapshots] = useState<StickSnapshotInfo[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const snapGen = useRef(0);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthRoot, setHealthRoot] = useState<DirLike | null>(null);
  const [healthFiles, setHealthFiles] = useState<File[] | null>(null);
  /** Remembered IDB handle exists — used after mid-session eject / remount. */
  const [rememberedStick, setRememberedStick] = useState(false);
  /** True once this session actually held a stick — cold start must not say “Reconnect”. */
  const [hadStickThisSession, setHadStickThisSession] = useState(false);
  const dirInput = useRef<HTMLInputElement>(null);
  const volumeListRef = useRef<HTMLUListElement>(null);
  const ejectedName = useRef<string | null>(null);
  const autoTried = useRef<string | null>(null);
  const labelRef = useRef(label);
  const healthRef = useRef(health);
  const healthRootRef = useRef(healthRoot);
  const volumesRef = useRef(volumes);
  const phaseRef = useRef(phase);
  const loadVolumeRef = useRef<(name: string) => Promise<void>>(async () => {});
  const releaseUnmountedRef = useRef<() => void>(() => {});
  const chooseImpl = useRef<() => void>(() => {});
  const softReconnectImpl = useRef<() => Promise<boolean>>(async () => false);
  const onSetsRef = useRef(onSets);
  const onIndexedRef = useRef(onIndexed);
  const collectionSetsRef = useRef(collectionSets);
  const stickSetsRef = useRef(stickSets);
  const stickLibraryPathsRef = useRef<string[]>([]);
  const healthFilesRef = useRef(healthFiles);
  useEffect(() => {
    onSetsRef.current = onSets;
    onIndexedRef.current = onIndexed;
    collectionSetsRef.current = collectionSets;
    stickSetsRef.current = stickSets;
    healthFilesRef.current = healthFiles;
  });

  function publishSets(next: RekordboxStickSet[]) {
    setStickSets(next);
    onSetsRef.current?.(next);
  }

  async function runUsbCheck(
    sets: RekordboxStickSet[],
    source: { handle?: DirLike | null; files?: File[] | null },
  ): Promise<StickUsbCheck> {
    const playlists = playlistsFromStickSets(sets);
    const paths = [
      ...new Set(playlists.flatMap((item) => item.tracks.map((track) => track.filePath).filter(Boolean))),
    ];
    const probe = source.files?.length
      ? await inspectStickUsbFiles(source.files)
      : source.handle
        ? await inspectStickUsb(source.handle, paths)
        : null;
    return checkStickPlaylists({
      stickPlaylists: playlists,
      present: probe?.present ?? (() => "missing"),
      analysis: probe?.analysis,
      contentsFiles: probe?.contentsFiles,
      libraryPaths: stickLibraryPathsRef.current,
      filesystem: probe?.filesystem,
      libraryPlaylists: collectionSetsRef.current?.length
        ? playlistsFromStickSets(collectionSetsRef.current)
        : undefined,
    });
  }

  async function finishHealth(
    next: StickHealth,
    sets: RekordboxStickSet[],
    source: { handle?: DirLike | null; files?: File[] | null },
    token?: number,
    snap?: number,
  ) {
    const check = await runUsbCheck(sets, source);
    if (token !== undefined && !stillCurrent(token)) return;
    if (snap !== undefined && snap !== snapGen.current) return;
    setUsbCheck(check);
    setHealth(applyUsbCheck(next, check));
  }

  function beginHealthCheck() {
    snapGen.current += 1;
    setHealth(null);
    setUsbCheck(null);
    setCheckingHealth(true);
  }

  function applyUsbCheck(next: StickHealth, check: StickUsbCheck): StickHealth {
    const blocking = usbAudioGapCount(check) || (check.filesystem === "other" ? 1 : 0);
    return { ...next, audioMissing: usbCheckBlocksReady(check) ? blocking : 0 };
  }
  const loadGen = useRef(0);
  /** True only after the user picks a folder or files. A remembered handle is not a pick. */
  const [folderPicked, setFolderPicked] = useState(false);

  function refreshRememberedFlag() {
    void loadPersistedStickHandle()
      .then((handle) => setRememberedStick(Boolean(handle)))
      .catch(() => setRememberedStick(false));
  }

  /** Drop the green ready strip. The last volume name stays saved so a remount can load again. */
  function releaseUnmountedStick() {
    beginLoad();
    snapGen.current += 1;
    autoTried.current = null;
    setHealth(null);
    setUsbCheck(null);
    setHealthRoot(null);
    setHealthFiles(null);
    setLabel(null);
    setSnapshots([]);
    publishSets([]);
    onIndexedRef.current?.([]);
    setError({ kind: "gone" });
    setHadStickThisSession(true);
    setRememberedStick(true);
    setCheckingHealth(false);
    setPhase("idle");
    setLoadingName(null);
    setSnapshotsLoading(false);
  }

  function pullSnapshots(handle: DirLike, gen: number, playerReady: boolean) {
    setSnapshotsLoading(true);
    void listStickSnapshots(handle)
      .then((list) => {
        if (gen !== snapGen.current) return;
        setSnapshots(list);
        setSnapshotsLoading(false);
      })
      .catch(() => {
        if (gen !== snapGen.current) return;
        setSnapshots([]);
        setSnapshotsLoading(false);
      });
    void syncStickSnapshots(handle, playerReady)
      .then((list) => {
        if (gen === snapGen.current) setSnapshots(list);
      })
      .catch(() => undefined);
  }

  async function refreshHealth(source: { handle?: DirLike | null; files?: File[] | null } = {}) {
    const handle = source.handle !== undefined ? source.handle : healthRoot;
    const files = source.files !== undefined ? source.files : healthFiles;
    const gen = ++snapGen.current;
    setCheckingHealth(true);
    try {
      if (handle) {
        const volume = desktopVolumeName(handle);
        if (volume) {
          let list = volumesRef.current;
          try {
            const response = await fetch("/api/desktop/volumes");
            if (response.ok) {
              const body = (await response.json()) as { volumes?: PioneerVolumeInfo[] };
              list = Array.isArray(body.volumes) ? body.volumes : [];
              volumesRef.current = list;
              setVolumes(list);
            }
          } catch {
            /* keep the last list */
          }
          if (gen !== snapGen.current) return;
          if (desktopVolumeUnmounted(volume, list)) {
            releaseUnmountedStick();
            return;
          }
        }
        const next = await inspectStick(handle);
        if (gen !== snapGen.current) return;
        if (next.pioneer === "none" && !next.pdb.present) {
          const alive = await probeStickAlive();
          if (gen !== snapGen.current) return;
          if (alive !== "alive") {
            releaseUnmountedStick();
            return;
          }
        }
        await finishHealth(next, stickSetsRef.current, { handle }, undefined, gen);
        if (gen !== snapGen.current) return;
        pullSnapshots(handle, gen, next.verdict === "ready");
        return;
      }
      setSnapshots([]);
      if (files?.length) {
        const next = await inspectStickFiles(files);
        if (gen !== snapGen.current) return;
        await finishHealth(next, stickSetsRef.current, { files }, undefined, gen);
        return;
      }
      setHealth(null);
      setUsbCheck(null);
    } catch (error) {
      if (gen !== snapGen.current) return;
      if (isStickReadBusy(error)) {
        setError({ kind: "read", error });
        return;
      }
      setError({ kind: "health", error });
    } finally {
      if (gen === snapGen.current) setCheckingHealth(false);
    }
  }

  async function applyHandle(handle: DirLike) {
    // Read inside the queue (deduped). Apply UI after await so every caller
    // — mount restore, soft reconnect, remount — hydrates its own state.
    // (Updates inside the worker only ran for the first enqueuer's closure.)
    const token = loadGen.current;
    beginHealthCheck();
    const read = await enqueueWork(() => readStickFromHandle(handle), {
      operation: "stick-read",
      key: handle.name || "persisted-stick",
      label: t("builder.work.stickReconnect"),
      target: handle.name,
    });
    if (token !== loadGen.current) return;
    const volume = desktopVolumeName(handle) ?? (isSafeVolumeName(handle.name ?? "") ? handle.name.trim() : "");
    if (volume) saveVolumeName(volume);
    setHealthRoot(handle);
    setHadStickThisSession(true);
    setHealthFiles(null);
    setRememberedStick(true);
    setLabel(read.label);
    publishSets(read.sets);
    stickLibraryPathsRef.current = read.library.map((track) => track.filePath).filter(Boolean);
    onIndexedRef.current?.(stickLibraryRows(read.library, read.sets));
    if (!read.sets.length && read.library.length) setError({ kind: "noSets" });
    else setError(null);
    // Health is extra USB stats (backup folder, player library). The catalog
    // is already usable — do not keep Reading on this pass.
    const snap = snapGen.current;
    pullSnapshots(handle, snap, false);
    void inspectStick(handle, pdbSummaryOf(read.library.length, read.sets)).then(
      async (next) => {
        if (token !== loadGen.current) return;
        await finishHealth(next, read.sets, { handle }, token, snap);
        if (token === loadGen.current) setCheckingHealth(false);
        if (next.verdict === "ready") {
          void syncStickSnapshots(handle, true)
            .then((list) => {
              if (snap === snapGen.current) setSnapshots(list);
            })
            .catch(() => undefined);
        }
      },
      (error: unknown) => {
        if (token === loadGen.current && !isStickReadBusy(error)) {
          setHealth(null);
          setUsbCheck(null);
        }
        if (token === loadGen.current) setCheckingHealth(false);
      },
    );
  }

  useEffect(() => {
    void (async () => {
      const saved = readSavedVolumeName();
      if (saved) {
        try {
          // Same DirLike the player caches on — WeakMap index must be shared.
          const handle = savedVolumeHandle() ?? localStickVolume(saved);
          try {
            await rememberStickHandle(handle);
          } catch {
            /* IndexedDB cannot clone this handle; the session copy is enough */
          }
          await applyHandle(handle);
          return;
        } catch {
          clearSavedVolumeName();
        }
      }
      const handle = await loadPersistedStickHandle();
      setRememberedStick(Boolean(handle));
      // Mount restore: no permission prompt (needs a gesture). Soft reconnect
      // later re-requests with prompt=true after eject / remount.
      if (!handle || !(await stickPermission(handle, "read", false))) return;
      try {
        await applyHandle(handle);
      } catch (caught) {
        // Do not paint READY from a health-only inspect — that makes the stick
        // look connected while playlists stay empty until Choose.
        setRememberedStick(true);
        setCheckingHealth(false);
        setError(isPickerBlocked(caught) ? { kind: "blocked" } : { kind: "read", error: caught });
      }
    })();
    // Once: remembered stick, no prompt. A second mounted stick must not take over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    labelRef.current = label;
    healthRef.current = health;
    healthRootRef.current = healthRoot;
    volumesRef.current = volumes;
    phaseRef.current = phase;
  });

  useEffect(() => {
    const current = healthRef.current;
    if (!current) return;
    const handle = healthRootRef.current;
    const files = healthFilesRef.current;
    if (!handle && !files?.length) return;
    const token = loadGen.current;
    const snap = snapGen.current;
    void finishHealth(current, stickSetsRef.current, { handle, files }, token, snap);
    // Recheck when collection XML arrives. Stick load already runs the check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionSets]);

  useEffect(() => {
    let stop = false;
    function considerAuto(list: PioneerVolumeInfo[]) {
      if (ejectedName.current && !list.some((volume) => volume.name === ejectedName.current)) {
        ejectedName.current = null;
        autoTried.current = null;
      }
      const saved = readSavedVolumeName();
      if (saved && !list.some((volume) => volume.name === saved)) {
        autoTried.current = null;
      }
      if (phaseRef.current !== "idle") return;
      const next = desktopStickToOpen({
        volumes: list,
        saved,
        ejected: ejectedName.current,
        loaded: Boolean(labelRef.current && healthRef.current),
      });
      if (!next) return;
      if (next !== saved && autoTried.current === next) return;
      autoTried.current = next;
      void loadVolumeRef.current(next);
    }
    async function poll() {
      if (isStickEjecting()) return;
      try {
        const response = await fetch("/api/desktop/volumes");
        if (stop) return;
        if (response.status === 403) {
          setVolumes(null);
          return;
        }
        if (!response.ok) return;
        const body = (await response.json()) as { volumes?: PioneerVolumeInfo[] };
        if (stop) return;
        const list = Array.isArray(body.volumes) ? body.volumes : [];
        setVolumes(list);
        volumesRef.current = list;
        const loaded = healthRootRef.current;
        const volume = loaded ? desktopVolumeName(loaded) : null;
        if ((healthRef.current || labelRef.current) && loaded) {
          if (volume && desktopVolumeUnmounted(volume, list)) {
            releaseUnmountedRef.current();
            return;
          }
          if (!volume) {
            const alive = await probeStickAlive();
            if (stop) return;
            if (alive === "gone") {
              releaseUnmountedRef.current();
              return;
            }
          }
        }
        considerAuto(list);
      } catch {
        /* keep the last list; the folder picker stays the fallback */
      }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), 12_000);
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  function beginLoad(): number {
    loadGen.current += 1;
    return loadGen.current;
  }

  function stillCurrent(token: number) {
    return token === loadGen.current;
  }

  function failLoad(caught: unknown) {
    if (stickKeepOnLoadFail(Boolean(healthRef.current), Boolean(labelRef.current))) return;
    publishSets([]);
    setLabel(null);
    setHealth(null);
    setUsbCheck(null);
    setHealthRoot(null);
    setCheckingHealth(false);
    setError(isPickerBlocked(caught) ? { kind: "blocked" } : { kind: "read", error: caught });
  }

  function cancelLoad() {
    beginLoad();
    setCheckingHealth(false);
    setLoadingName(null);
    setPhase("idle");
  }

  /**
   * Re-grant FS Access on the remembered handle and rehydrate the pane.
   * Does not clear or rewrite IndexedDB — eject only drops live UI state.
   */
  async function trySoftReconnect(): Promise<boolean> {
    const handle = await loadPersistedStickHandle().catch(() => null);
    if (!handle) {
      setRememberedStick(false);
      return false;
    }
    setRememberedStick(true);
    if (!(await stickPermission(handle, "read", true))) return false;
    const token = beginLoad();
    setLoadingName(handle.name || null);
    setPhase("reading");
    setError(null);
    try {
      await applyHandle(handle);
      return stillCurrent(token);
    } catch (caught) {
      if (!stillCurrent(token)) return false;
      failLoad(caught);
      return false;
    } finally {
      if (stillCurrent(token)) {
        setLoadingName(null);
        setPhase("idle");
      }
    }
  }

  async function load(list: FileList | null) {
    const files = list ? Array.from(list) : [];
    if (files.length) setFolderPicked(true);
    if (!files.length) {
      if (!stickKeepOnLoadFail(Boolean(healthRef.current), Boolean(labelRef.current))) {
        setError({ kind: "empty" });
      }
      setPhase("idle");
      return;
    }
    const token = beginLoad();
    const previousRoot = healthRoot;
    beginHealthCheck();
    setPhase("listing");
    setError(null);
    setHealthRoot(null);
    setHealthFiles(files);
    try {
      setPhase("reading");
      await enqueueWork(async () => {
        const read = await readRekordboxStick(files);
        if (!stillCurrent(token)) return;
        rememberStickFiles(files);
        setLabel(read.label);
        setHadStickThisSession(true);
        publishSets(read.sets);
        stickLibraryPathsRef.current = read.library.map((track) => track.filePath).filter(Boolean);
        onIndexed(stickLibraryRows(read.library, read.sets));
        if (!read.sets.length && read.library.length) setError({ kind: "noSets" });
        else setError(null);
        try {
          const next = await inspectStickFiles(
            files,
            pdbSummaryOf(read.library.length, read.sets),
          );
          if (stillCurrent(token)) await finishHealth(next, read.sets, { files }, token, snapGen.current);
        } catch (error) {
          if (stillCurrent(token) && !isStickReadBusy(error)) {
            setHealth(null);
            setUsbCheck(null);
          }
        }
      }, {
        operation: "stick-read",
        key: files.map((file) => file.webkitRelativePath || file.name).join("|"),
        label: t("builder.work.stickReconnect"),
        target: files[0]?.webkitRelativePath.split("/")[0],
      });
    } catch (caught) {
      if (!stillCurrent(token)) return;
      if (stickKeepOnLoadFail(Boolean(healthRef.current), Boolean(labelRef.current))) {
        setHealthRoot(previousRoot);
        setHealthFiles(null);
        return;
      }
      failLoad(caught);
    } finally {
      if (stillCurrent(token)) {
        setPhase("idle");
        setCheckingHealth(false);
      }
    }
  }

  async function loadVolume(name: string) {
    if (stickVolumeName(healthRoot?.name, label) === name && label && health) return;
    const token = beginLoad();
    beginHealthCheck();
    setLoadingName(name);
    setPhase("reading");
    setError(null);
    try {
      saveVolumeName(name);
      // Prefer the cached volume DirLike so preload + player share the analysis index.
      const handle = savedVolumeHandle() ?? localStickVolume(name);
      await applyHandle(handle);
      if (!stillCurrent(token)) return;
      try {
        await rememberStickHandle(handle);
      } catch {
        /* session handle is enough; IndexedDB cannot store this proxy */
      }
    } catch (caught) {
      if (!stillCurrent(token)) return;
      failLoad(caught);
    } finally {
      if (stillCurrent(token)) {
        setLoadingName(null);
        setPhase("idle");
      }
    }
  }

  useEffect(() => {
    loadVolumeRef.current = loadVolume;
    releaseUnmountedRef.current = releaseUnmountedStick;
  });

  async function chooseFolder() {
    setError(null);
    if ((volumes?.length ?? 0) > 1) {
      volumeListRef.current?.querySelector("button")?.focus();
      return;
    }
    // Soft path first: remembered handle + permission prompt, no OS picker.
    if (await trySoftReconnect()) return;
    // One mounted Pioneer volume: use the desktop API — no OS folder picker.
    if (volumes?.length === 1) {
      await loadVolume(volumes[0]!.name);
      return;
    }
    if (!stickPicker()) {
      dirInput.current?.click();
      return;
    }
    const token = beginLoad();
    setPhase("picking");
    try {
      const handle = await pickAndRememberStick("read");
      if (!stillCurrent(token)) return;
      if (!handle) {
        setPhase("idle");
        return;
      }
      setFolderPicked(true);
      setLoadingName(handle.name || null);
      setPhase("reading");
      await applyHandle(handle);
    } catch (caught) {
      if (!stillCurrent(token)) return;
      failLoad(caught);
    } finally {
      if (stillCurrent(token)) {
        setLoadingName(null);
        setPhase("idle");
      }
    }
  }

  useEffect(() => {
    chooseImpl.current = () => {
      void chooseFolder();
    };
    softReconnectImpl.current = () => trySoftReconnect();
  });

  useEffect(() => {
    if (!chooseStickRef) return;
    chooseStickRef.current = () => chooseImpl.current();
    return () => {
      chooseStickRef.current = null;
    };
  }, [chooseStickRef]);

  useEffect(() => {
    if (!reconnectStickRef) return;
    reconnectStickRef.current = () => softReconnectImpl.current();
    return () => {
      reconnectStickRef.current = null;
    };
  }, [reconnectStickRef]);

  const locking = busy || phase === "listing" || phase === "reading";
  const pending = locking || phase === "picking";

  const notice: FieldNotice | null = !error
    ? null
    : error.kind === "noSets"
      ? { text: t("library.stick.noSets.text"), hint: t("library.stick.noSets.hint") }
      : error.kind === "empty"
        ? { text: t("library.stick.emptyPick.text"), hint: t("library.stick.emptyPick.hint") }
      : error.kind === "blocked"
        ? { text: t("library.stick.blocked.text"), hint: t("library.stick.blocked.hint") }
        : error.kind === "gone"
          ? { text: t("library.stick.notMounted.text"), hint: t("library.stick.notMounted.hint") }
          : error.kind === "health"
            ? {
                text: t("library.stick.healthFailed.text"),
                hint: health
                  ? t("library.stick.healthFailed.hint")
                  : t("library.stick.healthFailed.hintChoose"),
              }
          : isStickReadBusy(error.error)
            ? {
                text: t("exports.stick.readBusy"),
                hint: t("library.stickHealth.recheckTip"),
              }
            : error.error instanceof LocalizedError &&
                error.error.key === "library.stick.pdbTooLarge.read"
              ? {
                  text: t("library.stick.pdbTooLarge.read"),
                  hint: t("library.stick.pdbTooLarge.hint"),
                }
              : {
                  text: errorText(error.error, t, "library.stick.readFailed.text"),
                  hint: t("library.stick.readFailed.hint"),
                };

  const live: FieldNotice | null =
    phase === "picking"
      ? { text: t("library.stick.picking"), hint: t("library.stick.pickingHint") }
      : phase === "listing"
        ? { text: t("library.stick.listing"), hint: t("library.stick.listingHint") }
        : phase === "reading"
          ? { text: t("library.stick.reading"), hint: t("library.stick.readingHint") }
          : null;

  useEffect(() => {
    if (!onStickStatus) return;
    if (!health) {
      onStickStatus(null);
      return;
    }
    onStickStatus({
      health,
      usbCheck,
      checkingHealth,
      healthRoot,
      refreshHealth: () => refreshHealth(),
      onPrepare: healthRoot
        ? async (report?: StickPrepareReporter) => {
            if (!(await stickPermission(healthRoot, "readwrite", true))) throw new Error("perm");
            await prepareStickForPlayers(healthRoot, new Date(), report);
            report?.({ stage: "done" });
            await refreshHealth({ handle: healthRoot });
          }
        : undefined,
      onRestoreLibrary: healthRoot
        ? async (report?: StickPrepareReporter) => {
            if (!(await stickPermission(healthRoot, "readwrite", true))) throw new Error("perm");
            await restorePlayerLibrary(healthRoot, report);
            report?.({ stage: "done" });
            await refreshHealth({ handle: healthRoot });
          }
        : undefined,
      onRepair: healthRoot
        ? async () => {
            await requestStickRepair(healthRoot.name);
            await refreshHealth({ handle: healthRoot });
          }
        : undefined,
      onEject: healthRoot
        ? async () => {
            const name = healthRoot.name;
            ejectedName.current = name;
            autoTried.current = name;
            // Full release before diskutil — keeps macOS from “Disk Not Ejected Properly”.
            requestPreviewPause();
            clearSavedVolumeName();
            setHealthRoot(null);
            setHealth(null);
            setUsbCheck(null);
            setError(null);
            refreshRememberedFlag();
            await prepareStickEject();
            await requestStickEject(name);
          }
        : undefined,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers recreated; slice is for display only
  }, [health, usbCheck, checkingHealth, healthRoot, onStickStatus]);

  const showBody = !health;
  const offerReconnect = rememberedStick && !healthRoot && hadStickThisSession;
  const stickName = stickVolumeName(healthRoot?.name, label);
  // When health already sits in the header, keep pick/fold quiet (ghost) so
  // Prepare / Eject stays the only solid CTA.
  const choosePrimary = !health;
  const chooseActions = (
    <>
      <button
        type="button"
        className={(choosePrimary ? "btn" : "btn ghost") + (pending ? " is-busy" : "")}
        disabled={pending}
        onClick={() => void chooseFolder()}
      >
        {locking
          ? t("library.stick.reading")
          : offerReconnect
            ? t("library.stick.reconnect")
            : health
              ? t("library.stick.change")
              : t("library.stick.choose")}
      </button>
      <input
        ref={dirInput}
        type="file"
        hidden
        multiple
        disabled={locking}
        // Nonstandard directory picker. Always available if showDirectoryPicker fails.
        {...{ webkitdirectory: "", directory: "" }}
        onChange={(event) => {
          void load(event.target.files);
          event.currentTarget.value = "";
        }}
      />
      {/* During picking: Cancel only — Folder/export.pdb crush the title into "Rekordbo…". */}
      {phase === "picking" ? (
        <button type="button" className="btn ghost" onClick={cancelLoad}>
          {t("library.stick.cancel")}
        </button>
      ) : (
        <>
          {error?.kind === "blocked" ? (
            <button
              type="button"
              className={"btn ghost library-file" + (locking ? " is-busy" : "")}
              disabled={locking}
              onClick={() => dirInput.current?.click()}
            >
              {t("library.stick.chooseFolder")}
            </button>
          ) : null}
          <label className={"btn ghost library-file" + (locking ? " is-busy" : "")}>
            {t("library.stick.choosePdb")}
            <input
              type="file"
              hidden
              accept=".pdb,.xml,application/xml"
              disabled={locking}
              onChange={(event) => {
                void load(event.target.files);
                event.currentTarget.value = "";
              }}
            />
          </label>
          {phase !== "idle" ? (
            <button type="button" className="btn ghost" onClick={cancelLoad}>
              {t("library.stick.cancel")}
            </button>
          ) : null}
        </>
      )}
    </>
  );

  const foundPath = (
    <>
      <p className="library-path stick-import-lede">{t("library.stick.intro")}</p>
      <p className="library-path">
        {label
          ? rich(t("library.stick.found"), { label: <strong>{label}</strong> })
          : rich(t("library.stick.path"), {
              pioneer: <code>PIONEER</code>,
              dotPioneer: <code>.PIONEER</code>,
            })}
      </p>
    </>
  );
  // Also show a single detected volume — hiding it made a mounted stick look
  // disconnected (only Choose stick / export.pdb), so beatgrids never loaded.
  const volumeChooser =
    volumes && volumes.length >= 1 ? (
      <section className="stick-volume-block" aria-label={t("library.stick.volumesAria")}>
      {volumes.length > 1 && !health && !label ? (
        <p className="stick-volume-hint">{t("library.stick.volumeConnectHint")}</p>
      ) : volumes.length > 1 ? (
        <p className="stick-volume-block-label">{t("library.stick.volumesAria")}</p>
      ) : null}
      <ul
        className="stick-volume-list"
        ref={volumeListRef}
      >
        {volumes.map((volume) => {
          const current = stickName === volume.name && Boolean(label);
          const flag = stickVolumeFlag({
            current,
            reading: !current && pending && (loadingName === volume.name || volumes.length === 1),
          });
          const stats = [
            volume.freeBytes != null
              ? t("library.stick.volumeFree", { free: formatMacBytes(volume.freeBytes, locale) })
              : null,
            t("library.stick.volumePdb", { size: formatMacBytes(volume.pdbBytes, locale) }),
            volume.playlists != null
              ? t("library.stick.volumePlaylists", { playlists: volume.playlists })
              : null,
            volume.tracks != null
              ? t("library.stick.volumeTracks", { tracks: volume.tracks })
              : null,
            volume.tooLarge || pdbTooLargeToParse(volume.pdbBytes)
              ? t("library.stick.volumeTooLarge")
              : null,
          ].filter((stat): stat is string => Boolean(stat));
          return (
            <li key={volume.name}>
              <button
                type="button"
                className={"stick-volume-choice" + (current ? " is-current" : "")}
                aria-current={current ? "true" : undefined}
                aria-label={t("library.stick.volumeLoad", { name: volume.name })}
                disabled={pending}
                onClick={() => void loadVolume(volume.name)}
              >
                <span className="stick-volume-choice-name">{volume.name}</span>
                {flag === "current" ? (
                  <span className="stick-volume-choice-flag">{t("library.stick.volumeCurrent")}</span>
                ) : flag === "reading" ? (
                  <span className="stick-volume-choice-flag is-reading">{t("library.stick.volumeReading")}</span>
                ) : (
                  <span className="stick-volume-choice-flag is-connect">{t("library.stick.volumeConnect")}</span>
                )}
                <span className="stick-volume-choice-stats">
                  {stats.map((stat) => (
                    <span key={stat} className="stick-volume-stat">
                      {stat}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      </section>
    ) : null;

  return (
    <div className="rekordbox-stick-nested builder-stack">
      <div
        className="library-source-pane stick-import-pane builder-card"
        role="tabpanel"
      >
        <div className="library-browser-head stick-import-head">
          <h3 className="library-browser-title">
            <span className="library-browser-heading">
              {t("library.stick.title")}
            </span>
          </h3>
          <div className="stick-actions">{chooseActions}</div>
        </div>
        {live ? (
          <p className="stick-head-live" role="status">
            <span className="stick-strip-dot" aria-hidden="true" />
            <span className="stick-head-live-text">
              {live.text}
              <span className="stick-head-live-hint">{live.hint}</span>
            </span>
          </p>
        ) : null}
        {volumeChooser}
        {checkingHealth && !health ? (
          <p className="stick-strip-next is-callout is-warn" role="status">
            {t("library.stickHealth.checking")}
          </p>
        ) : null}
        {health ? (
          <StickHealthCard
              placement="header"
              health={health}
              usbCheck={usbCheck}
              onSyncStick={onSyncStick}
              onLoadCollection={onLoadCollection}
              checking={checkingHealth}
              canFix={Boolean(healthRoot)}
              deprioritizeEject
              onRecheck={() => void refreshHealth()}
              onPrepare={
                healthRoot
                  ? async (report?: StickPrepareReporter) => {
                      if (!(await stickPermission(healthRoot, "readwrite", true))) {
                        throw new Error("perm");
                      }
                      await prepareStickForPlayers(healthRoot, new Date(), report);
                      report?.({ stage: "done" });
                      await refreshHealth({ handle: healthRoot });
                    }
                  : undefined
              }
              onRestoreLibrary={
                healthRoot
                  ? async (report?: StickPrepareReporter) => {
                      if (!(await stickPermission(healthRoot, "readwrite", true))) {
                        throw new Error("perm");
                      }
                      await restorePlayerLibrary(healthRoot, report);
                      report?.({ stage: "done" });
                      await refreshHealth({ handle: healthRoot });
                    }
                  : undefined
              }
              onRepair={
                healthRoot
                  ? async () => {
                      await requestStickRepair(healthRoot.name);
                      await refreshHealth({ handle: healthRoot });
                    }
                  : undefined
              }
              snapshots={snapshots}
              snapshotsLoading={snapshotsLoading}
              onRestoreSnapshot={
                healthRoot
                  ? async (id: string) => {
                      if (!(await stickPermission(healthRoot, "readwrite", true))) {
                        throw new Error("perm");
                      }
                      await restoreStickSnapshot(healthRoot, id);
                      await refreshHealth({ handle: healthRoot });
                    }
                  : undefined
              }
              onEject={
                healthRoot
                  ? async () => {
                      const name = healthRoot.name;
                      ejectedName.current = name;
                      autoTried.current = name;
                      requestPreviewPause();
                      clearSavedVolumeName();
                      setHealthRoot(null);
                      setHealth(null);
                      setUsbCheck(null);
                      setError(null);
                      refreshRememberedFlag();
                      await prepareStickEject();
                      await requestStickEject(name);
                    }
                  : undefined
              }
            />
        ) : null}
        {stickShowErrorNotice({
          live: Boolean(live),
          hasHealth: Boolean(health),
          kind: error?.kind ?? null,
          noVolume: !volumes || volumes.length === 0,
          missedUnmountedStick:
            error?.kind === "read" && isAbsentStickMiss(error.error) && !folderPicked,
        }) ? (
          <div className="library-source-pane-body stick-import-body">
            <FieldNoticeView notice={notice} />
          </div>
        ) : null}
        {showBody ? (
          <div className="library-source-pane-body stick-import-body">{foundPath}</div>
        ) : null}
      </div>
    </div>
  );
}
