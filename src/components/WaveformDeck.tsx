"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { BeatLoopRow } from "@/components/BeatLoopRow";
import { Tip } from "@/components/Hint";
import { PhraseOverview, PhrasePads, phraseBandsOf } from "@/components/PhraseMap";
import {
  beatLoopWindow,
  loopRegionBox,
  resizeBeatLoop,
  stepBeatLoop,
  wrapBeatLoop,
  type BeatLoop,
  type BeatLoopBars,
} from "@/lib/beat-loop";
import { useI18n } from "@/lib/i18n/react";
import {
  beatsFromBpm,
  snapCueTime,
  type AnlzBeat,
  type AnlzPhrase,
} from "@/lib/anlz-cues";
import { magicCues, magicToTrackCues, learnedPreset, type MagicPreset } from "@/lib/magic-cue";
import { getLearnedMagicRules, subscribeLearnedMagic } from "@/lib/magic-preset-store";
import {
  PHRASE_COLOR,
  PHRASE_KEY,
  ROLE_KEY,
  bandAt,
  barsRemaining,
} from "@/lib/phrase-map";
import {
  GRID_HOLD_DELAY_MS,
  GRID_HOLD_FIRST_MS,
  GRID_SLIDE_COARSE_MS,
  GRID_SLIDE_FINE_MS,
  cloneGrid,
  flagGrid,
  gridBpm,
  gridDragDeltaMs,
  gridsEqual,
  nextGridHoldDelay,
  scaleGridTempo,
  slideGrid,
  snapGrid,
} from "@/lib/beatgrid-edit";
import type { MessageKey } from "@/lib/i18n/core";
import { formatPitchPercent, nudgePitchPosition, parseBpmInput, pitchPercent, pitchRate, playedBpm, positionForPlayedBpm, togglePitchRange, type PitchRange } from "@/lib/pitch";
import { CUE_SLOT_COUNT, cueColor, cueLetter, type TrackCue } from "@/lib/set";
import { loadWaveformBands, readAudioSource } from "@/lib/waveform-load";
import {
  fitLead,
  trackLead,
  waveformLoudest,
  waveformWindow,
  zoomWindow,
  WAVE_ZOOM_MAX,
  WAVE_ZOOM_MIN,
  type WaveformBands,
} from "@/lib/waveform";

function cueTone(slot: number): CSSProperties {
  return { ["--cue-color"]: cueColor(slot) } as CSSProperties;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const secs = whole % 60;
  const minutes = Math.floor(whole / 60) % 60;
  const hours = Math.floor(whole / 3600);
  const clock = `${minutes}:${secs.toString().padStart(2, "0")}`;
  return hours > 0 ? `${hours}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}` : clock;
}

const canvasContext = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();

function prepareCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  let ctx = canvasContext.get(canvas);
  if (!ctx || ctx.canvas !== canvas) {
    ctx = canvas.getContext("2d") ?? undefined;
    if (!ctx) return null;
    canvasContext.set(canvas, ctx);
  }
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

const MAGIC_PASS_KEY: Record<MagicPreset["id"], MessageKey> = {
  mix: "crates.player.structure.pass.play",
  out: "crates.player.structure.pass.skip",
  custom: "crates.player.magic.learned",
};

const MAGIC_PASS_ARIA: Record<MagicPreset["id"], MessageKey> = {
  mix: "crates.player.magic.mixAria",
  out: "crates.player.magic.outAria",
  custom: "crates.player.magic.learnedAria",
};

/** Share of the deck given to the beat-grid lane. Cue flags sit just under it. */
const WAVE_LANE = 0.16;

function laneHeight(height: number, lane: boolean): number {
  return lane ? Math.round(height * WAVE_LANE) : 0;
}

function drawBands(
  canvas: HTMLCanvasElement,
  bands: WaveformBands | null,
  viewStart: number,
  viewSpan: number,
  lane: boolean,
) {
  const ctx = prepareCanvas(canvas);
  if (!ctx) return;
  const width = canvas.width;
  const height = canvas.height;
  const laneH = laneHeight(height, lane);
  if (laneH > 0) {
    ctx.fillStyle = "#0c0c0c";
    ctx.fillRect(0, 0, width, laneH);
    ctx.fillStyle = "rgba(255,255,255,0.1)";
    ctx.fillRect(0, laneH - 1, width, 1);
  }
  if (!bands || bands.low.length === 0) return;
  const count = bands.low.length;
  const gain = Math.min(3, 0.92 / waveformLoudest(bands));
  const from = viewStart * count;
  const covered = Math.max(viewSpan * count, 1 / width);
  const waveH = height - laneH;
  const mid = laneH + waveH / 2;
  const room = (waveH / 2) * 0.78;
  for (let x = 0; x < width; x += 1) {
    const start = Math.floor(from + (x / width) * covered);
    const end = Math.max(start + 1, Math.ceil(from + ((x + 1) / width) * covered));
    let low = 0;
    let body = 0;
    let high = 0;
    for (let index = Math.max(0, start); index < end && index < count; index += 1) {
      low = Math.max(low, bands.low[index] ?? 0);
      body = Math.max(body, bands.mid[index] ?? 0);
      high = Math.max(high, bands.high[index] ?? 0);
    }
    const lowH = Math.min(room, low * gain * room);
    const midH = Math.min(room, body * gain * room);
    const highH = Math.min(room, high * gain * room);
    ctx.fillStyle = "#f97316";
    ctx.fillRect(x, mid - lowH, 1, lowH * 2);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(x, mid - midH, 1, midH * 2);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.fillRect(x, mid - highH, 1, highH * 2);
  }
}

function drawBeatMarks(
  canvas: HTMLCanvasElement,
  beats: readonly AnlzBeat[],
  duration: number,
  viewStart: number,
  viewSpan: number,
  fromFile: boolean,
  lane: boolean,
  ghost = false,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !beats.length || duration <= 0) return;
  const width = canvas.width;
  const height = canvas.height;
  const laneH = laneHeight(height, lane);
  const durationMs = duration * 1000;
  const startMs = viewStart * durationMs;
  const endMs = (viewStart + viewSpan) * durationMs;
  const spanMs = Math.max(1, endMs - startMs);
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((beats[mid]?.timeMs ?? 0) < startMs) lo = mid + 1;
    else hi = mid;
  }
  const step = beats.length > 1 ? Math.abs((beats[1]?.timeMs ?? 0) - (beats[0]?.timeMs ?? 0)) : 500;
  const pixelsPerBeat = (step / spanMs) * width;
  ctx.save();
  for (let index = Math.max(0, lo - 1); index < beats.length; index += 1) {
    const beat = beats[index];
    if (!beat || beat.timeMs > endMs) break;
    const downbeat = beat.beat === 1;
    if (!downbeat && pixelsPerBeat < 6) continue;
    const x = ((beat.timeMs - startMs) / spanMs) * width;
    const waveTop = downbeat ? laneH : laneH + (height - laneH) * (fromFile ? 0.22 : 0.34);
    const waveBottom = height - (downbeat ? 2 : height * 0.08);
    ctx.setLineDash(ghost || !fromFile ? [2, 5] : []);
    ctx.strokeStyle = ghost
      ? downbeat
        ? "rgba(251,191,36,0.95)"
        : "rgba(251,191,36,0.55)"
      : downbeat
        ? fromFile
          ? "rgba(255,255,255,0.34)"
          : "rgba(190,190,190,0.24)"
        : fromFile
          ? "rgba(255,255,255,0.14)"
          : "rgba(190,190,190,0.1)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, waveTop);
    ctx.lineTo(x, waveBottom);
    ctx.stroke();
    if (laneH > 2) {
      ctx.setLineDash([]);
      if (downbeat) {
        ctx.fillStyle = ghost
          ? "rgba(251,191,36,0.95)"
          : fromFile
            ? "rgba(255,255,255,0.92)"
            : "rgba(210,210,210,0.5)";
        ctx.fillRect(x - 1, 1, 2, laneH - 3);
      } else {
        ctx.fillStyle = ghost
          ? "rgba(251,191,36,0.55)"
          : fromFile
            ? "rgba(255,255,255,0.55)"
            : "rgba(190,190,190,0.22)";
        ctx.fillRect(x - 0.5, laneH * 0.48, 1, laneH * 0.42);
      }
    }
  }
  ctx.restore();
}

