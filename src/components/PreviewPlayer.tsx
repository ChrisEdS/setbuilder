"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { trackFilePath } from "@/lib/export-booth";
import { mixJoin } from "@/lib/harmonic";
import { playerEmbed, type PlayableTrack } from "@/lib/player";
import { useI18n } from "@/lib/i18n/react";
import { Tip } from "@/components/Hint";
import { TrackArt } from "@/components/TrackArt";
import { ActionIcon } from "@/components/ActionIcon";
import { playerNeighbors } from "@/lib/player-queue";
import {
  getStickMediaEpoch,
  isPlayableStickAudio,
  lookupStickAudio,
  stickAudioBaseName,
  subscribeStickMedia,
} from "@/lib/stick-audio";
import {
  getPreviewTransportSnapshot,
  reportPreviewPlayback,
  subscribePreviewTransport,
} from "@/lib/preview-transport";
import { resolveTrackAudio } from "@/lib/stick-file";
import { OverlapField } from "@/components/OverlapField";
import { WaveformDeck } from "@/components/WaveformDeck";
import { JoinDeck, type JoinHandle } from "@/components/JoinDeck";
import { pitchPercent, pitchRate, type PitchRange } from "@/lib/pitch";
import { hasKnownEnergy } from "@/lib/energy";
import {
  formatGridReadingNote,
  readBackupBeatGrid,
  readRememberedBeatGrid,
  readRememberedHotCues,
  readRememberedPhrases,
  readStickBeatGridDetail,
  readStickHotCues,
  readStickPhrases,
  rekordboxTrackId,
  saveStickAnalyzedGrid,
  saveStickBeatGrid,
  saveStickHotCues,
  subscribeStickIndexProgress,
  type StickIndexWalk,
} from "@/lib/stick-cues";
import { analyzeSourceGrid } from "@/lib/analyze-grid";
import { barJump, phrasesOnGrid, shiftBeatTimes, type AnlzBeat, type AnlzPhrase } from "@/lib/anlz-cues";
import { magicCues, magicToTrackCues, type MagicPreset } from "@/lib/magic-cue";
import { takeQueuedPreviewSeekMs } from "@/lib/preview-seek";
import { compareBeatGrids } from "@/lib/beatgrid";
import { gridBpm, gridsEqual, reindexPhrases } from "@/lib/beatgrid-edit";
import {
  getStickHandleEpoch,
  loadPersistedStickHandle,
  stickPermission,
  subscribeStickHandle,
} from "@/lib/stick-session";
import { savedVolumeHandle } from "@/lib/stick-volume-client";
import type { DirLike } from "@/lib/rekordbox-stick-write";
import {
  BLEND_MS,
  TRANSITIONS,
  performanceTracks,
  resolvedOverlapMs,
  type SetTrack,
  type TrackCue,
  type TransitionVerb,
} from "@/lib/set";
import { transitionHint, transitionLabel } from "@/lib/i18n/domain";

function useIsClient() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

function useStickMediaEpoch() {
  return useSyncExternalStore(subscribeStickMedia, getStickMediaEpoch, () => 0);
}