function PitchBpmField({
  fileBpm,
  played,
  range,
  onPosition,
}: {
  fileBpm: number;
  played: number;
  range: PitchRange;
  onPosition: (position: number) => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [draftPlayed, setDraftPlayed] = useState(played);
  const cancelRef = useRef(false);
  if (played !== draftPlayed) {
    setDraftPlayed(played);
    if (draft !== null) setDraft(null);
  }

  function commit(raw: string) {
    const target = parseBpmInput(raw);
    setDraft(null);
    if (target == null || target === played) {
      if (inputRef.current) inputRef.current.value = played.toFixed(1);
      return;
    }
    const next = positionForPlayedBpm(fileBpm, target, range);
    if (next == null) {
      if (inputRef.current) inputRef.current.value = played.toFixed(1);
      return;
    }
    onPosition(next);
  }

  return (
    <input
      ref={inputRef}
      className="preview-pitch-bpm"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      aria-label={t("crates.player.pitchBpm")}
      value={draft ?? played.toFixed(1)}
      onFocus={(event) => {
        cancelRef.current = false;
        event.currentTarget.select();
      }}
      onChange={(event) => {
        setDraftPlayed(played);
        setDraft(event.currentTarget.value);
      }}
      onBlur={() => {
        if (cancelRef.current) {
          cancelRef.current = false;
          setDraft(null);
          return;
        }
        commit(inputRef.current?.value ?? "");
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit(inputRef.current?.value ?? "");
          inputRef.current?.blur();
          return;
        }
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        cancelRef.current = true;
        setDraft(null);
        inputRef.current?.blur();
      }}
    />
  );
}

function PitchColumn({
  bpm,
  position,
  range,
  masterTempo,
  canMasterTempo,
  onPosition,
  onRange,
  onMasterTempo,
}: {
  bpm: string;
  position: number;
  range: PitchRange;
  masterTempo: boolean;
  canMasterTempo: boolean;
  onPosition: (position: number) => void;
  onRange: (range: PitchRange) => void;
  onMasterTempo: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const percent = pitchPercent(position, range);
  const minPercent = -range;
  const played = playedBpm(Number(bpm), percent);
  const shifted = Math.round(percent * 10) !== 0;
  function reset() {
    onPosition(0);
  }
  function nudge(delta: number) {
    onPosition(nudgePitchPosition(position, range, delta));
  }
  return (
    <div className="preview-pitch" role="group" aria-label={t("crates.player.pitch")}>
      <button
        type="button"
        className={shifted ? "preview-pitch-read is-shifted" : "preview-pitch-read"}
        aria-label={t("crates.player.pitchReset")}
        onDoubleClick={reset}
      >
        {formatPitchPercent(percent)}
      </button>
      <div className="preview-pitch-slot">
        <i className="preview-pitch-zero" aria-hidden="true" />
        <input
          type="range"
          className="preview-pitch-fader"
          min={-range}
          max={range}
          step="any"
          value={percent}
          aria-label={t("crates.player.pitch")}
          aria-valuemin={minPercent}
          aria-valuemax={range}
          aria-valuenow={Math.round(percent * 10) / 10}
          aria-valuetext={formatPitchPercent(percent)}
          onChange={(event) => onPosition(Number(event.currentTarget.value) / range)}
          onDoubleClick={reset}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown" && event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            nudge(event.key === "ArrowUp" || event.key === "ArrowRight" ? 0.1 : -0.1);
          }}
        />
      </div>
      {played == null ? (
        <span className="preview-pitch-bpm" />
      ) : (
        <PitchBpmField fileBpm={Number(bpm)} played={played} range={range} onPosition={onPosition} />
      )}
      <div className="preview-pitch-switches">
        <Tip text={t("crates.player.pitchRangeTip")}>
          <button
            type="button"
            aria-label={t("crates.player.pitchRange", { range })}
            onClick={() => onRange(togglePitchRange(range))}
          >
            ±{range}
          </button>
        </Tip>
        <Tip text={t(masterTempo ? "crates.player.pitchMasterTip" : "crates.player.pitchMasterOff")}>
          <button
            type="button"
            aria-pressed={masterTempo}
            aria-label={t("crates.player.pitchMaster")}
            disabled={!canMasterTempo}
            onClick={() => onMasterTempo(!masterTempo)}
          >
            {t("crates.player.pitchMaster")}
          </button>
        </Tip>
      </div>
    </div>
  );
}