function useStickHandleEpoch() {
  return useSyncExternalStore(subscribeStickHandle, getStickHandleEpoch, () => 0);
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

type PlayTrack = PlayableTrack &
  Partial<
    Pick<
      SetTrack,
      | "filePath"
      | "note"
      | "comment"
      | "transition"
      | "uri"
      | "source"
      | "keyCamelot"
      | "bpm"
      | "role"
      | "overlapMs"
      | "durationMs"
      | "energyLevel"
      | "energySource"
      | "cues"
      | "memoryCues"
    >
  >;

type Rehearsal = {
  onTransition: (id: string, value: TransitionVerb) => void;
  onOverlap: (id: string, overlapMs: number) => void;
  onNote: (id: string, value: string) => void;
};

export type PlayerTrackActions = {
  trackIds: readonly string[];
  pinnedIds?: readonly string[];
  keptIds?: readonly string[];
  excludedIds?: readonly string[];
  unsortedIds?: readonly string[];
  openerId?: string | null;
  closerId?: string | null;
  onPin: (id: string) => void;
  onKeep: (id: string) => void;
  onExclude: (id: string) => void;
  onUnsort: (id: string) => void;
  onDelete: (id: string) => void;
  onOpener: (id: string) => void;
  onCloser: (id: string) => void;
  /** Playlist moves. Shown on the join card once the role icons fit. */
  onMove?: (id: string, direction: -1 | 1) => void;
  onExchange?: (id: string) => void;
  onReplace?: (id: string) => void;
  onPlace?: (id: string) => void;
  exchangeReady?: boolean;
  safetyIds?: readonly string[];
};

type Props = {
  tracks: PlayTrack[];
  currentId: string | null;
  onChange: (id: string) => void;
  onClose: () => void;
  blendMs?: number;
  rehearsal?: Rehearsal | null;
  actions?: PlayerTrackActions | null;
  /** Fired when stick-backed preview audio fails after it had a playable source. */
  onStickMediaLost?: () => void;
  onCues?: (id: string, cues: TrackCue[]) => void;
  /**
   * Increments when the setlist starts the player. Each bump opens Light.
   * Next and previous keep whatever Light state the listener left.
   */
  lightEpoch?: number;
};

function listed(ids: readonly string[] | undefined, id: string): boolean {
  return Boolean(ids?.includes(id));
}

function TrackMarks({
  id,
  actions,
}: {
  id: string;
  actions: PlayerTrackActions;
}) {
  const { t } = useI18n();
  const marks: { key: string; text: string; className: string }[] = [];
  if (actions.openerId === id) marks.push({ key: "opener", text: t("crates.player.markOpener"), className: "is-opener" });
  if (actions.closerId === id) marks.push({ key: "closer", text: t("crates.player.markCloser"), className: "is-closer" });
  if (listed(actions.keptIds, id)) marks.push({ key: "keep", text: t("crates.player.markKeep"), className: "is-keep" });
  if (listed(actions.pinnedIds, id)) marks.push({ key: "pin", text: t("crates.player.markPin"), className: "is-pin" });
  if (listed(actions.unsortedIds, id)) {
    marks.push({ key: "unsort", text: t("crates.player.markUnsorted"), className: "is-unsort" });
  }
  if (listed(actions.excludedIds, id)) {
    marks.push({ key: "out", text: t("crates.player.markExcluded"), className: "is-out" });
  }
  if (!marks.length) return null;
  return (
    <span className="preview-marks">
      {marks.map((mark) => (
        <span key={mark.key} className={mark.className}>
          {mark.text}
        </span>
      ))}
    </span>
  );
}

const JOIN_CORE_COUNT = 6;

function joinActionCount(actions: PlayerTrackActions, id: string): number {
  if (!actions.onMove) return JOIN_CORE_COUNT + 1;
  return JOIN_CORE_COUNT + 1 + (actions.safetyIds?.includes(id) ? 3 : 4);
}

function visibleJoin<T extends { key: string }>(buttons: T[], show: number) {
  const del = buttons.find((button) => button.key === "delete");
  const head = buttons.filter((button) => button.key !== "delete");
  if (!del || show >= buttons.length) {
    const inline = buttons.slice(0, Math.max(0, show));
    const keys = new Set(inline.map((button) => button.key));
    return { inline, overflow: buttons.filter((button) => !keys.has(button.key)) };
  }
  const inline =
    show <= JOIN_CORE_COUNT
      ? head.slice(0, show)
      : [...head.slice(0, JOIN_CORE_COUNT), ...head.slice(JOIN_CORE_COUNT, show - 1), del];
  const keys = new Set(inline.map((button) => button.key));
  return { inline, overflow: buttons.filter((button) => !keys.has(button.key)) };
}

function TrackActions({
  id,
  name,
  actions,
  compact = false,
  fit = false,
  drop = "up",
  open = false,
  onOpenChange,
}: {
  id: string;
  name: string;
  actions: PlayerTrackActions;
  compact?: boolean;
  /** Join card: show as many action icons as fit; the rest stay in the menu. */
  fit?: boolean;
  drop?: "up" | "down";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDetailsElement>(null);
  const fitHostRef = useRef<HTMLDivElement>(null);
  const [inlineCount, setInlineCount] = useState(0);
  const inList = actions.trackIds.includes(id);
  const actionCount = joinActionCount(actions, id);
  useLayoutEffect(() => {
    if (!fit || !inList) return;
    const host = fitHostRef.current;
    const card = host?.closest(".preview-join-card");
    if (!(card instanceof HTMLElement)) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const icon = 1.15 * rem;
      const menu = 1.35 * rem;
      const gap = 0.18 * rem;
      const tail = 0.5 * rem;
      const titleMin = 8.25 * rem;
      const padL = parseFloat(getComputedStyle(card).paddingLeft) || 0;
      const inner = card.clientWidth - padL;
      const n = actionCount;
      const widthFor = (count: number) => {
        const menuNeeded = count < n;
        const pieces = count + (menuNeeded ? 1 : 0);
        if (pieces === 0) return 0;
        return count * icon + (menuNeeded ? menu : 0) + (pieces - 1) * gap;
      };
      let show = 0;
      for (let i = 0; i <= n; i++) {
        if (widthFor(i) + tail + titleMin <= inner) show = i;
      }
      card.style.setProperty("--join-tools", `${Math.ceil(widthFor(show))}px`);
      setInlineCount((current) => (current === show ? current : show));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(card);
    measure();
    return () => {
      ro.disconnect();
      card.style.removeProperty("--join-tools");
    };
  }, [fit, inList, actionCount]);
  useEffect(() => {
    if (!compact && !fit) return;
    const menu = menuRef.current;
    if (!menu) return;
    const details: HTMLDetailsElement = menu;
    const margin = 8;
    function place() {
      if (!details.open) return;
      const panel = details.querySelector<HTMLElement>(".menu-panel");
      const summary = details.querySelector("summary");
      const shell = details.closest(".preview-dock") ?? details.closest(".preview-player");
      if (!panel || !summary || !(shell instanceof HTMLElement)) return;
      const trigger = summary.getBoundingClientRect();
      const box = shell.getBoundingClientRect();
      const roomRight = box.right - trigger.left - margin;
      const roomLeft = trigger.right - box.left - margin;
      const want = Math.min(14 * 16, box.width - margin * 2);
      const openStart = roomRight >= want || roomRight >= roomLeft;
      details.classList.toggle("opens-start", openStart);
      panel.style.setProperty(
        "--join-menu-max-w",
        `${Math.round(Math.max(8 * 16, Math.min(want, openStart ? roomRight : roomLeft)))}px`,
      );
      const roomDown = box.bottom - trigger.bottom - margin;
      const roomUp = trigger.top - box.top - margin;
      panel.style.setProperty(
        "--join-menu-max-h",
        `${Math.round(Math.max(5 * 16, drop === "down" ? roomDown : roomUp))}px`,
      );
    }
    details.addEventListener("toggle", place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    if (details.open) place();
    return () => {
      details.removeEventListener("toggle", place);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [compact, fit, inlineCount, drop, open]);
  if (!actions.trackIds.includes(id)) return null;
  const pinned = listed(actions.pinnedIds, id);
  const kept = listed(actions.keptIds, id);
  const excluded = listed(actions.excludedIds, id);
  const unsorted = listed(actions.unsortedIds, id);
  const opener = actions.openerId === id;
  const closer = actions.closerId === id;
  /* Same left-to-right order as the setlist row tools (without play/rehearse/energy). */
  const buttons = [
    ...(actions.onMove
      ? [
          {
            key: "up",
            icon: "up" as const,
            pressed: false,
            label: t("builder.row.moveUpAria", { name }),
            tip: t("builder.row.moveUpTip"),
            onClick: () => actions.onMove?.(id, -1),
          },
          {
            key: "down",
            icon: "down" as const,
            pressed: false,
            label: t("builder.row.moveDownAria", { name }),
            tip: t("builder.row.moveDownTip"),
            onClick: () => actions.onMove?.(id, 1),
          },
          ...(actions.safetyIds?.includes(id)
            ? [
                {
                  key: "place",
                  icon: "place" as const,
                  pressed: false,
                  label: t("builder.row.placeInSet"),
                  tip: t("builder.row.placeInSetTip"),
                  onClick: () => actions.onPlace?.(id),
                },
              ]
            : [
                {
                  key: "exchange",
                  icon: "exchange" as const,
                  pressed: false,
                  disabled: actions.exchangeReady === false,
                  label: t("builder.row.exchange"),
                  tip: actions.exchangeReady
                    ? t("builder.row.exchangeTitle")
                    : t("builder.row.exchangeMissing"),
                  onClick: () => actions.onExchange?.(id),
                },
                {
                  key: "replace",
                  icon: "replace" as const,
                  pressed: false,
                  label: t("builder.row.replace"),
                  tip: t("builder.row.replaceTitle"),
                  onClick: () => actions.onReplace?.(id),
                },
              ]),
        ]
      : []),
    {
      key: "opener",
      icon: "opener" as const,
      pressed: opener,
      label: opener ? t("crates.player.openerClear") : t("crates.player.opener"),
      tip: opener ? t("crates.player.openerClearTip") : t("crates.player.openerTip"),
      onClick: () => actions.onOpener(id),
    },
    {
      key: "closer",
      icon: "closer" as const,
      pressed: closer,
      label: closer ? t("crates.player.closerClear") : t("crates.player.closer"),
      tip: closer ? t("crates.player.closerClearTip") : t("crates.player.closerTip"),
      onClick: () => actions.onCloser(id),
    },
    {
      key: "keep",
      icon: "keep" as const,
      pressed: kept,
      label: kept ? t("crates.player.keepClear") : t("crates.player.keep"),
      tip: kept ? t("crates.player.keepClearTip") : t("crates.player.keepTip"),
      onClick: () => actions.onKeep(id),
    },
    {
      key: "pin",
      icon: "pin" as const,
      pressed: pinned,
      label: pinned ? t("crates.player.unpin") : t("crates.player.pin"),
      tip: pinned ? t("crates.player.unpinTip") : t("crates.player.pinTip"),
      onClick: () => actions.onPin(id),
    },
    {
      key: "unsort",
      icon: "unsort" as const,
      pressed: unsorted,
      label: unsorted ? t("crates.player.unsortClear") : t("crates.player.unsort"),
      tip: unsorted ? t("crates.player.unsortClearTip") : t("crates.player.unsortTip"),
      onClick: () => actions.onUnsort(id),
    },
    {
      key: "exclude",
      icon: "exclude" as const,
      pressed: excluded,
      label: excluded ? t("crates.player.include") : t("crates.player.exclude"),
      tip: excluded ? t("crates.player.includeTip") : t("crates.player.excludeTip"),
      onClick: () => actions.onExclude(id),
    },
    {
      key: "delete",
      icon: "remove" as const,
      pressed: false,
      danger: true,
      label: t("crates.player.delete"),
      tip: t("crates.player.deleteTip"),
      onClick: () => actions.onDelete(id),
    },
  ];
  if (fit) {
    const { inline, overflow } = visibleJoin(buttons, inlineCount);
    return (
      <div
        ref={fitHostRef}
        className="preview-join-fit"
        onPointerDown={(event) => event.stopPropagation()}
      >
        {inline.length ? (
          <div className="preview-actions" role="group" aria-label={t("crates.player.actions", { name })}>
            {inline.map((button) => (
              <button
                key={button.key}
                type="button"
                className={button.danger ? "is-danger" : undefined}
                aria-pressed={button.key === "delete" ? undefined : button.pressed}
                aria-label={button.label}
                title={button.tip}
                disabled={button.disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  button.onClick();
                }}
              >
                <ActionIcon name={button.icon} />
              </button>
            ))}
          </div>
        ) : null}
        {overflow.length ? (
          <details
            ref={menuRef}
            className={["menu preview-join-more", drop === "down" ? "drops-down" : ""].filter(Boolean).join(" ")}
            open={open}
            onToggle={(event) => {
              onOpenChange?.(event.currentTarget.open);
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <summary
              className="menu-trigger"
              aria-label={t("crates.player.actions", { name })}
              title={t("crates.player.moreActionsTip")}
              aria-haspopup="menu"
            >
              <ActionIcon name="more" />
            </summary>
            <div
              className="menu-panel"
              role="menu"
              aria-label={t("crates.player.actions", { name })}
              onClick={() => onOpenChange?.(false)}
            >
              {overflow.map((button) => (
                <button
                  key={button.key}
                  type="button"
                  role="menuitem"
                  className={[
                    "menu-item",
                    button.danger ? "danger" : "",
                    button.pressed ? "is-on" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-label={button.label}
                  title={button.tip}
                  disabled={button.disabled}
                  onClick={(event) => {
                    event.stopPropagation();
                    button.onClick();
                  }}
                >
                  <ActionIcon name={button.icon} />
                  {button.label}
                </button>
              ))}
            </div>
          </details>
        ) : null}
      </div>
    );
  }
  if (compact) {
    return (
      <details
        ref={menuRef}
        className={["menu preview-join-more", drop === "down" ? "drops-down" : ""].filter(Boolean).join(" ")}
        open={open}
        onToggle={(event) => {
          onOpenChange?.(event.currentTarget.open);
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <summary
          className="menu-trigger"
          aria-label={t("crates.player.actions", { name })}
          title={t("crates.player.moreActionsTip")}
          aria-haspopup="menu"
        >
          <ActionIcon name="more" />
        </summary>
        <div
          className="menu-panel"
          role="menu"
          aria-label={t("crates.player.actions", { name })}
          onClick={() => onOpenChange?.(false)}
        >
          {buttons.map((button) => (
            <button
              key={button.key}
              type="button"
              role="menuitem"
              className={[
                "menu-item",
                button.danger ? "danger" : "",
                button.pressed ? "is-on" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-label={button.label}
              title={button.tip}
              disabled={button.disabled}
              onClick={(event) => {
                event.stopPropagation();
                button.onClick();
              }}
            >
              <ActionIcon name={button.icon} />
              {button.label}
            </button>
          ))}
        </div>
      </details>
    );
  }
  return (
    <div
      className="preview-actions"
      role="group"
      aria-label={t("crates.player.actions", { name })}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {buttons.map((button) => (
        <Tip key={button.key} text={button.tip}>
          <button
            type="button"
            className={button.danger ? "is-danger" : undefined}
            aria-pressed={button.key === "delete" ? undefined : button.pressed}
            aria-label={button.label}
            disabled={button.disabled}
            onClick={(event) => {
              event.stopPropagation();
              button.onClick();
            }}
          >
            <ActionIcon name={button.icon} />
          </button>
        </Tip>
      ))}
    </div>
  );
}

type LocalIssue = "missing" | "unsupported" | "error" | null;

type PlayerPlace = { x: number; y: number };

const PLAYER_MARGIN = 8;
const MIN_PLAYER_H = 220;

function clampPlace(x: number, y: number, width: number, height: number): PlayerPlace {
  const maxX = Math.max(PLAYER_MARGIN, window.innerWidth - width - PLAYER_MARGIN);
  const maxY = Math.max(PLAYER_MARGIN, window.innerHeight - height - PLAYER_MARGIN);
  return {
    x: Math.round(Math.min(maxX, Math.max(PLAYER_MARGIN, x))),
    y: Math.round(Math.min(maxY, Math.max(PLAYER_MARGIN, y))),
  };
}

function initialAudio(filePath: string, fileBase: string, title: string): {
  src: string | null;
  issue: LocalIssue;
} {
  if (!filePath) return { src: null, issue: null };
  const quick = lookupStickAudio(filePath, fileBase || title);
  if (quick.kind === "url") return { src: quick.url, issue: null };
  if (quick.kind === "unsupported") return { src: null, issue: "unsupported" };
  return { src: null, issue: null };
}

function PreviewDock({
  track,
  tracks,
  stickEpoch,
  place,
  width,
  height,
  blendMs,
  onPlace,
  onWidth,
  onHeight,
  onChange,
  onClose,
  onStickMediaLost,
  rehearsal,
  actions,
  onCues,
  light,
  onLight,
  pitchRange,
  onPitchRange,
  masterTempo,
  onMasterTempo,
  pitchOpen,
  onPitchOpen,
}: {
  track: PlayTrack;
  tracks: PlayTrack[];
  stickEpoch: number;
  place: PlayerPlace | null;
  width: number | null;
  height: number | null;
  blendMs: number;
  onPlace: (place: PlayerPlace) => void;
  onWidth: (width: number) => void;
  onHeight: (height: number) => void;
  onChange: (id: string) => void;
  onClose: () => void;
  onStickMediaLost?: () => void;
  rehearsal?: Rehearsal | null;
  actions?: PlayerTrackActions | null;
  onCues?: (id: string, cues: TrackCue[]) => void;
  light: boolean;
  onLight: (on: boolean) => void;
  pitchRange: PitchRange;
  onPitchRange: (range: PitchRange) => void;
  masterTempo: boolean;
  onMasterTempo: (on: boolean) => void;
  pitchOpen: boolean;
  onPitchOpen: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canMasterTempo =
    typeof HTMLMediaElement !== "undefined" && "preservesPitch" in HTMLMediaElement.prototype;
  const [pitchPosition, setPitchPosition] = useState(0);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinMenuId, setJoinMenuId] = useState<string | null>(null);
  const [joinTrack, setJoinTrack] = useState(track.id);
  if (joinTrack !== track.id) {
    setJoinTrack(track.id);
    setJoinOpen(false);
    setJoinMenuId(null);
  }
  const joinOpenRef = useRef(false);
  const joinCommand = useRef<JoinHandle | null>(null);
  const headerActionsRef = useRef<HTMLDivElement>(null);
  const [headerActionsCompact, setHeaderActionsCompact] = useState(false);
  useEffect(() => {
    joinOpenRef.current = joinOpen;
  }, [joinOpen]);
  useEffect(() => {
    const box = headerActionsRef.current;
    if (!box) return;
    const ro = new ResizeObserver(() => {
      const slots = actions?.onMove ? 11 : 7;
      const next = box.clientWidth < (slots * 1.35 + 0.4) * 16;
      setHeaderActionsCompact((current) => (current === next ? current : next));
    });
    ro.observe(box);
    return () => ro.disconnect();
  }, [actions]);
  useEffect(() => {
    if (!joinMenuId) return;
    function close(event: Event) {
      if (event.type === "keydown") {
        if ((event as KeyboardEvent).key !== "Escape") return;
        setJoinMenuId(null);
        return;
      }
      const target = event.target;
      if (!(target instanceof Node)) {
        setJoinMenuId(null);
        return;
      }
      const menus = document.querySelectorAll(".preview-player .preview-join-more");
      for (const menu of menus) {
        if (menu.contains(target)) return;
      }
      setJoinMenuId(null);
    }
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close);
    };
  }, [joinMenuId]);
  const cardRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{ id: number; startX: number; startW: number } | null>(null);
  const resizeYRef = useRef<{ id: number; startY: number; startH: number; top: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const [cueNotice, setCueNotice] = useState<string | null>(null);
  const [magicBusy, setMagicBusy] = useState(false);
  const [fileBeats, setFileBeats] = useState<AnlzBeat[] | null>(null);
  const [gridMissing, setGridMissing] = useState(false);
  const [gridReading, setGridReading] = useState(false);
  const [indexWalk, setIndexWalk] = useState<StickIndexWalk | null>(null);
  const [phrases, setPhrases] = useState<AnlzPhrase[] | null>(null);
  const [phrasesMissing, setPhrasesMissing] = useState(false);
  const [quantize, setQuantize] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [gridNotice, setGridNotice] = useState<string | null>(null);
  const [gridAnalyzing, setGridAnalyzing] = useState(false);
  const [gridUndo, setGridUndo] = useState<AnlzBeat[] | null | undefined>(undefined);
  const [draftGrid, setDraftGrid] = useState<AnlzBeat[] | null>(null);
  const [referenceGrid, setReferenceGrid] = useState<AnlzBeat[] | null>(null);
  const [gridCompare, setGridCompare] = useState<string | null>(null);
  const beatsRef = useRef<AnlzBeat[] | null>(null);
  const draftRef = useRef<AnlzBeat[] | null>(null);
  const phrasesRef = useRef<AnlzPhrase[] | null>(null);
  const shifting = useRef(false);
  const pendingDelta = useRef(0);
  const gridChain = useRef(Promise.resolve());
  const gridDepth = useRef(0);
  const analyzing = useRef(false);
  const analyzeToken = useRef(0);
  const openTrack = useRef(track.id);
  useEffect(() => {
    beatsRef.current = fileBeats;
    draftRef.current = draftGrid;
    phrasesRef.current = phrases;
    openTrack.current = track.id;
  }, [fileBeats, draftGrid, phrases, track.id]);
  const stickHandleEpoch = useStickHandleEpoch();
  const filePath = trackFilePath(track);
  const fileBase = stickAudioBaseName(filePath);
  const seed = initialAudio(filePath, fileBase, track.name);
  const [src, setSrc] = useState<string | null>(seed.src);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const percent = pitchPercent(pitchPosition, pitchRange);
    audio.playbackRate = pitchRate(percent);
    if ("preservesPitch" in audio) audio.preservesPitch = canMasterTempo && masterTempo;
  }, [pitchPosition, pitchRange, masterTempo, canMasterTempo, src]);
  const [localIssue, setLocalIssue] = useState<LocalIssue>(seed.issue);
  const [playing, setPlaying] = useState(false);
  const hadStickSrc = useRef(Boolean(seed.src && filePath));
  const stickLostRef = useRef(onStickMediaLost);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const transport = useSyncExternalStore(
    subscribePreviewTransport,
    getPreviewTransportSnapshot,
    getPreviewTransportSnapshot,
  );
  const seenPauseToken = useRef(transport.pauseToken);
  const seenPlayToken = useRef(transport.playToken);

  useEffect(() => {
    stickLostRef.current = onStickMediaLost;
  }, [onStickMediaLost]);

  const onCuesRef = useRef(onCues);
  const cueTimer = useRef<number | null>(null);
  const trackKey = track.id;
  const trackUri = track.uri;
  const cuesKnown = Boolean(track.cues);
  useEffect(() => {
    onCuesRef.current = onCues;
  }, [onCues]);
  useEffect(
    () => () => {
      if (cueTimer.current) window.clearTimeout(cueTimer.current);
    },
    [],
  );
  const gridRequest = `${trackKey}\0${trackUri ?? ""}\0${stickEpoch}\0${stickHandleEpoch}\0${filePath}`;
  const gridRequestRef = useRef(gridRequest);
  const [gridRequestSeen, setGridRequestSeen] = useState(gridRequest);
  const [gridTrackSeen, setGridTrackSeen] = useState(trackKey);
  if (gridRequest !== gridRequestSeen) {
    setGridRequestSeen(gridRequest);
    if (gridTrackSeen !== trackKey) {
      setGridTrackSeen(trackKey);
      setFileBeats(null);
      setGridMissing(false);
      setPhrases(null);
      setPhrasesMissing(false);
      setGridUndo(undefined);
      setDraftGrid(null);
      setReferenceGrid(null);
      setGridCompare(null);
    }
    setGridReading(false);
    setIndexWalk(null);
    setGridNotice(null);
    setGridAnalyzing(false);
  }
  useLayoutEffect(() => {
    gridRequestRef.current = gridRequest;
    analyzeToken.current += 1;
    analyzing.current = false;
    pendingDelta.current = 0;
  }, [gridRequest]);
  useEffect(() => {
    const pdbId = rekordboxTrackId({ id: trackKey, uri: trackUri }) ?? 0;
    const request = gridRequest;
    let cancel = false;
    let active: DirLike | null = null;
    const walks = new Map<DirLike, StickIndexWalk>();
    const stoppers: Array<() => void> = [];
    const showWalk = () => {
      if (cancel || gridRequestRef.current !== request) return;
      setIndexWalk(active ? (walks.get(active) ?? null) : null);
    };
    const listen = (root: DirLike) => {
      if (cancel) return;
      // Preload is already walking this handle. Events are dropped until
      // active is set, so the note stays on the bare first-read sentence.
      if (!active) active = root;
      stoppers.push(
        subscribeStickIndexProgress(root, (walk) => {
          if (walk) walks.set(root, walk);
          else walks.delete(root);
          if (root === active) showWalk();
        }),
      );
    };
    // A read that finishes in this turn never paints the note. A real wait does.
    const showTimer = window.setTimeout(() => {
      if (!cancel) setGridReading(true);
    }, 0);
    void (async () => {
      try {
        const roots: DirLike[] = [];
        const volume = savedVolumeHandle();
        if (volume) {
          roots.push(volume);
          listen(volume);
        }
        try {
          const persisted = await loadPersistedStickHandle();
          if (
            persisted &&
            persisted !== volume &&
            !cancel &&
            (await stickPermission(persisted, "read", false))
          ) {
            roots.push(persisted);
            listen(persisted);
          }
        } catch {
          /* the saved volume is still tried above */
        }
        let found: AnlzBeat[] | null = null;
        let root: DirLike | null = null;
        // Only true when USBANLZ (or remembered ANLZ) matched this track.
        // A path miss must not paint "No Rekordbox beatgrid".
        let sawFile = false;
        try {
          const remembered = await readRememberedBeatGrid(pdbId, filePath);
          if (remembered?.length) {
            found = remembered;
            sawFile = true;
          }
        } catch {
          /* remembered files are unreadable */
        }
        if (!found?.length) {
          for (const candidate of roots) {
            if (cancel) return;
            active = candidate;
            showWalk();
            try {
              const read = await readStickBeatGridDetail(candidate, pdbId, filePath);
              if (read.located) sawFile = true;
              if (read.beats?.length) {
                found = read.beats;
                root = candidate;
                break;
              }
            } catch {
              /* this folder could not be read; try the next one */
            }
          }
        }
        if (cancel) return;
        if (found?.length) {
          let phraseList = null as AnlzPhrase[] | null;
          try {
            if (root && !cancel) phraseList = await readStickPhrases(root, pdbId, found, filePath);
            if ((!phraseList || phraseList.length === 0) && !cancel) {
              phraseList = await readRememberedPhrases(pdbId, found, filePath);
            }
          } catch {
            phraseList = null;
          }
          if (cancel) return;
          setFileBeats(found);
          setGridMissing(false);
          setPhrases(phraseList);
          setPhrasesMissing(!phraseList?.length);
          return;
        }
        // A path miss is not the same as a file with no PQTZ tag.
        if (!sawFile) return;
        setFileBeats(null);
        setGridMissing(true);
        setPhrases(null);
        setPhrasesMissing(false);
      } finally {
        window.clearTimeout(showTimer);
        if (!cancel && gridRequestRef.current === request) {
          setGridReading(false);
          setIndexWalk(null);
        }
      }
    })();
    return () => {
      cancel = true;
      window.clearTimeout(showTimer);
      for (const stop of stoppers) stop();
    };
  }, [gridRequest, trackKey, trackUri, stickEpoch, stickHandleEpoch, filePath]);
  useEffect(() => {
    if (cuesKnown) return;
    const pdbId = rekordboxTrackId({ id: trackKey, uri: trackUri }) ?? 0;
    let cancel = false;
    void (async () => {
      let found: Awaited<ReturnType<typeof readStickHotCues>> = null;
      const volume = savedVolumeHandle();
      if (volume && !cancel) found = await readStickHotCues(volume, pdbId, filePath).catch(() => null);
      if ((!found || found.length === 0) && !cancel) {
        const root = await loadPersistedStickHandle().catch(() => null);
        if (root && root !== volume && (await stickPermission(root, "read", false))) {
          found = await readStickHotCues(root, pdbId, filePath).catch(() => null);
        }
      }
      if ((!found || found.length === 0) && !cancel) found = await readRememberedHotCues(pdbId, filePath);
      if (cancel || !found?.length) return;
      onCuesRef.current?.(
        trackKey,
        found.map((cue) => ({
          slot: cue.slot,
          timeMs: cue.timeMs,
          name: cue.name,
          ...(cue.endMs != null && cue.endMs > cue.timeMs ? { endMs: cue.endMs } : {}),
        })),
      );
    })();
    return () => {
      cancel = true;
    };
  }, [cuesKnown, trackKey, trackUri, stickEpoch, filePath]);

  async function applyMagicAll(preset: MagicPreset) {
    if (magicBusy) return;
    setMagicBusy(true);
    setCueNotice(t("crates.player.magicBusy"));
    try {
      const lane = performanceTracks(tracks as SetTrack[]);
      const root = await loadPersistedStickHandle();
      let count = 0;
      for (const item of lane) {
        const path = trackFilePath(item);
        if (!path) continue;
        const pdbId = rekordboxTrackId(item) ?? 0;
        let beats = await readRememberedBeatGrid(pdbId, path).catch(() => null);
        if (!beats?.length && root) {
          const read = await readStickBeatGridDetail(root, pdbId, path).catch(() => null);
          if (read?.beats?.length) beats = read.beats;
        }
        if (!beats?.length) continue;
        let phrases = await readRememberedPhrases(pdbId, beats, path).catch(() => null);
        if (!phrases && root) phrases = await readStickPhrases(root, pdbId, beats, path).catch(() => null);
        const overlay = magicCues(phrases, beats, true, preset);
        if (!overlay.length) continue;
        const named = magicToTrackCues(overlay, (key) => t(key));
        onCues?.(item.id, named);
        if (root && (await stickPermission(root, "readwrite", true))) {
          await saveStickHotCues(root, pdbId, named, path);
        }
        count += 1;
      }
      setCueNotice(count ? t("crates.player.magicAllDone", { count: String(count) }) : t("crates.player.magicAllNone"));
    } finally {
      setMagicBusy(false);
    }
  }

  function commitCues(next: TrackCue[]) {
    onCues?.(track.id, next);
    const pdbId = rekordboxTrackId(track) ?? 0;
    const setOnly = t("crates.player.cueSetOnly");
    const rejected = t("crates.player.cueRejected");
    if (cueTimer.current) window.clearTimeout(cueTimer.current);
    cueTimer.current = window.setTimeout(() => {
      cueTimer.current = null;
      void (async () => {
        const root = await loadPersistedStickHandle();
        if (!root || !(await stickPermission(root, "readwrite", true))) {
          setCueNotice(setOnly);
          return;
        }
        const status = await saveStickHotCues(root, pdbId, next, filePath);
        const blocked = status === "rekordbox" || status === "busy" || status === "locked";
        setCueNotice(status === "written" ? null : blocked ? t("crates.player.stickBlocked") : status === "rejected" ? rejected : setOnly);
      })();
    }, 400);
  }

  function enqueueGrid(task: () => Promise<void>) {
    gridDepth.current += 1;
    shifting.current = true;
    gridChain.current = gridChain.current.then(task, () => undefined).then(() => {
      gridDepth.current = Math.max(0, gridDepth.current - 1);
      if (gridDepth.current === 0) shifting.current = false;
    });
  }

  function applyShownGrid(next: AnlzBeat[], phrasesNext: AnlzPhrase[] | null) {
    beatsRef.current = next;
    phrasesRef.current = phrasesNext;
    setFileBeats(next);
    setPhrases(phrasesNext);
  }

  function shiftGrid(deltaMs: number): boolean {
    if (analyzing.current || draftRef.current || !deltaMs) return false;
    const current = beatsRef.current;
    if (!current) return false;
    const next = shiftBeatTimes(current, deltaMs);
    if (!next) return false;
    const previousPhrases = phrasesRef.current;
    const moved = previousPhrases ? phrasesOnGrid(previousPhrases, next) : null;
    applyShownGrid(next, moved ?? previousPhrases);
    pendingDelta.current += Math.round(deltaMs);
    const pdbId = rekordboxTrackId(track) ?? 0;
    const shiftTrack = track.id;
    const kept = t("crates.player.gridSetOnly");
    const rejected = t("crates.player.gridRejected");
    const path = filePath;
    enqueueGrid(async () => {
      const delta = pendingDelta.current;
      if (!delta || openTrack.current !== shiftTrack) return;
      pendingDelta.current = 0;
      const snapshot = beatsRef.current ? beatsRef.current.map((beat) => ({ ...beat })) : null;
      const phraseSnapshot = phrasesRef.current;
      const root = await loadPersistedStickHandle();
      if (openTrack.current !== shiftTrack) return;
      if (!root || !(await stickPermission(root, "readwrite", true))) {
        setGridNotice(kept);
        return;
      }
      const status = await saveStickBeatGrid(root, pdbId, delta, path);
      if (openTrack.current !== shiftTrack) return;
      if (status === "written") {
        setGridNotice(null);
        return;
      }
      if (status === "rekordbox" || status === "busy" || status === "locked") {
        setGridNotice(t("crates.player.stickBlocked"));
        return;
      }
      if (status === "rejected" && gridsEqual(beatsRef.current, snapshot)) {
        const undone = snapshot ? shiftBeatTimes(snapshot, -delta) : null;
        if (undone) applyShownGrid(undone, phraseSnapshot);
        setGridNotice(rejected);
        return;
      }
      setGridNotice(kept);
    });
    return true;
  }

  function replaceGrid(next: AnlzBeat[]) {
    if (analyzing.current || !next.length) return;
    pendingDelta.current = 0;
    const previous = beatsRef.current ? beatsRef.current.map((beat) => ({ ...beat })) : null;
    const previousPhrases = phrasesRef.current;
    const moved = previousPhrases ? reindexPhrases(previousPhrases, next) : null;
    const shown = next.map((beat) => ({ timeMs: beat.timeMs, beat: beat.beat }));
    applyShownGrid(shown, moved ?? previousPhrases);
    const pdbId = rekordboxTrackId(track) ?? 0;
    const shiftTrack = track.id;
    const kept = t("crates.player.gridSetOnly");
    const rejected = t("crates.player.gridRejected");
    const path = filePath;
    enqueueGrid(async () => {
      pendingDelta.current = 0;
      const root = await loadPersistedStickHandle();
      if (openTrack.current !== shiftTrack) return;
      if (!root || !(await stickPermission(root, "readwrite", true))) {
        setGridNotice(kept);
        return;
      }
      const status = await saveStickAnalyzedGrid(root, pdbId, shown, path);
      if (openTrack.current !== shiftTrack) return;
      if (status === "written") {
        setGridNotice(null);
        return;
      }
      if (status === "rekordbox" || status === "busy" || status === "locked") {
        setGridNotice(t("crates.player.stickBlocked"));
        return;
      }
      if (status === "rejected" && gridsEqual(beatsRef.current, shown)) {
        if (previous) applyShownGrid(previous, previousPhrases);
        setGridNotice(rejected);
        return;
      }
      setGridNotice(kept);
    });
  }

  function applyGrid(next: AnlzBeat[] | null, missing: boolean) {
    beatsRef.current = next;
    setFileBeats(next);
    setGridMissing(missing);
  }

  function gridCompareText(reference: readonly AnlzBeat[] | null, grid: readonly AnlzBeat[]): string {
    if (!reference?.length) return t("crates.player.gridCompareNone");
    const report = compareBeatGrids(reference, grid);
    if (!report) return t("crates.player.gridCompareNone");
    return t("crates.player.gridCompare", {
      bpm: report.candidateBpm == null ? "–" : report.candidateBpm.toFixed(1),
      offset: report.downbeatOffsetMs == null ? "–" : String(report.downbeatOffsetMs),
      phase: report.phaseShift == null ? "–" : String(report.phaseShift),
      fit: t(report.fitsMix ? "crates.player.gridCompareFit" : "crates.player.gridCompareOff"),
    });
  }

  function clearGridDraft() {
    draftRef.current = null;
    setDraftGrid(null);
    setReferenceGrid(null);
    setGridCompare(null);
  }

  function analyzeGrid() {
    if (analyzing.current || shifting.current || !src) return;
    analyzing.current = true;
    const token = analyzeToken.current + 1;
    analyzeToken.current = token;
    const analyzeTrack = track.id;
    const failed = t("crates.player.gridAnalyzeFailed");
    const path = filePath;
    const pdbId = rekordboxTrackId(track) ?? 0;
    const storedBpm = Number.parseFloat(track.bpm || "");
    setGridAnalyzing(true);
    setGridNotice(null);
    setShowGrid(true);
    void (async () => {
      try {
        const live = beatsRef.current ? beatsRef.current.map((beat) => ({ ...beat })) : null;
        let reference = live;
        const root = await loadPersistedStickHandle();
        if (analyzeToken.current !== token || openTrack.current !== analyzeTrack) return;
        if (root && (await stickPermission(root, "read"))) {
          const backup = await readBackupBeatGrid(root, pdbId, path);
          if (backup?.length && !gridsEqual(backup, live)) reference = backup;
        }
        if (analyzeToken.current !== token || openTrack.current !== analyzeTrack) return;
        const bpm =
          (reference && gridBpm(reference)) || (Number.isFinite(storedBpm) && storedBpm > 0 ? storedBpm : null);
        const grid = await analyzeSourceGrid(src, { bpm, reference });
        if (analyzeToken.current !== token || openTrack.current !== analyzeTrack) return;
        setReferenceGrid(reference);
        draftRef.current = grid;
        setDraftGrid(grid);
        setGridCompare(gridCompareText(reference, grid));
      } catch {
        if (analyzeToken.current !== token || openTrack.current !== analyzeTrack) return;
        setGridNotice(failed);
      } finally {
        if (analyzeToken.current === token) {
          analyzing.current = false;
          setGridAnalyzing(false);
        }
      }
    })();
  }

  function keepAnalyzedGrid() {
    const next = draftRef.current;
    if (!next?.length || analyzing.current || shifting.current) return;
    const copy = next.map((beat) => ({ timeMs: beat.timeMs, beat: beat.beat }));
    const previous = beatsRef.current ? beatsRef.current.map((beat) => ({ ...beat })) : null;
    if (gridUndo === undefined) setGridUndo(previous);
    clearGridDraft();
    replaceGrid(copy);
  }

  function undoAnalyzedGrid() {
    if (draftRef.current) {
      clearGridDraft();
      setGridNotice(null);
      return;
    }
    if (gridUndo === undefined || analyzing.current || shifting.current) return;
    const snapshot = gridUndo;
    const shown = beatsRef.current ? beatsRef.current.map((beat) => ({ ...beat })) : null;
    const undoTrack = track.id;
    setGridUndo(undefined);
    if (snapshot == null) {
      applyGrid(null, true);
      setGridNotice(null);
      return;
    }
    applyGrid(snapshot, false);
    const pdbId = rekordboxTrackId(track) ?? 0;
    const kept = t("crates.player.gridSetOnly");
    const rejected = t("crates.player.gridRejected");
    shifting.current = true;
    void (async () => {
      try {
        const root = await loadPersistedStickHandle();
        if (openTrack.current !== undoTrack) return;
        if (!root || !(await stickPermission(root, "readwrite", true))) {
          setGridNotice(kept);
          return;
        }
        const status = await saveStickAnalyzedGrid(root, pdbId, snapshot, filePath);
        if (openTrack.current !== undoTrack) return;
        if (status === "written") {
          setGridNotice(null);
          return;
        }
        if (status === "rekordbox" || status === "busy" || status === "locked") {
          setGridNotice(t("crates.player.stickBlocked"));
          return;
        }
        if (status === "rejected") {
          applyGrid(shown, shown == null);
          setGridUndo(snapshot);
          setGridNotice(rejected);
          return;
        }
        setGridNotice(kept);
      } finally {
        shifting.current = false;
      }
    })();
  }

  useEffect(() => {
    reportPreviewPlayback(track.id, playing);
    return () => reportPreviewPlayback(null, false);
  }, [track.id, playing]);

  useEffect(() => {
    function onStickWillEject() {
      hadStickSrc.current = false;
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      setPlaying(false);
      setSrc(null);
    }
    window.addEventListener("setbuilder-stick-will-eject", onStickWillEject);
    return () => window.removeEventListener("setbuilder-stick-will-eject", onStickWillEject);
  }, []);

  useEffect(() => {
    if (transport.pauseToken === seenPauseToken.current) return;
    seenPauseToken.current = transport.pauseToken;
    if (joinOpenRef.current) {
      joinCommand.current?.setPlaying(false);
      return;
    }
    const audio = audioRef.current;
    if (!audio || !src) return;
    audio.pause();
    setPlaying(false);
  }, [transport.pauseToken, src]);

  useEffect(() => {
    if (transport.playToken === seenPlayToken.current) return;
    seenPlayToken.current = transport.playToken;
    if (joinOpenRef.current) {
      joinCommand.current?.setPlaying(true);
      return;
    }
    const audio = audioRef.current;
    if (!audio || !src) return;
    void audio.play().then(
      () => setPlaying(true),
      () => {
        setPlaying(false);
        setLocalIssue("error");
      },
    );
  }, [transport.playToken, src]);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const quick = filePath
      ? lookupStickAudio(filePath, fileBase || track.name)
      : ({ kind: "missing" } as const);
    if (quick.kind === "url") hadStickSrc.current = true;

    void (async () => {
      if (!filePath) return;
      try {
        const resolved = await resolveTrackAudio(filePath);
        if (cancelled) return;
        if (!resolved) {
          if (quick.kind === "missing") setLocalIssue("missing");
          return;
        }
        const path = resolved.relativePath || resolved.file.name || filePath;
        if (!isPlayableStickAudio(path) && !isPlayableStickAudio(resolved.file.name)) {
          setLocalIssue("unsupported");
          setSrc(null);
          return;
        }
        if (resolved.file.size <= 0) {
          setLocalIssue("missing");
          setSrc(null);
          return;
        }
        objectUrl = URL.createObjectURL(resolved.file);
        hadStickSrc.current = true;
        setLocalIssue(null);
        setSrc(objectUrl);
      } catch {
        if (!cancelled && quick.kind !== "url") setLocalIssue("error");
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filePath, fileBase, stickEpoch, track.name]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !src || joinOpenRef.current) return;
    audio.load();
    const queued = takeQueuedPreviewSeekMs();
    if (queued != null) audio.currentTime = queued / 1000;
    void audio.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  }, [src]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    function fit() {
      if (!place || !card) return;
      const rect = card.getBoundingClientRect();
      const next = clampPlace(place.x, place.y, rect.width, rect.height);
      if (next.x !== place.x || next.y !== place.y) onPlace(next);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(card);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [place, onPlace]);

  // Lock the first settled Player height and reuse it on the next track.
  // Light stays fit-content; a user drag still writes height through the handle.
  useLayoutEffect(() => {
    if (height != null || light) return;
    if (filePath && !src && localIssue == null) return;
    const dock = cardRef.current?.querySelector(".preview-dock");
    if (!(dock instanceof HTMLElement)) return;
    const measured = Math.round(dock.getBoundingClientRect().height);
    if (measured > 0) onHeight(measured);
  }, [height, light, filePath, src, localIssue, onHeight]);

  const embed = playerEmbed(track);
  const hasStickLabel = Boolean(filePath) && (Boolean(src) || localIssue != null);
  const lane = performanceTracks(tracks as SetTrack[]);
  const neighbors = playerNeighbors(tracks, actions?.excludedIds, track.id);
  const prev = neighbors.prev;
  const next = neighbors.next;
  const inPerformance = lane.some((item) => item.id === track.id);
  const inSet = Boolean(actions?.trackIds.includes(track.id));
  const nextPath = next ? trackFilePath(next) : "";
  // Light is a view, not a missing join. Only a missing neighbor or a missing
  // stick file makes Hear the join unavailable. Opening it leaves Light.
  const joinMiss = !next ? "next" : !filePath || !nextPath ? "stick" : "";
  if (joinOpen && joinMiss) {
    setJoinOpen(false);
  }
  const joinLengthMs = resolvedOverlapMs(
    { transition: track.transition ?? "unset", overlapMs: track.overlapMs },
    blendMs,
  );
  const zeroLengthJoin = joinOpen && joinLengthMs === 0;
  const nextJoin = next
    ? mixJoin(
        { keyCamelot: track.keyCamelot || "", bpm: track.bpm || "" },
        { keyCamelot: next.keyCamelot || "", bpm: next.bpm || "" },
        t,
      )
    : null;

  function onDragStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    dragRef.current = {
      id: event.pointerId,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
    };
    setDragging(true);
    onPlace(clampPlace(rect.left, rect.top, rect.width, rect.height));
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onDragMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const card = cardRef.current;
    if (!drag || drag.id !== event.pointerId || !card) return;
    const rect = card.getBoundingClientRect();
    onPlace(
      clampPlace(event.clientX - drag.dx, event.clientY - drag.dy, rect.width, rect.height),
    );
  }

  function onDragEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.id !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onResizeStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const card = cardRef.current;
    if (!card) return;
    resizeRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startW: card.getBoundingClientRect().width,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.stopPropagation();
    event.preventDefault();
  }

  function onResizeMove(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = resizeRef.current;
    if (!resize || resize.id !== event.pointerId) return;
    const max = window.innerWidth - PLAYER_MARGIN * 2;
    const next = resize.startW + (event.clientX - resize.startX);
    onWidth(Math.round(Math.min(max, Math.max(22 * 16, next))));
  }

  function onResizeEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (resizeRef.current?.id !== event.pointerId) return;
    resizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onResizeYStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    resizeYRef.current = {
      id: event.pointerId,
      startY: event.clientY,
      startH: rect.height,
      top: rect.top,
    };
    if (!place) onPlace(clampPlace(rect.left, rect.top, rect.width, rect.height));
    event.currentTarget.setPointerCapture(event.pointerId);
    event.stopPropagation();
    event.preventDefault();
  }

  function onResizeYMove(event: ReactPointerEvent<HTMLDivElement>) {
    const resize = resizeYRef.current;
    if (!resize || resize.id !== event.pointerId) return;
    const max = Math.max(MIN_PLAYER_H, window.innerHeight - resize.top - PLAYER_MARGIN);
    const next = resize.startH + (event.clientY - resize.startY);
    onHeight(Math.round(Math.min(max, Math.max(MIN_PLAYER_H, next))));
  }

  function onResizeYEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (resizeYRef.current?.id !== event.pointerId) return;
    resizeYRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function togglePlay() {
    if (joinOpenRef.current) {
      joinCommand.current?.toggle();
      return;
    }
    const audio = audioRef.current;
    if (!audio || !src) return;
    if (audio.paused) {
      void audio.play().then(
        () => setPlaying(true),
        () => {
          setPlaying(false);
          setLocalIssue("error");
        },
      );
    } else {
      audio.pause();
      setPlaying(false);
    }
  }

  const deckClock = useRef({
    time: 0,
    duration: 0,
    bpm: "",
    beats: null as AnlzBeat[] | null,
    trackMs: 0,
  });
  useEffect(() => {
    const clock = deckClock.current;
    clock.time = currentTime;
    clock.duration = duration;
    clock.bpm = track.bpm || "";
    clock.beats = fileBeats;
    clock.trackMs = track.durationMs ?? 0;
  }, [currentTime, duration, track.bpm, fileBeats, track.durationMs]);

  useEffect(() => {
    function typing(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      if (target.isContentEditable) return true;
      const tag = target.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (target.getAttribute("role") === "slider") return true;
      if (target instanceof HTMLButtonElement) return true;
      if (target instanceof HTMLInputElement) {
        const type = target.type;
        return type !== "button" && type !== "checkbox" && type !== "radio" && type !== "file";
      }
      return false;
    }
    function spanSeconds(audio: HTMLAudioElement | null): number {
      const clock = deckClock.current;
      if (audio && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
      if (clock.duration > 0) return clock.duration;
      return clock.trackMs > 0 ? clock.trackMs / 1000 : 0;
    }
    function place(seconds: number, audio: HTMLAudioElement | null) {
      const span = spanSeconds(audio);
      if (span <= 0) return;
      const next = Math.min(span, Math.max(0, seconds));
      if (audio && src) audio.currentTime = next;
      setCurrentTime(next);
    }
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (typing(event.target)) return;
      const audio = audioRef.current;
      if (event.code === "Space") {
        if (event.repeat) return;
        if (joinOpenRef.current) {
          event.preventDefault();
          joinCommand.current?.toggle();
          return;
        }
        if (!audio || !src) return;
        event.preventDefault();
        if (audio.paused) {
          void audio.play().then(
            () => setPlaying(true),
            () => setPlaying(false),
          );
        } else {
          audio.pause();
          setPlaying(false);
        }
        return;
      }
      if (event.code !== "ArrowLeft" && event.code !== "ArrowRight") return;
      if (joinOpenRef.current) {
        event.preventDefault();
        joinCommand.current?.jumpBar(event.code === "ArrowRight" ? 1 : -1);
        return;
      }
      const span = spanSeconds(audio);
      if (span <= 0) return;
      event.preventDefault();
      const clock = deckClock.current;
      const marks = clock.beats ?? [];
      const nowMs = (audio && src ? audio.currentTime : clock.time) * 1000;
      const nextMs = barJump(nowMs, span * 1000, marks, event.code === "ArrowRight" ? 1 : -1);
      place(nextMs / 1000, audio);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [src]);

  const placed = {
    ...(place
      ? {
          "--player-x": `${place.x}px`,
          "--player-y": `${place.y}px`,
          "--player-bottom": "auto",
          "--player-right": "auto",
        }
      : {}),
    ...(width ? { "--player-w": `${width}px` } : {}),
    ...(height ? { "--player-h": `${height}px` } : {}),
  } as CSSProperties;

  return (
    <aside
      ref={cardRef}
      className={["preview-player", dragging ? "is-dragging" : "", light ? "is-light" : ""]
        .filter(Boolean)
        .join(" ")}
      style={placed}
      aria-label={t("crates.player.ariaLabel")}
    >
      <div className="preview-dock">
        <div className="preview-body">
        <div className="preview-now">
          <div
            className="preview-drag"
            onPointerDown={onDragStart}
            onPointerMove={onDragMove}
            onPointerUp={onDragEnd}
            onPointerCancel={onDragEnd}
          >
            <TrackArt
              url={track.imageUrl}
              className="preview-art"
              fallbackClassName="preview-art fallback"
            />
            <div className="preview-meta">
              <div className="preview-meta-title">
                <strong title={track.name}>{track.name}</strong>
                {actions && inSet ? <TrackMarks id={track.id} actions={actions} /> : null}
              </div>
              <span>
                {(track.artists ?? []).join(", ") || "—"}
                {track.keyCamelot ? ` · ${track.keyCamelot}` : ""}
                {track.bpm ? ` · ${track.bpm}` : ""}
                {(track.durationMs ?? 0) > 0 ? ` · ${formatTime((track.durationMs ?? 0) / 1000)}` : ""}
                {hasKnownEnergy(track)
                  ? ` · ${t("crates.player.energy", { level: track.energyLevel ?? 0 })}`
                  : ""}
                {hasStickLabel ? " · Stick" : embed ? ` · ${embed.label}` : ""}
              </span>
              {nextJoin && !rehearsal ? (
                <em className={`mix-join harm-${nextJoin.relation}`}>
                  {t("crates.player.then", { join: nextJoin.label })}
                </em>
              ) : null}
            </div>
          </div>
          <div className="preview-chrome">
          <div className="preview-transport">
            <Tip text={t("crates.player.prevTip")} disabled={!prev}>
              <button
                type="button"
                className="player-skip"
                disabled={!prev}
                onClick={() => prev && onChange(prev.id)}
                aria-label={t("crates.player.prev")}
              >
                ‹
              </button>
            </Tip>
            {src ? (
              <Tip
                disabled={zeroLengthJoin}
                text={zeroLengthJoin
                  ? t("crates.player.joinNeedLength")
                  : playing ? t("crates.player.pauseTip") : t("crates.player.playTip")}
              >
                <button
                  type="button"
                  className={zeroLengthJoin ? "player-play is-disabled" : "player-play"}
                  disabled={zeroLengthJoin}
                  onClick={togglePlay}
                  aria-label={playing ? t("crates.player.pause") : t("crates.player.play")}
                >
                  {playing ? "❚❚" : "▶"}
                </button>
              </Tip>
            ) : (
              <span className="player-play is-disabled" aria-hidden="true">
                ▶
              </span>
            )}
            <Tip text={t("crates.player.nextTip")} disabled={!next}>
              <button
                type="button"
                className="player-skip"
                disabled={!next}
                onClick={() => next && onChange(next.id)}
                aria-label={t("crates.player.next")}
              >
                ›
              </button>
            </Tip>
            <Tip text={t("crates.player.closeTip")}>
              <button
                type="button"
                className="preview-close"
                onClick={onClose}
                aria-label={t("crates.player.close")}
              >
                ×
              </button>
            </Tip>
          </div>
        </div>
        <div className="preview-now-bar">
        <div className="preview-view-row">
        <div className="preview-view" role="group" aria-label={t("crates.player.viewSwitch")}>
          <button
            type="button"
            aria-pressed={!joinOpen}
            onClick={() => {
              if (!joinOpen) return;
              joinOpenRef.current = false;
              setJoinOpen(false);
              setPlaying(false);
            }}
          >
            {t("crates.player.viewPlayer")}
          </button>
          <Tip
            disabled={Boolean(joinMiss)}
            text={
              joinMiss === "next"
                ? t("crates.player.joinNeedNext")
                : joinMiss === "stick"
                  ? t("crates.player.joinNeedStick")
                  : t("crates.player.joinHearTip")
            }
          >
            <button
              type="button"
              aria-pressed={joinOpen}
              disabled={Boolean(joinMiss)}
              onClick={() => {
                if (joinMiss) return;
                joinOpenRef.current = true;
                const audio = audioRef.current;
                if (audio && !audio.paused) audio.pause();
                setPlaying(false);
                setJoinOpen(true);
              }}
            >
              {t("crates.player.viewJoin")}
            </button>
          </Tip>
        </div>
        {(src || (track.durationMs ?? 0) > 0) && !joinOpen ? (
          <Tip text={t("crates.player.lightTip")}>
            <button
              type="button"
              className="preview-light"
              aria-pressed={light}
              aria-label={t("crates.player.light")}
              onClick={() => onLight(!light)}
            >
              {t("crates.player.light")}
            </button>
          </Tip>
        ) : null}
        </div>
        {actions && inSet ? (
          <div ref={headerActionsRef} className="preview-now-actions">
            <TrackActions
              compact={headerActionsCompact}
              drop="down"
              id={track.id}
              name={track.name}
              actions={actions}
              open={headerActionsCompact && joinMenuId === "__now__"}
              onOpenChange={(next) => {
                setJoinMenuId((current) => {
                  if (next) return "__now__";
                  return current === "__now__" ? null : current;
                });
              }}
            />
          </div>
        ) : null}
        </div>
        </div>

        {src || (track.durationMs ?? 0) > 0 ? (
          <div className="preview-seek">
            {src && !joinOpen ? (
              <audio
                ref={audioRef}
                className="preview-audio-hidden"
                src={src}
                preload="auto"
                onPlay={() => {
                  if (joinOpenRef.current) {
                    audioRef.current?.pause();
                    return;
                  }
                  setPlaying(true);
                }}
                onPause={() => {
                  if (joinOpenRef.current) return;
                  setPlaying(false);
                  setCurrentTime(audioRef.current?.currentTime ?? 0);
                }}
                onLoadedMetadata={() => setDuration(audioRef.current?.duration ?? 0)}
                onDurationChange={() => setDuration(audioRef.current?.duration ?? 0)}
                onEnded={() => {
                  if (joinOpenRef.current) return;
                  setPlaying(false);
                  setCurrentTime(audioRef.current?.currentTime ?? 0);
                  if (next) onChange(next.id);
                }}
                onError={() => {
                  setLocalIssue("error");
                  setSrc(null);
                  if (filePath && hadStickSrc.current) stickLostRef.current?.();
                }}
              />
            ) : null}
            {joinOpen && next ? (
              <JoinDeck
                outgoingSrc={src ?? ""}
                outgoingName={track.name}
                outgoingId={track.id}
                outgoingUri={track.uri}
                outgoingPath={filePath}
                outgoingDurationMs={duration > 0 ? duration * 1000 : (track.durationMs ?? 0)}
                outgoingBpm={track.bpm || ""}
                outgoingBeats={fileBeats}
                outgoingPhrases={phrases}
                outgoingCues={track.cues}
                incomingId={next.id}
                incomingUri={next.uri}
                incomingName={next.name}
                incomingPath={trackFilePath(next)}
                incomingBpm={next.bpm || ""}
                incomingCues={next.cues}
                stickEpoch={stickEpoch}
                overlapMs={joinLengthMs}
                onOverlap={(ms) => rehearsal?.onOverlap(track.id, ms)}
                pitchPercent={pitchPercent(pitchPosition, pitchRange)}
                masterTempo={canMasterTempo && masterTempo}
                commandRef={joinCommand}
                onPlaying={setPlaying}
              />
            ) : (
            <WaveformDeck
              src={src ?? ""}
              deckName={track.name}
              currentTime={currentTime}
              duration={duration || (track.durationMs ?? 0) / 1000}
              playing={playing}
              mediaRef={audioRef}
              beats={draftGrid && referenceGrid?.length ? referenceGrid : fileBeats}
              bpm={track.bpm || ""}
              fallback={gridMissing}
              gridNote={gridMissing ? t("crates.player.gridMissing") : null}
              gridReadingNote={
                gridAnalyzing
                  ? t("crates.player.gridAnalyzing")
                  : gridReading && !gridMissing
                    ? formatGridReadingNote(indexWalk, {
                        reading: t("crates.player.gridReading"),
                        first: t("crates.player.gridReadingFirst"),
                        withPercent: (percent) =>
                          t("crates.player.gridReadingFirstPercent", { percent }),
                      })
                    : null
              }
              cues={track.cues ?? []}
              cueSession={track.id}
              quantize={quantize}
              onQuantize={setQuantize}
              showGrid={showGrid}
              onShowGrid={setShowGrid}
              light={light}
              pitchPosition={pitchPosition}
              pitchRange={pitchRange}
              masterTempo={masterTempo && canMasterTempo}
              canMasterTempo={canMasterTempo}
              pitchOpen={pitchOpen}
              onPitchOpen={onPitchOpen}
              onPitchPosition={setPitchPosition}
              onPitchRange={onPitchRange}
              onMasterTempo={onMasterTempo}
              phrases={phrases}
              phrasesReady={gridMissing || phrasesMissing || phrases !== null}
              phraseNote={phrasesMissing ? t("crates.player.phrasesMissing") : null}
              onShiftGrid={shiftGrid}
              onReplaceGrid={replaceGrid}
              onAnalyzeGrid={analyzeGrid}
              onUndoGrid={undoAnalyzedGrid}
              canUndoGrid={gridUndo !== undefined || draftGrid != null}
              canAnalyzeGrid={Boolean(src) && !gridAnalyzing && !gridReading}
              compareBeats={draftGrid}
              compareNote={gridCompare}
              onKeepGrid={keepAnalyzedGrid}
              canKeepGrid={Boolean(draftGrid?.length) && !gridAnalyzing}
              gridEditable={!draftGrid}
              notice={gridNotice ?? cueNotice}
              onMagicAll={applyMagicAll}
              magicBusy={magicBusy}
              onPause={() => {
                const audio = audioRef.current;
                if (audio) audio.pause();
                setPlaying(false);
              }}
              onSeek={(nextTime) => {
                const audio = audioRef.current;
                if (audio) audio.currentTime = nextTime;
                setCurrentTime(nextTime);
              }}
              onPlay={(nextTime) => {
                const audio = audioRef.current;
                if (audio) {
                  audio.currentTime = nextTime;
                  void audio.play().then(
                    () => setPlaying(true),
                    () => setPlaying(false),
                  );
                }
                setCurrentTime(nextTime);
              }}
              onCues={commitCues}
            />
            )}
            {!src && localIssue ? (
              <p className="player-fallback">
                {localIssue === "unsupported"
                  ? t("crates.player.unsupportedFormat")
                  : localIssue === "error"
                    ? t("crates.player.loadFailed")
                    : t("crates.player.pickStick")}
              </p>
            ) : null}
          </div>
        ) : embed ? (
          <iframe
            key={embed.src}
            title={t("crates.player.iframeTitle", { label: embed.label })}
            src={embed.src}
            width="100%"
            height={embed.height}
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            loading="eager"
          />
        ) : (
          <p className="player-fallback">
            {localIssue === "unsupported"
              ? t("crates.player.unsupportedFormat")
              : localIssue === "error"
                ? t("crates.player.loadFailed")
                : localIssue === "missing" && track.source === "rekordbox"
                  ? t("crates.player.pickStick")
                  : t("crates.player.noEmbed")}
            {track.externalUrl ? (
              <>
                {" "}
                <a href={track.externalUrl} target="_blank" rel="noreferrer">
                  {t("crates.player.openSource")}
                </a>
              </>
            ) : null}
          </p>
        )}
        {rehearsal && (inPerformance || inSet) ? (
          <div className="preview-rehearse">
            <div className="preview-join">
              {(
                [
                  ["before", prev, t("crates.player.joinBefore")],
                  ["now", track, t("crates.player.joinNow")],
                  ["after", next, t("crates.player.joinAfter")],
                ] as const
              ).map(([role, item, label]) => {
                const meta = item
                  ? [item.keyCamelot, item.bpm].filter(Boolean).join(" · ")
                  : "";
                return (
                  <div
                    key={role}
                    className={role === "now" ? "preview-join-card is-now" : "preview-join-card"}
                    aria-current={role === "now" ? "true" : undefined}
                  >
                    <button
                      type="button"
                      className="preview-join-main"
                      disabled={!item || role === "now"}
                      onClick={() => item && role !== "now" && onChange(item.id)}
                    >
                      <small>
                        {role === "now" || role === "after" ? (
                          <span className="preview-join-deck-no">{role === "now" ? "1" : "2"}</span>
                        ) : null}
                        {label}
                      </small>
                      <strong className="preview-join-title">
                        {item?.name || t("crates.player.rehearseEdge")}
                      </strong>
                      {item ? (
                        <span className="preview-join-facts">
                          {actions ? <TrackMarks id={item.id} actions={actions} /> : null}
                          {meta ? <em>{meta}</em> : null}
                          {role === "after" && nextJoin ? (
                            <b className={`mix-join harm-${nextJoin.relation}`}>{nextJoin.label}</b>
                          ) : null}
                        </span>
                      ) : null}
                    </button>
                    {item && actions ? (
                      <div className="preview-join-card-tools">
                        <TrackActions
                          fit
                          id={item.id}
                          name={item.name}
                          actions={actions}
                          open={joinMenuId === item.id}
                          onOpenChange={(next) => {
                            setJoinMenuId((current) => {
                              if (next) return item.id;
                              return current === item.id ? null : current;
                            });
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <div className="preview-plan">
              <label className="preview-plan-row">
                <span>{t("crates.player.planned")}</span>
                <select
                  className="preview-transition"
                  aria-label={t("crates.player.transition")}
                  title={transitionHint(t, track.transition ?? "unset")}
                  value={track.transition ?? "unset"}
                  onChange={(event) => {
                    const next = event.currentTarget.value as TransitionVerb;
                    if ((track.transition ?? "unset") === next) return;
                    rehearsal.onTransition(track.id, next);
                  }}
                >
                  {TRANSITIONS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {transitionLabel(t, item.id)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="preview-length">
                <span>{t("crates.player.length")}</span>
                <OverlapField
                  className="preview-overlap"
                  transition={track.transition}
                  overlapMs={track.overlapMs}
                  blendMs={blendMs}
                  durationMs={track.durationMs}
                  title={t("crates.player.overlapTitle")}
                  ariaLabel={t("crates.player.length")}
                  onCommit={(ms) => rehearsal.onOverlap(track.id, ms)}
                />
              </label>
              <label className="preview-note-field">
                <span>{t("builder.row.setNote")}</span>
                <input
                  className="preview-note"
                  type="text"
                  value={track.comment || ""}
                  placeholder={t("crates.player.notePlaceholder")}
                  title={t("builder.row.setNoteTip")}
                  onChange={(event) => rehearsal.onNote(track.id, event.currentTarget.value)}
                />
              </label>
            </div>
          </div>
        ) : null}
        </div>
        <div
          className="preview-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={t("crates.player.resize")}
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
        />
        <div
          className="preview-resize-y"
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("crates.player.resizeHeight")}
          onPointerDown={onResizeYStart}
          onPointerMove={onResizeYMove}
          onPointerUp={onResizeYEnd}
          onPointerCancel={onResizeYEnd}
        />
      </div>
    </aside>
  );
}

export function PreviewPlayer({
  tracks,
  currentId,
  onChange,
  onClose,
  blendMs = BLEND_MS,
  rehearsal,
  actions,
  onStickMediaLost,
  onCues,
  lightEpoch = 0,
}: Props) {
  const isClient = useIsClient();
  const stickEpoch = useStickMediaEpoch();
  const [place, setPlace] = useState<PlayerPlace | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  // Kept above the per-track dock so next/previous stay in Light.
  const [light, setLight] = useState(false);
  const [pitchRange, setPitchRange] = useState<PitchRange>(10);
  const [masterTempo, setMasterTempo] = useState(true);
  const [pitchOpen, setPitchOpen] = useState(true);
  const [seenLightEpoch, setSeenLightEpoch] = useState(lightEpoch);
  const playerOpen = Boolean(currentId);
  const [lightOpen, setLightOpen] = useState(playerOpen);
  if (lightEpoch !== seenLightEpoch) {
    setSeenLightEpoch(lightEpoch);
    setLight(true);
    setPitchOpen(false);
  }
  if (playerOpen !== lightOpen) {
    setLightOpen(playerOpen);
    if (!playerOpen) setLight(false);
  }
  const track = tracks.find((item) => item.id === currentId) ?? null;
  if (!isClient || !track) return null;

  return createPortal(
    <PreviewDock
      key={`${track.id}:${stickEpoch}`}
      track={track}
      tracks={tracks}
      stickEpoch={stickEpoch}
      place={place}
      width={width}
      height={height}
      blendMs={blendMs}
      onPlace={setPlace}
      onWidth={setWidth}
      onHeight={setHeight}
      onChange={onChange}
      onClose={onClose}
      onStickMediaLost={onStickMediaLost}
      rehearsal={rehearsal}
      actions={actions}
      onCues={onCues}
      light={light}
      onLight={(next) => {
        setLight(next);
        if (next) setPitchOpen(false);
      }}
      pitchRange={pitchRange}
      onPitchRange={setPitchRange}
      masterTempo={masterTempo}
      onMasterTempo={setMasterTempo}
      pitchOpen={pitchOpen}
      onPitchOpen={setPitchOpen}
    />,
    document.body,
  );
}