export function WaveformDeck({
  src,
  deckName,
  currentTime,
  duration,
  playing,
  mediaRef,
  beats,
  bpm,
  fallback,
  gridNote,
  gridReadingNote,
  cues,
  cueSession,
  quantize,
  onQuantize,
  showGrid,
  onShowGrid,
  light,
  pitchPosition,
  pitchRange,
  masterTempo,
  canMasterTempo,
  pitchOpen,
  onPitchOpen,
  onPitchPosition,
  onPitchRange,
  onMasterTempo,
  phrases,
  phrasesReady,
  phraseNote,
  onShiftGrid,
  onReplaceGrid,
  onAnalyzeGrid,
  onUndoGrid,
  canUndoGrid,
  canAnalyzeGrid,
  compareBeats = null,
  compareNote = null,
  onKeepGrid,
  canKeepGrid = false,
  gridEditable = true,
  onSeek,
  onPlay,
  onPause,
  onCues,
  onMagicAll,
  magicBusy = false,
  notice,
}: {
  src: string;
  deckName: string;
  currentTime: number;
  duration: number;
  playing: boolean;
  /** Live file playback. The playhead reads this while the track is running. */
  mediaRef: RefObject<HTMLAudioElement | null>;
  /** Rekordbox PQTZ times. Null when that grid is not loaded. */
  beats: readonly AnlzBeat[] | null;
  bpm: string;
  /** Faint BPM sketch only after the analysis file was checked and had no grid. */
  fallback: boolean;
  gridNote: string | null;
  /** Shown while this track's beatgrid read is still running, including in light mode. */
  gridReadingNote: string | null;
  cues: TrackCue[];
  cueSession: string;
  quantize: boolean;
  onQuantize: (on: boolean) => void;
  showGrid: boolean;
  onShowGrid: (on: boolean) => void;
  light: boolean;
  /** -1 slow, 0 center, 1 fast. The throw stays when the range changes. */
  pitchPosition: number;
  pitchRange: PitchRange;
  masterTempo: boolean;
  canMasterTempo: boolean;
  pitchOpen: boolean;
  onPitchOpen: (open: boolean) => void;
  onPitchPosition: (position: number) => void;
  onPitchRange: (range: PitchRange) => void;
  onMasterTempo: (on: boolean) => void;
  phrases: readonly AnlzPhrase[] | null;
  /** False while the phrase read for this track is still running. */
  phrasesReady: boolean;
  phraseNote: string | null;
  onShiftGrid: (deltaMs: number) => boolean;
  onReplaceGrid: (beats: AnlzBeat[]) => void;
  onAnalyzeGrid: () => void;
  onUndoGrid: () => void;
  canUndoGrid: boolean;
  canAnalyzeGrid: boolean;
  /** Auto grid drawn dashed over the Rekordbox grid. Null until Analyse has a result. */
  compareBeats?: readonly AnlzBeat[] | null;
  compareNote?: string | null;
  onKeepGrid?: () => void;
  canKeepGrid?: boolean;
  /** False while a preview is showing, so nudges do not write the stick. */
  gridEditable?: boolean;
  onSeek: (seconds: number) => void;
  onPlay: (seconds: number) => void;
  onPause: () => void;
  onCues: (cues: TrackCue[]) => void;
  onMagicAll?: (preset: MagicPreset) => void;
  magicBusy?: boolean;
  notice: string | null;
}) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cueRowRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const playheadRef = useRef<HTMLSpanElement>(null);
  const overviewHeadRef = useRef<HTMLSpanElement>(null);
  const phraseLeftRef = useRef<HTMLSpanElement>(null);
  const [bands, setBands] = useState<WaveformBands | null>(null);
  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStart] = useState(0);
  const [waveSrc, setWaveSrc] = useState(src);
  const [beatLoop, setBeatLoop] = useState<BeatLoop | null>(null);
  const [beatTrack, setBeatTrack] = useState(cueSession);
  if (src !== waveSrc) {
    setWaveSrc(src);
    setBands(null);
    setZoom(1);
    setViewStart(0);
    setBeatLoop(null);
  }
  if (cueSession !== beatTrack) {
    setBeatTrack(cueSession);
    setBeatLoop(null);
  }
  const [drag, setDrag] = useState<{ slot: number; timeMs: number } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [cueUndo, setCueUndo] = useState<TrackCue[] | null>(null);
  const [structureNote, setStructureNote] = useState<string | null>(null);
  const [magicOn, setMagicOn] = useState(true);
  const [magicPass, setMagicPass] = useState<MagicPreset["id"]>("mix");
  const [magicOffset, setMagicOffset] = useState(0);
  const [litSlots, setLitSlots] = useState<number[] | null>(null);
  const learnedRules = useSyncExternalStore(subscribeLearnedMagic, getLearnedMagicRules, getLearnedMagicRules);
  const litShow = useRef<number | null>(null);
  const litClear = useRef<number | null>(null);
  const [undoSession, setUndoSession] = useState(cueSession);
  const [gridOpen, setGridOpen] = useState(false);
  const [canResetGrid, setCanResetGrid] = useState(false);
  const [cuesOpen, setCuesOpen] = useState(false);
  const [cuesLight, setCuesLight] = useState(light);
  if (light !== cuesLight) {
    setCuesLight(light);
    if (light) setCuesOpen(false);
  }
  if (cueSession !== undoSession) {
    setUndoSession(cueSession);
    setCueUndo(null);
    setStructureNote(null);
    setMagicOn(true);
    setMagicPass("mix");
    setMagicOffset(0);
    setLitSlots(null);
    setGridOpen(false);
    setCanResetGrid(false);
  }
  const dragRef = useRef<{ slot: number; timeMs: number } | null>(null);
  const dragMoved = useRef(false);
  const playTimer = useRef<number | null>(null);
  const grabRef = useRef<{ x: number; time: number; playRatio: number; moved: boolean; grid: boolean; applied: number } | null>(null);
  const anchorRef = useRef<AnlzBeat[] | null>(null);
  const holdStart = useRef<number | null>(null);
  const holdTick = useRef<number | null>(null);
  const zoomRef = useRef(1);
  const viewRef = useRef(0);
  const padRef = useRef(0);
  const firstRef = useRef(0);
  const playingRef = useRef(playing);
  const holdRef = useRef(false);
  const gridRef = useRef<{ marks: readonly AnlzBeat[]; fromFile: boolean; quantize: boolean; editable: boolean }>({
    marks: [],
    fromFile: false,
    quantize: true,
    editable: true,
  });
  const drawRef = useRef<{ marks: readonly AnlzBeat[]; fromFile: boolean }>({ marks: [], fromFile: false });
  const compareRef = useRef<readonly AnlzBeat[]>([]);
  const span = duration > 0 ? duration : 0;
  const spanRef = useRef(span);
  const timeRef = useRef(currentTime);
  const beatLoopRef = useRef<BeatLoop | null>(null);
  const beatPendingRef = useRef<number | null>(null);
  const fromFile = Boolean(beats && beats.length > 0);
  const gridMarks = useMemo(() => (fromFile && beats ? beats : []), [fromFile, beats]);
  const phraseBands = useMemo(() => phraseBandsOf(phrases, gridMarks), [phrases, gridMarks]);
  const magicPreset = useMemo<MagicPreset>(() => {
    if (magicPass === "custom" && learnedRules?.length) return learnedPreset(learnedRules);
    if (magicPass === "out") return { id: "out", pass: "skip" };
    return { id: "mix", pass: "play" };
  }, [learnedRules, magicPass]);
  const overlay = useMemo(
    () => (magicOn ? magicCues(phrases, gridMarks, quantize, magicPreset, magicOffset) : []),
    [magicOn, phrases, gridMarks, quantize, magicPreset, magicOffset],
  );
  const overlayCues = useMemo(() => magicToTrackCues(overlay, (key) => t(key)), [overlay, t]);
  const overlayRef = useRef(overlayCues);
  const magicOnRef = useRef(magicOn);
  const phraseClockRef = useRef<(seconds: number) => string>(() => "");
  const phraseLeftText = useCallback(
    (seconds: number) => {
      const band = bandAt(phraseBands, seconds * 1000);
      if (!band) return "";
      return t("crates.player.phraseLeft", {
        section: t(ROLE_KEY[band.role]),
        bars: String(barsRemaining(band.endMs, seconds * 1000, gridMarks)),
      });
    },
    [phraseBands, gridMarks, t],
  );
  const drawn = useMemo(
    () => (fromFile && beats ? beats : fallback ? beatsFromBpm(Number.parseFloat(bpm), span * 1000) : []),
    [fromFile, beats, fallback, bpm, span],
  );
  useEffect(() => {
    spanRef.current = span;
    if (!playing) timeRef.current = currentTime;
    zoomRef.current = zoom;
    viewRef.current = viewStart;
    overlayRef.current = overlayCues;
    magicOnRef.current = magicOn;
    phraseClockRef.current = phraseLeftText;
    const lead = trackLead(drawn, bpm);
    padRef.current = span > 0 ? lead.pad / span : 0;
    firstRef.current = span > 0 ? lead.first / span : 0;
    gridRef.current = { marks: gridMarks, fromFile, quantize, editable: fromFile && gridEditable };
    drawRef.current = { marks: drawn, fromFile };
    compareRef.current = compareBeats ?? [];
  }, [span, currentTime, playing, zoom, viewStart, gridMarks, fromFile, quantize, drawn, bpm, gridEditable, compareBeats, overlayCues, phraseLeftText, magicOn]);

  useEffect(() => {
    if (!src) return;
    let cancel = false;
    void loadWaveformBands(src, () => readAudioSource(src)).then((next) => {
      if (!cancel) setBands(next?.bands ?? null);
    });
    return () => {
      cancel = true;
    };
  }, [src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const paint = () => {
      const win = waveformWindow(zoomRef.current, viewRef.current, padRef.current);
      const start = win.start;
      const spanView = win.span;
      const grid = !light;
      drawBands(canvas, bands, start, spanView, grid);
      if (grid && showGrid) {
        drawBeatMarks(canvas, drawRef.current.marks, spanRef.current, start, spanView, drawRef.current.fromFile, true);
        if (compareRef.current.length) {
          drawBeatMarks(canvas, compareRef.current, spanRef.current, start, spanView, false, true, true);
        }
      }
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [bands, zoom, viewStart, beats, bpm, duration, fallback, light, showGrid, compareBeats]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const rect = stage!.getBoundingClientRect();
      if (rect.width <= 0) return;
      const zoomNow = zoomRef.current;
      const factor = Math.exp(-event.deltaY * 0.0016);
      const pad = padRef.current;
      const shown = waveformWindow(zoomNow, viewRef.current, pad);
      let start = shown.start;
      const spanView = shown.span;
      let anchor = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      if (playingRef.current && spanRef.current > 0) {
        const play = timeRef.current / spanRef.current;
        start = Math.min(Math.max(-pad, play - spanView / 2), Math.max(-pad, 1 - spanView));
        anchor = 0.5;
      }
      const nextZoom = Math.min(WAVE_ZOOM_MAX, Math.max(WAVE_ZOOM_MIN, zoomNow * factor));
      const nextSpan = 1 / nextZoom;
      const anchorTime = start + anchor * spanView;
      const nextStart = nextZoom <= 1 ? 0 : fitLead(zoomWindow(start, spanView, anchor, nextSpan, -pad), nextSpan, anchorTime, -pad, firstRef.current);
      zoomRef.current = nextZoom;
      viewRef.current = nextStart;
      setZoom(nextZoom);
      setViewStart(nextStart);
    }
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [src]);

  const lead = trackLead(drawn, bpm);
  const padRatio = span > 0 ? lead.pad / span : 0;
  const firstRatio = span > 0 ? lead.first / span : 0;
  const pausedViewStart = playing ? -1 : viewStart;

  useLayoutEffect(() => {
    beatLoopRef.current = beatLoop;
    if (!beatLoop) beatPendingRef.current = null;
  }, [beatLoop]);

  useLayoutEffect(() => {
    anchorRef.current = null;
  }, [cueSession]);

  useLayoutEffect(() => {
    function paintClock(seconds: number) {
      const durationSpan = spanRef.current;
      const winNow = waveformWindow(zoomRef.current, viewRef.current, padRef.current);
      const left = durationSpan <= 0 ? 0 : ((seconds / durationSpan - winNow.start) / winNow.span) * 100;
      if (playheadRef.current) playheadRef.current.style.left = `${left}%`;
      if (elapsedRef.current) elapsedRef.current.textContent = formatTime(seconds);
      if (overviewHeadRef.current) {
        overviewHeadRef.current.style.left = durationSpan <= 0 ? "0%" : `${(seconds / durationSpan) * 100}%`;
      }
      if (phraseLeftRef.current) phraseLeftRef.current.textContent = phraseClockRef.current(seconds);
    }
    function follow(seconds: number) {
      if (holdRef.current || zoomRef.current <= 1 || spanRef.current <= 0) return;
      const play = seconds / spanRef.current;
      const windowSpan = 1 / zoomRef.current;
      const startNow = viewRef.current;
      const inside = play >= startNow + windowSpan * 0.12 && play <= startNow + windowSpan * 0.88;
      if (inside) return;
      const pad = padRef.current;
      const centered = Math.min(Math.max(-pad, play - windowSpan / 2), Math.max(-pad, 1 - windowSpan));
      const start = fitLead(centered, windowSpan, play, -pad, firstRef.current);
      if (Math.abs(start - startNow) < 0.0004) return;
      viewRef.current = start;
      setViewStart(start);
    }
    if (!playing) {
      timeRef.current = currentTime;
      paintClock(currentTime);
      follow(currentTime);
      return;
    }
    let frame = 0;
    let stopped = false;
    const tick = () => {
      if (stopped) return;
      const node = mediaRef.current;
      const loop = beatLoopRef.current;
      let time = node && Number.isFinite(node.currentTime) ? node.currentTime : timeRef.current;
      if (node && loop && !node.ended && Number.isFinite(node.currentTime)) {
        const pull = stepBeatLoop(node.currentTime * 1000, loop, beatPendingRef.current);
        if (pull.seekMs != null) node.currentTime = pull.seekMs / 1000;
        beatPendingRef.current = pull.pending;
        time = pull.fileMs / 1000;
      }
      timeRef.current = time;
      paintClock(time);
      follow(time);
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [playing, currentTime, zoom, span, padRatio, light, mediaRef, pausedViewStart]);

  const runCue = useCallback((cue: TrackCue) => {
    onPlay(cue.timeMs / 1000);
  }, [onPlay]);

  const storeCue = useCallback((slot: number) => {
    setStructureNote(null);
    if (spanRef.current <= 0) return;
    const timeMs = snapCueTime(Math.round(timeRef.current * 1000), gridRef.current.marks, gridRef.current.quantize);
    onCues([...cues, { slot, timeMs, name: cueLetter(slot) }]);
  }, [cues, onCues]);

  const stopHold = useCallback(() => {
    if (holdStart.current != null) window.clearTimeout(holdStart.current);
    if (holdTick.current != null) window.clearTimeout(holdTick.current);
    holdStart.current = null;
    holdTick.current = null;
  }, []);

  useEffect(() => {
    function typing(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      if (target.isContentEditable) return true;
      const tag = target.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (target instanceof HTMLInputElement) {
        const type = target.type;
        return type !== "button" && type !== "checkbox" && type !== "radio" && type !== "file";
      }
      return false;
    }
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.repeat) return;
      if (typing(event.target)) return;
      const raw = event.code.startsWith("Digit") ? event.code.slice(5) : event.code.startsWith("Numpad") ? event.code.slice(6) : "";
      const number = Number(raw);
      if (!raw || number < 1 || number > CUE_SLOT_COUNT) return;
      event.preventDefault();
      const slot = number - 1;
      const magicCue = overlayRef.current.find((cue) => cue.slot === slot);
      if (magicOnRef.current) {
        if (magicCue) runCue(magicCue);
        return;
      }
      const existing = cues.find((cue) => cue.slot === slot);
      if (existing) {
        runCue(existing);
        return;
      }
      storeCue(slot);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cues, runCue, storeCue]);
  useEffect(() => stopHold, [stopHold]);
  useEffect(() => {
    return () => {
      if (litShow.current != null) window.clearTimeout(litShow.current);
      if (litClear.current != null) window.clearTimeout(litClear.current);
    };
  }, []);

  const win = waveformWindow(zoom, viewStart, padRatio);
  const shown = drag ? cues.map((cue) => (cue.slot === drag.slot ? { ...cue, timeMs: drag.timeMs } : cue)) : cues;

  function timeAt(clientX: number): number {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || span <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const visible = waveformWindow(zoomRef.current, viewRef.current, padRef.current);
    return Math.min(span, Math.max(0, (visible.start + ratio * visible.span) * span));
  }

  function place(seconds: number): number {
    if (span <= 0) return 0;
    return ((seconds / span - win.start) / win.span) * 100;
  }

  function phraseBox(phrase: AnlzPhrase): { left: string; width: string } | null {
    if (span <= 0) return null;
    const start = phrase.timeMs / 1000 / span;
    const end = phrase.endMs / 1000 / span;
    const left = (start - win.start) / win.span;
    const right = (end - win.start) / win.span;
    if (right <= 0 || left >= 1) return null;
    const clamped = Math.max(0, left);
    return { left: `${clamped * 100}%`, width: `${(Math.min(1, right) - clamped) * 100}%` };
  }

  function changeZoom(factor: number) {
    const shown = waveformWindow(zoom, viewStart, padRatio);
    let start = shown.start;
    let anchor = 0.5;
    if (span > 0) {
      const play = timeRef.current / span;
      if (playing) {
        start = Math.min(Math.max(-padRatio, play - shown.span / 2), Math.max(-padRatio, 1 - shown.span));
      } else {
        const inside = play >= shown.start && play <= shown.start + shown.span;
        anchor = inside ? (play - shown.start) / shown.span : 0.5;
      }
    }
    const nextZoom = Math.min(WAVE_ZOOM_MAX, Math.max(WAVE_ZOOM_MIN, zoom * factor));
    const nextSpan = 1 / nextZoom;
    const anchorTime = start + anchor * shown.span;
    const nextStart = nextZoom <= 1 ? 0 : fitLead(zoomWindow(start, shown.span, anchor, nextSpan, -padRatio), nextSpan, anchorTime, -padRatio, firstRatio);
    zoomRef.current = nextZoom;
    viewRef.current = nextStart;
    setZoom(nextZoom);
    setViewStart(nextStart);
  }

  function forgetStructureNote() {
    if (structureNote) setStructureNote(null);
  }

  function rememberGrid() {
    const marks = gridRef.current.marks;
    if (anchorRef.current || !marks.length) return;
    anchorRef.current = cloneGrid(marks);
    setCanResetGrid(true);
  }

  function nudgeGrid(deltaMs: number) {
    if (!gridRef.current.editable) return;
    const marks = gridRef.current.marks;
    if (!slideGrid(marks, deltaMs)) return;
    rememberGrid();
    onShiftGrid(deltaMs);
  }

  function beginHold(deltaMs: number, event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || event.currentTarget.disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    stopHold();
    nudgeGrid(deltaMs);
    holdStart.current = window.setTimeout(() => {
      let holdDelay = GRID_HOLD_FIRST_MS;
      const fire = () => {
        nudgeGrid(deltaMs);
        holdTick.current = window.setTimeout(fire, holdDelay);
        holdDelay = nextGridHoldDelay(holdDelay);
      };
      fire();
    }, GRID_HOLD_DELAY_MS);
  }

  function setPad(slot: number) {
    const magicCue = overlayCues.find((cue) => cue.slot === slot);
    if (magicOn) {
      if (magicCue) {
        if (playTimer.current) window.clearTimeout(playTimer.current);
        playTimer.current = window.setTimeout(() => runCue(magicCue), 180);
      }
      return;
    }
    const existing = cues.find((cue) => cue.slot === slot);
    if (existing) {
      if (playTimer.current) window.clearTimeout(playTimer.current);
      playTimer.current = window.setTimeout(() => runCue(existing), 180);
      return;
    }
    storeCue(slot);
  }

  function applyFlag() {
    if (!gridRef.current.editable) return;
    const marks = gridRef.current.marks;
    const next = flagGrid(marks, timeRef.current * 1000);
    if (!next || gridsEqual(next, marks)) return;
    rememberGrid();
    onReplaceGrid(next);
  }

  function applySnap() {
    if (!gridRef.current.editable) return;
    const marks = gridRef.current.marks;
    const next = snapGrid(marks, timeRef.current * 1000);
    if (!next || !marks[0] || gridsEqual(next, marks)) return;
    rememberGrid();
    onShiftGrid(next[0].timeMs - marks[0].timeMs);
  }

  function applyTempo(factor: 0.5 | 2) {
    if (!gridRef.current.editable) return;
    const marks = gridRef.current.marks;
    const next = scaleGridTempo(marks, factor, timeRef.current * 1000);
    if (!next) return;
    rememberGrid();
    onReplaceGrid(next);
  }

  function resetGrid() {
    if (!gridRef.current.editable) {
      if (canUndoGrid) onUndoGrid();
      return;
    }
    const anchor = anchorRef.current;
    if (anchor) {
      anchorRef.current = null;
      setCanResetGrid(false);
      onReplaceGrid(cloneGrid(anchor));
      return;
    }
    if (canUndoGrid) onUndoGrid();
  }

  function rename(slot: number, name: string) {
    forgetStructureNote();
    onCues(cues.map((cue) => (cue.slot === slot ? { ...cue, name: name.slice(0, 24) } : cue)));
  }

  function remove(slot: number) {
    forgetStructureNote();
    onCues(cues.filter((cue) => cue.slot !== slot));
  }

  function revealStructure(slots: number[]) {
    if (litClear.current != null) window.clearTimeout(litClear.current);
    if (litShow.current != null) window.clearTimeout(litShow.current);
    setLitSlots(null);
    litShow.current = window.setTimeout(() => {
      litShow.current = null;
      setLitSlots(slots);
    }, 30);
    litClear.current = window.setTimeout(() => {
      litClear.current = null;
      setLitSlots(null);
    }, 1600);
    window.requestAnimationFrame(() => {
      const row = cueRowRef.current;
      const scroller = row?.closest(".preview-body");
      if (!row || !(scroller instanceof HTMLElement) || row.offsetParent === null) return;
      const rowBox = row.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      if (rowBox.bottom > box.bottom + 1) scroller.scrollTop += rowBox.bottom - box.bottom;
      else if (rowBox.top < box.top) scroller.scrollTop -= box.top - rowBox.top;
    });
  }

  function cycleMagic() {
    if (!phrasesReady) return;
    if (!phrases?.length) {
      if (!light && !phraseNote && !gridNote) setStructureNote(t("crates.player.structureMissing"));
      return;
    }
    if (!magicOn) {
      setMagicOn(true);
      setMagicPass("mix");
      revealStructure(magicCues(phrases, gridMarks, quantize, { id: "mix", pass: "play" }, magicOffset).map((cue) => cue.slot));
      setStructureNote(null);
      return;
    }
    if (magicPass === "mix") {
      setMagicPass("out");
      revealStructure(magicCues(phrases, gridMarks, quantize, { id: "out", pass: "skip" }, magicOffset).map((cue) => cue.slot));
      return;
    }
    if (magicPass === "out" && learnedRules?.length) {
      setMagicPass("custom");
      revealStructure(
        magicCues(phrases, gridMarks, quantize, learnedPreset(learnedRules), magicOffset).map((cue) => cue.slot),
      );
      return;
    }
    setMagicOn(false);
    setMagicPass("mix");
    setLitSlots(null);
  }

  function saveMagic() {
    if (!overlayCues.length) return;
    setCueUndo((undo) => undo ?? cues.map((cue) => ({ ...cue })));
    onCues(overlayCues);
    setStructureNote(null);
    revealStructure(overlayCues.map((cue) => cue.slot));
  }

  function undoStructure() {
    if (!cueUndo) return;
    onCues(cueUndo.map((cue) => ({ ...cue })));
    setCueUndo(null);
    setStructureNote(null);
  }

  function pickBeatLoop(bars: BeatLoopBars) {
    const current = beatLoopRef.current;
    if (current?.bars === bars) {
      const node = mediaRef.current;
      const here = Number.isFinite(timeRef.current) ? timeRef.current : 0;
      beatLoopRef.current = null;
      beatPendingRef.current = null;
      if (node && Number.isFinite(here)) node.currentTime = here;
      setBeatLoop(null);
      onSeek(here);
      return;
    }
    const percent = pitchPercent(pitchPosition, pitchRange);
    const played = playedBpm(Number(bpm), percent) ?? 0;
    const rate = pitchRate(percent);
    const grid = fromFile && beats ? beats : null;
    const seconds = Number.isFinite(timeRef.current) ? timeRef.current : 0;
    const clock = { beats: grid, playedBpm: played, playbackRate: rate };
    const next = current
      ? resizeBeatLoop(current, bars, clock)
      : beatLoopWindow({ playheadMs: seconds * 1000, bars, ...clock });
    if (!next) return;
    beatLoopRef.current = next;
    beatPendingRef.current = null;
    setBeatLoop(next);
    const wrapped = wrapBeatLoop(seconds * 1000, next);
    if (wrapped != null) onSeek(wrapped / 1000);
  }

  const playhead = place(currentTime);
  const loopBox =
    beatLoop && span > 0
      ? loopRegionBox(beatLoop, win.start * span * 1000, (win.start + win.span) * span * 1000)
      : null;
  const zoomLabel = zoom < 1.2 ? "1×" : `${Math.round(zoom)}×`;
  const editable = fromFile && gridEditable;
  const tempo = fromFile ? gridBpm(gridMarks) : null;
  const bpmText = tempo == null ? "—" : tempo.toFixed(1);
  return (
    <div className="preview-wave">
      <div className={["preview-wave-tools", gridOpen ? "is-grid-open" : ""].filter(Boolean).join(" ")}>
        {gridOpen ? null : (
        <>
        <div className="preview-clock preview-tool-group">
          <span ref={elapsedRef} className="preview-clock-now">{formatTime(currentTime)}</span>
          <span className="preview-clock-total">{formatTime(span)}</span>
          <span ref={phraseLeftRef} className="preview-phrase-left">
            {phraseLeftText(currentTime)}
          </span>
        </div>
        <div className="preview-tool-cluster">
          <div className="preview-tool-group preview-step">
            <Tip text={t("crates.player.zoomOut")} disabled={zoom <= WAVE_ZOOM_MIN}>
              <button type="button" aria-label={t("crates.player.zoomOut")} disabled={zoom <= WAVE_ZOOM_MIN} onClick={() => changeZoom(0.5)}>
                −
              </button>
            </Tip>
            <Tip text={t("crates.player.zoomReset")} disabled={zoom <= WAVE_ZOOM_MIN}>
              <button
                type="button"
                aria-label={t("crates.player.zoomReset")}
                disabled={zoom <= WAVE_ZOOM_MIN}
                onClick={() => {
                  zoomRef.current = 1;
                  viewRef.current = 0;
                  setZoom(1);
                  setViewStart(0);
                }}
              >
                {zoomLabel}
              </button>
            </Tip>
            <Tip text={t("crates.player.zoomIn")} disabled={zoom >= WAVE_ZOOM_MAX}>
              <button type="button" aria-label={t("crates.player.zoomIn")} disabled={zoom >= WAVE_ZOOM_MAX} onClick={() => changeZoom(2)}>
                +
              </button>
            </Tip>
          </div>
          <div className="preview-tool-group">
            <BeatLoopRow deck={deckName} active={beatLoop?.bars ?? null} onPick={pickBeatLoop} />
          </div>
          <div className="preview-tool-group">
            <Tip text={t("crates.player.quantize")}>
              <button type="button" aria-pressed={quantize} aria-label={t("crates.player.quantize")} onClick={() => onQuantize(!quantize)}>
                Q
              </button>
            </Tip>
            <Tip text={t("crates.player.magicTip")} disabled={!phrasesReady}>
              <button
                type="button"
                className={["preview-structure", magicOn ? "is-structure" : ""].filter(Boolean).join(" ")}
                aria-pressed={magicOn}
                aria-label={magicOn ? t(MAGIC_PASS_ARIA[magicPass]) : t("crates.player.magic")}
                disabled={!phrasesReady}
                onClick={cycleMagic}
              >
                {magicOn ? t(MAGIC_PASS_KEY[magicPass]) : t("crates.player.magic")}
              </button>
            </Tip>
            {magicOn ? (
              <>
                <Tip text={t("crates.player.magicOffsetTip")}>
                  <button
                    type="button"
                    aria-label={t("crates.player.magicOffsetEarlier")}
                    onClick={() => setMagicOffset((value) => value - 4)}
                  >
                    −4
                  </button>
                </Tip>
                <span className="preview-magic-offset" title={t("crates.player.magicOffsetTip")}>
                  {magicOffset > 0 ? `+${magicOffset}` : String(magicOffset)}
                </span>
                <Tip text={t("crates.player.magicOffsetTip")}>
                  <button
                    type="button"
                    aria-label={t("crates.player.magicOffsetLater")}
                    onClick={() => setMagicOffset((value) => value + 4)}
                  >
                    +4
                  </button>
                </Tip>
                <Tip text={t("crates.player.magicSaveTip")} disabled={!overlayCues.length}>
                  <button type="button" disabled={!overlayCues.length} onClick={saveMagic}>
                    {t("crates.player.magicSave")}
                  </button>
                </Tip>
                {onMagicAll ? (
                  <Tip text={t("crates.player.magicAllTip")} disabled={magicBusy || !overlayCues.length}>
                    <button type="button" disabled={magicBusy || !overlayCues.length} onClick={() => onMagicAll(magicPreset)}>
                      {t("crates.player.magicAll")}
                    </button>
                  </Tip>
                ) : null}
              </>
            ) : null}
            {cueUndo ? (
              <Tip text={t("crates.player.structureUndoTip")}>
                <button type="button" aria-label={t("crates.player.structureUndo")} onClick={undoStructure}>
                  {t("crates.player.structureUndo")}
                </button>
              </Tip>
            ) : null}
          </div>
        </div>
        <div className="preview-tool-group preview-tool-edge">
          <Tip text={t("crates.player.pitchToggle")}>
            <button
              type="button"
              aria-pressed={pitchOpen}
              aria-label={t("crates.player.pitch")}
              className={Math.round(pitchPercent(pitchPosition, pitchRange) * 10) !== 0 ? "is-shifted" : undefined}
              onClick={() => onPitchOpen(!pitchOpen)}
            >
              {pitchOpen || Math.round(pitchPercent(pitchPosition, pitchRange) * 10) === 0
                ? t("crates.player.pitch")
                : formatPitchPercent(pitchPercent(pitchPosition, pitchRange))}
            </button>
          </Tip>
          <Tip text={t("crates.player.gridPanelTip")}>
            <button
              type="button"
              aria-pressed={gridOpen}
              aria-label={t("crates.player.gridPanel")}
              onClick={() => {
                const next = !gridOpen;
                setGridOpen(next);
                if (next && !showGrid) onShowGrid(true);
              }}
            >
              {t("crates.player.gridPanel")}
            </button>
          </Tip>
          {light ? (
            <Tip className="preview-cues" text={t("crates.player.cuesTip")}>
              <button type="button" aria-pressed={cuesOpen} aria-label={t("crates.player.cues")} onClick={() => setCuesOpen((open) => !open)}>
                {t("crates.player.cues")}
              </button>
            </Tip>
          ) : null}
        </div>
        </>
        )}
        {gridOpen ? (
          <div className="preview-grid-editor" role="group" aria-label={t("crates.player.gridPanel")}>
            <div className="preview-tool-group preview-step preview-grid-nudge">
              {(
                [
                  ["«", -GRID_SLIDE_COARSE_MS, "crates.player.gridSlideCoarseEarlier"],
                  ["‹", -GRID_SLIDE_FINE_MS, "crates.player.gridSlideFineEarlier"],
                  ["›", GRID_SLIDE_FINE_MS, "crates.player.gridSlideFineLater"],
                  ["»", GRID_SLIDE_COARSE_MS, "crates.player.gridSlideCoarseLater"],
                ] as const
              ).map(([glyph, delta, key]) => (
                <Tip key={key} text={t(key)} disabled={!editable}>
                  <button
                    type="button"
                    aria-label={t(key)}
                    disabled={!editable}
                    onPointerDown={(event) => beginHold(delta, event)}
                    onPointerUp={stopHold}
                    onPointerCancel={stopHold}
                  >
                    {glyph}
                  </button>
                </Tip>
              ))}
            </div>
            {fromFile ? (
              <span className="preview-grid-bpm">{t("crates.player.gridBpm", { bpm: bpmText })}</span>
            ) : null}
            <div className="preview-tool-group">
              <Tip text={t("crates.player.gridAnalyzeTip")} disabled={!canAnalyzeGrid}>
                <button
                  type="button"
                  className="preview-grid-analyze"
                  aria-label={t("crates.player.gridAnalyze")}
                  disabled={!canAnalyzeGrid}
                  onClick={onAnalyzeGrid}
                >
                  {t("crates.player.gridAnalyze")}
                </button>
              </Tip>
              {canKeepGrid ? (
                <Tip text={t("crates.player.gridKeepTip")}>
                  <button
                    type="button"
                    className="preview-grid-analyze"
                    aria-label={t("crates.player.gridKeep")}
                    onClick={onKeepGrid}
                  >
                    {t("crates.player.gridKeep")}
                  </button>
                </Tip>
              ) : null}
            </div>
            <div className="preview-tool-group preview-step">
              <Tip text={t("crates.player.gridFlagTip")} disabled={!editable}>
                <button type="button" aria-label={t("crates.player.gridFlag")} disabled={!editable} onClick={applyFlag}>
                  ⚑
                </button>
              </Tip>
              <Tip text={t("crates.player.gridSnapTip")} disabled={!editable}>
                <button type="button" aria-label={t("crates.player.gridSnap")} disabled={!editable} onClick={applySnap}>
                  ↦
                </button>
              </Tip>
            </div>
            <div className="preview-tool-group preview-step">
              <Tip text={t("crates.player.gridHalfTip")} disabled={!editable}>
                <button type="button" className="preview-grid-tempo" aria-label={t("crates.player.gridHalf")} disabled={!editable} onClick={() => applyTempo(0.5)}>
                  ½
                </button>
              </Tip>
              <Tip text={t("crates.player.gridDoubleTip")} disabled={!editable}>
                <button type="button" className="preview-grid-tempo" aria-label={t("crates.player.gridDouble")} disabled={!editable} onClick={() => applyTempo(2)}>
                  2×
                </button>
              </Tip>
            </div>
            <div className="preview-tool-group">
              <Tip text={t("crates.player.gridResetTip")} disabled={!canResetGrid && !canUndoGrid}>
                <button type="button" aria-label={t("crates.player.gridReset")} disabled={!canResetGrid && !canUndoGrid} onClick={resetGrid}>
                  ↺
                </button>
              </Tip>
            </div>
            <div className="preview-tool-group preview-tool-edge">
              <Tip text={t("crates.player.gridPanelTip")}>
                <button
                  type="button"
                  aria-pressed={true}
                  aria-label={t("crates.player.gridPanel")}
                  onClick={() => setGridOpen(false)}
                >
                  {t("crates.player.gridPanel")}
                </button>
              </Tip>
            </div>
          </div>
        ) : null}
      </div>
      <div className={pitchOpen ? "preview-wave-stack is-pitch-open" : undefined}>
      <div className={["preview-wave-row", light ? "is-light" : ""].filter(Boolean).join(" ")}>
      <PhraseOverview
        bands={phraseBands}
        durationMs={span * 1000}
        playheadRef={overviewHeadRef}
        labeled={!light}
        onJump={(timeMs) => onPlay(timeMs / 1000)}
        onSeek={(timeMs) => onSeek(timeMs / 1000)}
      />
      <div
        ref={stageRef}
        className={["preview-wave-stage", zoom > 1 ? "is-zoomed" : "", light ? "is-light" : "", gridOpen ? "is-grid" : ""].filter(Boolean).join(" ")}
        style={{ "--wave-lane": light ? "0%" : `${WAVE_LANE * 100}%` } as CSSProperties}
        title={t("crates.player.zoomWheel")}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest(".preview-cue-mark")) return;
          holdRef.current = true;
          const visible = waveformWindow(zoomRef.current, viewRef.current, padRef.current);
          const playRatio = span > 0 && visible.span > 0 ? (timeRef.current / span - visible.start) / visible.span : 0.5;
          grabRef.current = {
            x: event.clientX,
            time: timeRef.current,
            playRatio,
            moved: false,
            grid: gridOpen && gridRef.current.editable,
            applied: 0,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const grab = grabRef.current;
          if (!grab || span <= 0) return;
          const dx = event.clientX - grab.x;
          if (Math.abs(dx) > 3 && !grab.moved) {
            grab.moved = true;
            if (!grab.grid) onPause();
          }
          if (!grab.moved) return;
          const rect = stageRef.current?.getBoundingClientRect();
          if (!rect || rect.width <= 0) return;
          if (grab.grid) {
            const visibleWindow = waveformWindow(zoomRef.current, viewRef.current, padRef.current);
            const visibleMs = visibleWindow.span * span * 1000;
            const total = Math.round(gridDragDeltaMs(dx, rect.width, visibleMs));
            const step = total - grab.applied;
            if (step !== 0 && onShiftGrid(step)) {
              if (grab.applied === 0) rememberGrid();
              grab.applied = total;
            }
            return;
          }
          const visibleWindow = waveformWindow(zoomRef.current, viewRef.current, padRef.current);
          const visible = visibleWindow.span * span;
          const nextTime = Math.min(span, Math.max(0, grab.time - (dx / rect.width) * visible));
          if (zoomRef.current > 1) {
            const pad = padRef.current;
            const start = nextTime / span - grab.playRatio * visibleWindow.span;
            const limit = Math.max(-pad, 1 - 1 / zoomRef.current);
            const clamped = Math.min(Math.max(-pad, start), limit);
            viewRef.current = clamped;
            setViewStart(clamped);
          }
          onSeek(nextTime);
        }}
        onPointerUp={(event) => {
          const grab = grabRef.current;
          grabRef.current = null;
          holdRef.current = false;
          if (!grab || grab.moved) return;
          onSeek(timeAt(event.clientX));
        }}
        onPointerCancel={() => {
          grabRef.current = null;
          holdRef.current = false;
        }}
      >
        <canvas ref={canvasRef} aria-label={t("crates.player.seek")} />
        {loopBox ? (
          <span
            className="preview-loop-region"
            data-start={loopBox.start ? "1" : "0"}
            data-end={loopBox.end ? "1" : "0"}
            style={{ left: `${loopBox.left * 100}%`, width: `${loopBox.width * 100}%` }}
            aria-hidden="true"
          />
        ) : null}
        {phrases?.map((phrase) => {
          const box = phraseBox(phrase);
          if (!box) return null;
          return (
            <i
              key={`zoom-${phrase.beat}`}
              className="preview-phrase"
              title={t(PHRASE_KEY[phrase.name])}
              style={{ ...box, background: PHRASE_COLOR[phrase.name] }}
              onPointerDown={(event) => {
                event.stopPropagation();
                onPlay(phrase.timeMs / 1000);
              }}
            />
          );
        })}
        <span ref={playheadRef} className="preview-playhead" style={{ left: `${playhead}%` }} />
        {overlayCues.map((cue) => {
          const x = place(cue.timeMs / 1000);
          if (x < -2 || x > 102) return null;
          return (
            <button
              key={`magic-${cue.slot}`}
              type="button"
              className={litSlots?.includes(cue.slot) ? "preview-cue-mark is-magic is-structure" : "preview-cue-mark is-magic"}
              style={{ left: `${x}%`, ...cueTone(cue.slot) }}
              title={cue.name}
              onPointerDown={(event) => {
                event.stopPropagation();
                onPlay(cue.timeMs / 1000);
              }}
            >
              <i />
              <em>
                <span>{cue.name}</span>
              </em>
            </button>
          );
        })}
        {magicOn ? null : shown.map((cue) => {
          const x = place(cue.timeMs / 1000);
          if (x < -2 || x > 102) return null;
          return (
          <button
            key={cue.slot}
            type="button"
            className={litSlots?.includes(cue.slot) ? "preview-cue-mark is-structure" : "preview-cue-mark"}
            style={{ left: `${x}%`, ...cueTone(cue.slot) }}
            title={cue.name || t("crates.player.cueName", { letter: cueLetter(cue.slot) })}
            onPointerDown={(event) => {
              event.stopPropagation();
              dragMoved.current = false;
              event.currentTarget.setPointerCapture(event.pointerId);
              if (light) return;
              const next = { slot: cue.slot, timeMs: cue.timeMs };
              dragRef.current = next;
              setDrag(next);
            }}
            onPointerMove={(event) => {
              if (light) return;
              const active = dragRef.current;
              if (!active || active.slot !== cue.slot) return;
              dragMoved.current = true;
              const next = { slot: cue.slot, timeMs: Math.round(timeAt(event.clientX) * 1000) };
              dragRef.current = next;
              setDrag(next);
            }}
            onPointerUp={(event) => {
              if (light) {
                onPlay(cue.timeMs / 1000);
                return;
              }
              const active = dragRef.current;
              if (!active || active.slot !== cue.slot) return;
              const timeMs = snapCueTime(Math.round(timeAt(event.clientX) * 1000), gridMarks, quantize);
              dragRef.current = null;
              setDrag(null);
              if (dragMoved.current) {
                forgetStructureNote();
                onCues(cues.map((item) => (item.slot === cue.slot ? { ...item, timeMs } : item)));
              }
              else onPlay(cue.timeMs / 1000);
            }}
          >
            <i />
            <em>
              <span>{cueLetter(cue.slot)}</span>
            </em>
          </button>
          );
        })}
      </div>
      <div className={["preview-cue-block", light && !cuesOpen ? "is-collapsed" : ""].filter(Boolean).join(" ")}>
      <PhrasePads bands={phraseBands} currentMs={currentTime * 1000} onJump={(timeMs) => onPlay(timeMs / 1000)} />
      <div ref={cueRowRef} className="preview-cue-row" role="group" aria-label={t("crates.player.cueName", { letter: "A–H" })}>
        {Array.from({ length: CUE_SLOT_COUNT }, (_, slot) => {
          const magicCue = overlayCues.find((item) => item.slot === slot);
          const cue = magicOn && magicCue ? magicCue : shown.find((item) => item.slot === slot);
          const letter = cueLetter(slot);
          const custom = cue && cue.name.trim() && cue.name.trim() !== letter ? cue.name.trim() : "";
          const when = cue ? formatTime(cue.timeMs / 1000) : "";
          const padLabel = !cue
            ? t("crates.player.cuePadSet", { letter })
            : t("crates.player.cuePadTime", { letter, time: when });
          return (
            <span
              key={slot}
              className={["preview-cue-pad", cue ? "is-set" : "", litSlots?.includes(slot) ? "is-structure" : ""].filter(Boolean).join(" ")}
              style={cue ? cueTone(slot) : undefined}
            >
              {editing === slot && cue ? (
                <input
                  value={cue.name}
                  placeholder={letter}
                  aria-label={t("crates.player.cueRename", { letter })}
                  autoFocus
                  onChange={(event) => rename(slot, event.currentTarget.value)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") setEditing(null);
                  }}
                />
              ) : (
                <Tip as="span" text={padLabel}>
                  <button
                    type="button"
                    className="preview-cue-jump"
                    aria-label={padLabel}
                    onClick={() => setPad(slot)}
                    onDoubleClick={() => {
                      if (!cue || magicOn) return;
                      if (playTimer.current) window.clearTimeout(playTimer.current);
                      setEditing(slot);
                    }}
                  >
                    {cue ? (
                      <span className="preview-cue-face">
                        <b>{magicOn && custom ? custom : letter}</b>
                        <small>{magicOn ? when : custom || when}</small>
                      </span>
                    ) : null}
                  </button>
                </Tip>
              )}
              {cue && !magicOn ? (
                <Tip as="span" text={t("crates.player.cueDelete", { letter })}>
                  <button
                    type="button"
                    className="preview-cue-x"
                    aria-label={t("crates.player.cueDelete", { letter })}
                    onClick={() => remove(slot)}
                  >
                    ×
                  </button>
                </Tip>
              ) : null}
            </span>
          );
        })}
      </div>
      </div>
      </div>
      {pitchOpen ? (
        <PitchColumn
          bpm={bpm}
          position={pitchPosition}
          range={pitchRange}
          masterTempo={masterTempo}
          canMasterTempo={canMasterTempo}
          onPosition={onPitchPosition}
          onRange={onPitchRange}
          onMasterTempo={onMasterTempo}
        />
      ) : null}
      </div>
      {gridOpen && compareNote ? <p className="preview-grid-compare">{compareNote}</p> : null}
      {structureNote ? <p className="preview-cue-note">{structureNote}</p> : null}
      {gridReadingNote ? <p className="preview-cue-note">{gridReadingNote}</p> : null}
      {gridNote ? <p className="preview-cue-note">{gridNote}</p> : null}
      {phraseNote ? <p className="preview-cue-note">{phraseNote}</p> : null}
      {notice ? <p className="preview-cue-note">{notice}</p> : null}
    </div>
  );
}
