"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { barJump, type AnlzBeat, type AnlzPhrase } from "@/lib/anlz-cues";
import { BeatLoopRow } from "@/components/BeatLoopRow";
import { Tip } from "@/components/Hint";
import { PhraseMeter } from "@/components/PhraseMap";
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
  barLock,
  cueStartMs,
  driftCorrection,
  equalPowerGains,
  expectedIncomingMs,
  gridSyncRate,
  joinElapsedWallMs,
  joinPlan,
  joinViewClock,
  JOIN_PLAYHEAD,
  JOIN_SEEK_MS,
  JOIN_ZOOM_MAX,
  mixBarsLeft,
  mixClock,
  mixOverlapMs,
  mixPlayheadMs,
  slipResumeMs,
  overlapFromEndDrag,
  pairedIncomingStartMs,
  phraseAlignedStartMs,
  phraseAt,
  phraseBarMs,
  quantizeSlipMs,
  resyncIncomingMs,
  sharedJoinView,
  slipStartMs,
  syncedIncomingRate,
  syncRate,
  incomingLoopHold,
  type JoinPlan,
} from "@/lib/join";
import { startJoinPlayback } from "@/lib/join-playback";
import { playedBpm } from "@/lib/pitch";
import { resolveTrackAudio } from "@/lib/stick-file";
import { isPlayableStickAudio } from "@/lib/stick-audio";
import {
  readRememberedBeatGrid,
  readRememberedHotCues,
  readRememberedPhrases,
  readStickBeatGridDetail,
  readStickHotCues,
  readStickPhrases,
  rekordboxTrackId,
} from "@/lib/stick-cues";
import { loadPersistedStickHandle } from "@/lib/stick-session";
import { savedVolumeHandle } from "@/lib/stick-volume-client";
import { loadWaveformBands, readAudioSource } from "@/lib/waveform-load";
import { WAVE_ZOOM_MIN, waveformLoudest, type WaveformBands } from "@/lib/waveform";
import { magicCues, magicToTrackCues } from "@/lib/magic-cue";
import { cueColor, cueLetter } from "@/lib/set";
import {
  PHRASE_COLOR,
  PHRASE_KEY,
  ROLE_COLOR,
  ROLE_KEY,
  collapsePhraseBands,
  phraseBoxStyle,
  phraseDisplayRole,
  phraseProgress,
} from "@/lib/phrase-map";

export type JoinHandle = {
  toggle: () => void;
  setPlaying: (playing: boolean) => void;
  cue: () => void;
  jumpBar: (direction: 1 | -1) => void;
};

type Props = {
  outgoingSrc: string;
  outgoingName: string;
  outgoingId: string;
  outgoingUri?: string;
  outgoingPath: string;
  outgoingDurationMs: number;
  outgoingBpm: string;
  outgoingBeats: readonly AnlzBeat[] | null;
  outgoingPhrases?: readonly AnlzPhrase[] | null;
  outgoingCues?: readonly { slot: number; timeMs: number }[];
  incomingId: string;
  incomingUri?: string;
  incomingName: string;
  incomingPath: string;
  incomingBpm: string;
  incomingCues?: readonly { slot: number; timeMs: number }[];
  stickEpoch: number;
  overlapMs: number;
  onOverlap: (ms: number) => void;
  pitchPercent: number;
  masterTempo: boolean;
  commandRef: RefObject<JoinHandle | null>;
  onPlaying: (playing: boolean) => void;
};

type Armed = {
  outStartMs: number;
  inStartMs: number;
  outRate: number;
  inRate: number;
  overlapMs: number;
  /** performance.now() when the outgoing file ended, while the join is still running. */
  endedAt: number | null;
  /** Frozen tail, so a pause during the overrun does not add the gap. */
  endedAgoMs: number;
};

type ZoomedView = { startMs: number; endMs: number };

/** PLL waits this long after a ±ms tweak so the seek can land. */
const OFFSET_HOLD_MS = 250;

type Gesture =
  | { kind: "edge"; x: number; overlap: number; width: number; span: number; moved: boolean }
  | { kind: "slip"; side: "out" | "in"; x: number; start: number; width: number; span: number; moved: boolean };

function holdPointer(event: ReactPointerEvent<HTMLCanvasElement>) {
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    /* move and up still arrive while the pointer stays over the wave */
  }
}

function releasePointer(event: ReactPointerEvent<HTMLCanvasElement>) {
  const node = event.currentTarget;
  try {
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId);
  } catch {
    /* already released */
  }
}

type JoinGraph = {
  ctx: AudioContext;
  outGain: GainNode;
  inGain: GainNode;
};

/** One graph per pair of elements. Strict mode runs the effect twice on the same nodes. */
const joinGraphs = new WeakMap<HTMLAudioElement, JoinGraph>();
let joinGraphEpoch = 0;

function attachJoinGraph(out: HTMLAudioElement, inn: HTMLAudioElement): JoinGraph | null {
  const existing = joinGraphs.get(out);
  if (existing && joinGraphs.get(inn) === existing) return existing;
  if (joinGraphs.has(out) || joinGraphs.has(inn)) return null;
  const ctx = new AudioContext();
  const outGain = ctx.createGain();
  const inGain = ctx.createGain();
  try {
    ctx.createMediaElementSource(out).connect(outGain).connect(ctx.destination);
    ctx.createMediaElementSource(inn).connect(inGain).connect(ctx.destination);
  } catch {
    void ctx.close();
    return null;
  }
  out.volume = 1;
  inn.volume = 1;
  const graph = { ctx, outGain, inGain };
  joinGraphs.set(out, graph);
  joinGraphs.set(inn, graph);
  return graph;
}

function fileBpm(value: string): number {
  const bpm = Number.parseFloat(value);
  return Number.isFinite(bpm) ? bpm : 0;
}

const canvasContext = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();

function prepare(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const cssWidth = canvas.clientWidth;
  const cssHeight = canvas.clientHeight;
  // A 0-size box must not be baked into the bitmap. That 1px buffer then
  // stretches over the strip and the orange/blue peaks never cover a pixel.
  if (cssWidth < 8 || cssHeight < 8) return null;
  const dpr = window.devicePixelRatio || 1;
  const width = Math.floor(cssWidth * dpr);
  const height = Math.floor(cssHeight * dpr);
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
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return ctx;
}

function drawBeats(
  ctx: CanvasRenderingContext2D,
  beats: readonly AnlzBeat[] | null,
  viewStartMs: number,
  viewEndMs: number,
  width: number,
  height: number,
  face: "top" | "bottom",
) {
  if (!beats?.length || !(viewEndMs > viewStartMs)) return;
  const span = viewEndMs - viewStartMs;
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((beats[mid]?.timeMs ?? 0) < viewStartMs) lo = mid + 1;
    else hi = mid;
  }
  const first = beats[0]?.timeMs ?? 0;
  const second = beats[1]?.timeMs ?? first + 500;
  const pixelsPerBeat = (Math.abs(second - first) / span) * width;
  const dpr = window.devicePixelRatio || 1;
  const tick = Math.max(1, dpr);
  for (let index = Math.max(0, lo - 1); index < beats.length; index += 1) {
    const beat = beats[index];
    if (!beat || beat.timeMs > viewEndMs) break;
    if (beat.timeMs < viewStartMs) continue;
    const downbeat = beat.beat === 1;
    if (!downbeat && pixelsPerBeat < 6) continue;
    const x = ((beat.timeMs - viewStartMs) / span) * width;
    if (downbeat) {
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.fillRect(x, 0, tick, height);
      ctx.fillStyle = "rgba(255,255,255,0.62)";
      if (face === "top") ctx.fillRect(x - dpr, 0, tick + 2 * dpr, 3 * dpr);
      else ctx.fillRect(x - dpr, height - 3 * dpr, tick + 2 * dpr, 3 * dpr);
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(x, 0, tick, height);
    }
  }
}

function downbeatXs(
  beats: readonly AnlzBeat[] | null,
  view: ZoomedView,
  width: number,
): number[] {
  if (!beats?.length || !(view.endMs > view.startMs) || !(width > 0)) return [];
  const span = view.endMs - view.startMs;
  const xs: number[] = [];
  for (const beat of beats) {
    if (beat.beat !== 1) continue;
    if (beat.timeMs < view.startMs || beat.timeMs > view.endMs) continue;
    xs.push(((beat.timeMs - view.startMs) / span) * width);
  }
  return xs;
}

function drawChain(
  canvas: HTMLCanvasElement,
  outBeats: readonly AnlzBeat[] | null,
  inBeats: readonly AnlzBeat[] | null,
  outView: ZoomedView,
  inView: ZoomedView,
) {
  const ctx = prepare(canvas);
  if (!ctx) return;
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const outXs = downbeatXs(outBeats, outView, width);
  const inXs = downbeatXs(inBeats, inView, width);
  if (!outXs.length || !inXs.length) return;
  for (const outX of outXs) {
    let best = inXs[0] ?? outX;
    let dist = Math.abs(best - outX);
    for (const inX of inXs) {
      const gap = Math.abs(inX - outX);
      if (gap < dist) {
        best = inX;
        dist = gap;
      }
    }
    const locked = dist <= Math.max(2, width * 0.008);
    ctx.strokeStyle = locked ? "rgba(239,68,68,0.88)" : "rgba(248,113,113,0.45)";
    ctx.lineWidth = locked ? Math.max(1.5, width / 400) : Math.max(1, width / 500);
    ctx.beginPath();
    ctx.moveTo(outX, 0);
    ctx.lineTo(best, height);
    ctx.stroke();
  }
}

function drawWindow(
  canvas: HTMLCanvasElement,
  bands: WaveformBands | null,
  durationMs: number,
  viewStartMs: number,
  viewEndMs: number,
  beats?: readonly AnlzBeat[] | null,
  face: "top" | "bottom" = "top",
) {
  const ctx = prepare(canvas);
  if (!ctx) return;
  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, width, height);
  const span = viewEndMs - viewStartMs;
  if (bands && bands.low.length > 0 && durationMs > 0 && span > 0) {
    const count = bands.low.length;
    const gain = Math.min(3, 0.92 / waveformLoudest(bands));
    const from = (viewStartMs / durationMs) * count;
    const covered = Math.max((span / durationMs) * count, 1 / width);
    const mid = height / 2;
    const room = (height / 2) * 0.78;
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
      if (lowH >= 0.5) {
        ctx.fillStyle = "#f97316";
        ctx.fillRect(x, mid - lowH, 1, Math.max(1, lowH * 2));
      }
      if (midH >= 0.5) {
        ctx.fillStyle = "#38bdf8";
        ctx.fillRect(x, mid - midH, 1, Math.max(1, midH * 2));
      }
      if (highH >= 0.5) {
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fillRect(x, mid - highH, 1, Math.max(1, highH * 2));
      }
    }
  }
  if (beats) drawBeats(ctx, beats, viewStartMs, viewEndMs, width, height, face);
}

function shadeStyle(startFraction: number, endFraction: number): CSSProperties | null {
  const start = Math.max(0, Math.min(1, startFraction));
  const end = Math.max(0, Math.min(1, endFraction));
  if (!(end > start) || !(end > JOIN_PLAYHEAD - 0.001)) return null;
  return { left: `${start * 100}%`, width: `${(end - start) * 100}%` };
}

function fractionOf(timeMs: number, view: ZoomedView): number {
  const span = view.endMs - view.startMs;
  if (!(span > 0)) return 0;
  return (timeMs - view.startMs) / span;
}

function placeOverlay(node: HTMLElement | null, left: number | null, width?: number) {
  if (!node) return;
  if (left == null) {
    node.style.display = "none";
    return;
  }
  node.style.display = "";
  node.style.left = `${left * 100}%`;
  if (width != null) node.style.width = `${Math.max(0, width) * 100}%`;
}

/** Unplayed audio sits at 0. Keep the plan start until something seeks. */
function fileMsOf(node: HTMLAudioElement | null, fallbackMs: number): number {
  if (!node || !Number.isFinite(node.currentTime)) return fallbackMs;
  const ms = node.currentTime * 1000;
  if (ms <= 0 && fallbackMs > JOIN_SEEK_MS) return fallbackMs;
  return ms;
}

function loopAtPlayhead(
  playheadMs: number,
  bars: number,
  beats: readonly AnlzBeat[] | null | undefined,
  heardBpm: number,
  playbackRate: number,
): BeatLoop | null {
  return beatLoopWindow({ playheadMs, bars, beats, playedBpm: heardBpm, playbackRate });
}

/** Keep audio inside the loop. Overshoot wraps; a playhead before the window jumps to the start. */
function seekNodeIntoLoop(
  node: HTMLAudioElement | null,
  loop: BeatLoop,
  onWrap?: (overshootMs: number) => void,
): void {
  if (!node) return;
  const pos = node.currentTime * 1000;
  if (Number.isFinite(pos) && pos >= loop.startMs && pos < loop.endMs) return;
  const wrapped = wrapBeatLoop(pos, loop);
  if (wrapped != null) {
    onWrap?.(pos - wrapped);
    node.currentTime = wrapped / 1000;
    return;
  }
  node.currentTime = loop.startMs / 1000;
}

function placeLoopRegion(
  node: HTMLElement | null,
  loop: { startMs: number; endMs: number } | null,
  view: ZoomedView,
) {
  if (!node) return;
  const box = loopRegionBox(loop, view.startMs, view.endMs);
  if (!box) {
    node.style.display = "none";
    return;
  }
  node.style.display = "";
  node.style.left = `${box.left * 100}%`;
  node.style.width = `${box.width * 100}%`;
  node.dataset.start = box.start ? "1" : "0";
  node.dataset.end = box.end ? "1" : "0";
}

function markStyle(startMs: number, durationMs: number): CSSProperties {
  const left = durationMs > 0 ? (startMs / durationMs) * 100 : 0;
  return { left: `${Math.min(100, Math.max(0, left))}%` };
}

function windowStyle(view: ZoomedView, durationMs: number): CSSProperties {
  const left = durationMs > 0 ? Math.max(0, view.startMs / durationMs) : 0;
  const right = durationMs > 0 ? Math.min(1, view.endMs / durationMs) : 0;
  return { left: `${left * 100}%`, width: `${Math.max(0.4, (right - left) * 100)}%` };
}

function cueTone(slot: number): CSSProperties {
  return { ["--cue-color"]: cueColor(slot) } as CSSProperties;
}

type JoinCueMark = { slot: number; timeMs: number; name?: string };

function WaveCues({
  cues,
  view,
  activeMs,
  onJump,
  label,
  tip,
  marksRef,
  magic = false,
}: {
  cues?: readonly JoinCueMark[];
  view: ZoomedView;
  activeMs: number | null;
  onJump: (timeMs: number) => void;
  label: (letter: string) => string;
  tip: string;
  marksRef: RefObject<Map<number, HTMLElement>>;
  magic?: boolean;
}) {
  const marks = (cues ?? [])
    .filter((cue) => Number.isFinite(cue.timeMs))
    .slice()
    .sort((a, b) => a.slot - b.slot);
  if (!marks.length) return null;
  const span = view.endMs - view.startMs;
  return (
    <>
      {marks.map((cue) => {
        const letter = cueLetter(cue.slot);
        const name = cue.name?.trim() || letter;
        const pressed = activeMs != null && Math.abs(activeMs - cue.timeMs) < 1;
        const left = span > 0 ? ((cue.timeMs - view.startMs) / span) * 100 : 0;
        const hidden = span > 0 && (cue.timeMs < view.startMs || cue.timeMs > view.endMs);
        return (
          <button
            key={`${magic ? "magic" : "hot"}-${cue.slot}`}
            type="button"
            className={magic ? "preview-cue-mark is-magic" : "preview-cue-mark"}
            aria-pressed={pressed}
            aria-label={magic ? name : label(letter)}
            title={magic ? `${name} · ${tip}` : tip}
            data-time-ms={String(cue.timeMs)}
            ref={(node) => {
              const held = marksRef.current;
              if (node) held.set(cue.slot, node);
              else held.delete(cue.slot);
            }}
            style={{ left: `${left}%`, display: hidden ? "none" : undefined, ...cueTone(cue.slot) }}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onJump(cue.timeMs);
            }}
          >
            <i />
            <em>
              <span>{magic ? name : letter}</span>
            </em>
          </button>
        );
      })}
    </>
  );
}

function placeWaveCues(marks: Map<number, HTMLElement>, view: ZoomedView) {
  for (const node of marks.values()) {
    const time = Number(node.dataset.timeMs);
    if (!Number.isFinite(time)) continue;
    const frac = fractionOf(time, view);
    if (frac < 0 || frac > 1) {
      node.style.display = "none";
    } else {
      node.style.display = "";
      node.style.left = `${frac * 100}%`;
    }
  }
}

type OverviewPaint = {
  bands: WaveformBands | null;
  durationMs: number;
  width: number;
  height: number;
  dpr: number;
};

type WindowPaint = {
  bands: WaveformBands | null;
  beats: readonly AnlzBeat[] | null | undefined;
  durationMs: number;
  startMs: number;
  endMs: number;
  face: "top" | "bottom";
  width: number;
  height: number;
  dpr: number;
};

function emptyWindowPaint(): WindowPaint {
  return {
    bands: null,
    beats: undefined,
    durationMs: Number.NaN,
    startMs: Number.NaN,
    endMs: Number.NaN,
    face: "top",
    width: 0,
    height: 0,
    dpr: 0,
  };
}

function paintJoinWindow(
  canvas: HTMLCanvasElement | null,
  bands: WaveformBands | null,
  durationMs: number,
  startMs: number,
  endMs: number,
  beats: readonly AnlzBeat[] | null | undefined,
  face: "top" | "bottom",
  last: WindowPaint,
) {
  if (!canvas) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (
    last.bands === bands &&
    last.beats === beats &&
    last.durationMs === durationMs &&
    last.startMs === startMs &&
    last.endMs === endMs &&
    last.face === face &&
    last.width === width &&
    last.height === height &&
    last.dpr === dpr
  ) {
    return;
  }
  last.bands = bands;
  last.beats = beats;
  last.durationMs = durationMs;
  last.startMs = startMs;
  last.endMs = endMs;
  last.face = face;
  last.width = width;
  last.height = height;
  last.dpr = dpr;
  drawWindow(canvas, bands, durationMs, startMs, endMs, beats, face);
}

function paintJoinOverview(
  canvas: HTMLCanvasElement | null,
  bands: WaveformBands | null,
  durationMs: number,
  last: OverviewPaint,
) {
  if (!canvas || !(durationMs > 0)) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (
    last.bands === bands &&
    last.durationMs === durationMs &&
    last.width === width &&
    last.height === height &&
    last.dpr === dpr
  ) {
    return;
  }
  last.bands = bands;
  last.durationMs = durationMs;
  last.width = width;
  last.height = height;
  last.dpr = dpr;
  drawWindow(canvas, bands, durationMs, 0, durationMs);
}

function OverviewCues({
  cues,
  durationMs,
  activeMs,
  onJump,
  label,
  tip,
  magic = false,
}: {
  cues?: readonly JoinCueMark[];
  durationMs: number;
  activeMs: number | null;
  onJump: (timeMs: number) => void;
  label: (letter: string) => string;
  tip: string;
  magic?: boolean;
}) {
  if (!(durationMs > 0)) return null;
  const marks = (cues ?? [])
    .filter((cue) => Number.isFinite(cue.timeMs))
    .slice()
    .sort((a, b) => a.slot - b.slot);
  if (!marks.length) return null;
  return (
    <>
      {marks.map((cue) => {
        const letter = cueLetter(cue.slot);
        const name = cue.name?.trim() || letter;
        const pressed = activeMs != null && Math.abs(activeMs - cue.timeMs) < 1;
        const ratio = Math.min(1, Math.max(0, cue.timeMs / durationMs));
        return (
          <button
            key={`${magic ? "magic" : "hot"}-${cue.slot}`}
            type="button"
            className={magic ? "preview-overview-cue is-pip is-magic" : "preview-overview-cue is-pip"}
            aria-pressed={pressed}
            aria-label={magic ? name : label(letter)}
            title={`${magic ? name : letter} · ${tip}`}
            style={{ ["--cue-ratio"]: String(ratio), ["--cue-color"]: cueColor(cue.slot) } as CSSProperties}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onJump(cue.timeMs);
            }}
          >
            <i />
            <em />
          </button>
        );
      })}
    </>
  );
}

async function loadStickGrid(
  id: string,
  uri: string | undefined,
  filePath: string,
): Promise<{ beats: AnlzBeat[] | null; phrases: AnlzPhrase[] | null }> {
  const pdbId = rekordboxTrackId({ id, uri }) ?? 0;
  let beats: AnlzBeat[] | null = await readRememberedBeatGrid(pdbId, filePath).catch(() => null);
  const root = savedVolumeHandle() ?? (await loadPersistedStickHandle().catch(() => null));
  if (!beats?.length && root) {
    const read = await readStickBeatGridDetail(root, pdbId, filePath).catch(() => null);
    if (read?.beats?.length) beats = read.beats;
  }
  let phrases: AnlzPhrase[] | null = null;
  if (beats?.length) {
    phrases = await readRememberedPhrases(pdbId, beats, filePath).catch(() => null);
    if (!phrases && root) {
      phrases = await readStickPhrases(root, pdbId, beats, filePath).catch(() => null);
    }
  }
  return { beats: beats?.length ? beats : null, phrases };
}

function JoinPhraseBands({
  phrases,
  beats,
  durationMs,
  prefix,
  label,
}: {
  phrases: readonly AnlzPhrase[] | null | undefined;
  beats: readonly AnlzBeat[] | null | undefined;
  durationMs: number;
  prefix: string;
  label: (role: ReturnType<typeof phraseDisplayRole>, bars: number) => string;
}) {
  return collapsePhraseBands(phrases, beats).map((band) => {
    const box = phraseBoxStyle(band.timeMs, band.endMs, durationMs);
    if (!box) return null;
    const title = label(band.role, band.bars);
    const wide = parseFloat(box.width) >= 8;
    return (
      <i
        key={`${prefix}-${band.timeMs}`}
        className="preview-phrase-band"
        title={title}
        style={{ ...box, background: ROLE_COLOR[band.role] }}
      >
        {wide ? <span>{title}</span> : null}
      </i>
    );
  });
}

export function JoinDeck({
  outgoingSrc,
  outgoingName,
  outgoingId,
  outgoingUri,
  outgoingPath,
  outgoingDurationMs,
  outgoingBpm,
  outgoingBeats,
  outgoingPhrases,
  outgoingCues,
  incomingId,
  incomingUri,
  incomingName,
  incomingPath,
  incomingBpm,
  incomingCues,
  stickEpoch,
  overlapMs,
  onOverlap,
  pitchPercent,
  masterTempo,
  commandRef,
  onPlaying,
}: Props) {
  const { t } = useI18n();
  const outRef = useRef<HTMLAudioElement | null>(null);
  const inRef = useRef<HTMLAudioElement | null>(null);
  const outCanvas = useRef<HTMLCanvasElement | null>(null);
  const inCanvas = useRef<HTMLCanvasElement | null>(null);
  const armed = useRef<Armed | null>(null);
  const graphRef = useRef<JoinGraph | null>(null);
  const planRef = useRef<JoinPlan | null>(null);
  const onPlayingRef = useRef(onPlaying);
  const muteOut = useRef(false);
  const muteIn = useRef(false);
  const readyIn = useRef(false);
  const syncing = useRef(false);
  const hearingRef = useRef(false);
  const pendingStart = useRef<symbol | null>(null);
  const loopRef = useRef(false);
  const outBeatRef = useRef<BeatLoop | null>(null);
  const inBeatRef = useRef<BeatLoop | null>(null);
  const outSlipRef = useRef(0);
  const outPendingRef = useRef<number | null>(null);
  const inPendingRef = useRef<number | null>(null);
  const inHoldRef = useRef<"loop" | null>(null);
  const outCueMarksRef = useRef(new Map<number, HTMLElement>());
  const inCueMarksRef = useRef(new Map<number, HTMLElement>());
  const outMagicMarksRef = useRef(new Map<number, HTMLElement>());
  const inMagicMarksRef = useRef(new Map<number, HTMLElement>());
  const outOverviewPaint = useRef<OverviewPaint>({
    bands: null,
    durationMs: Number.NaN,
    width: 0,
    height: 0,
    dpr: 0,
  });
  const inOverviewPaint = useRef<OverviewPaint>({
    bands: null,
    durationMs: Number.NaN,
    width: 0,
    height: 0,
    dpr: 0,
  });
  const outWindowPaint = useRef<WindowPaint>(emptyWindowPaint());
  const inWindowPaint = useRef<WindowPaint>(emptyWindowPaint());
  const crossRef = useRef(0);
  const zoomRef = useRef(1);
  const gesture = useRef<Gesture | null>(null);
  const outOverview = useRef<HTMLCanvasElement | null>(null);
  const inOverview = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const outShadeRef = useRef<HTMLSpanElement | null>(null);
  const inShadeRef = useRef<HTMLSpanElement | null>(null);
  const outLoopRef = useRef<HTMLSpanElement | null>(null);
  const inLoopRef = useRef<HTMLSpanElement | null>(null);
  const outEndRef = useRef<HTMLSpanElement | null>(null);
  const outMarkRef = useRef<HTMLSpanElement | null>(null);
  const inMarkRef = useRef<HTMLSpanElement | null>(null);
  const outWindowRef = useRef<HTMLSpanElement | null>(null);
  const inWindowRef = useRef<HTMLSpanElement | null>(null);
  const outWaveRef = useRef<HTMLDivElement | null>(null);
  const inWaveRef = useRef<HTMLDivElement | null>(null);
  const chainCanvas = useRef<HTMLCanvasElement | null>(null);
  const barsRef = useRef<HTMLSpanElement | null>(null);
  const phraseRef = useRef<HTMLSpanElement | null>(null);
  const meterOutRef = useRef<HTMLElement | null>(null);
  const meterInRef = useRef<HTMLElement | null>(null);
  const crossInputRef = useRef<HTMLInputElement | null>(null);
  const crossHeld = useRef(false);
  const outBeatsRef = useRef(outgoingBeats);
  const inBeatsRef = useRef<readonly AnlzBeat[] | null>(null);
  const outPhrasesRef = useRef(outgoingPhrases ?? null);
  const inPhrasesRef = useRef<readonly AnlzPhrase[] | null>(null);
  const wallOverlapRef = useRef(0);
  const heardRef = useRef(0);
  const offsetHoldUntil = useRef(0);
  const outPlayedRef = useRef<number | null>(null);
  const tRef = useRef(t);
  const [incomingSrc, setIncomingSrc] = useState<string | null>(null);
  const [incomingIssue, setIncomingIssue] = useState(false);
  const [joinPlayFailed, setJoinPlayFailed] = useState(false);
  const [joinMixFailed, setJoinMixFailed] = useState(false);
  const [outWaveFailed, setOutWaveFailed] = useState(false);
  const [inWaveFailed, setInWaveFailed] = useState(false);
  const [incomingBeats, setIncomingBeats] = useState<AnlzBeat[] | null>(null);
  const [incomingPhrases, setIncomingPhrases] = useState<AnlzPhrase[] | null>(null);
  const [localOutBeats, setLocalOutBeats] = useState<AnlzBeat[] | null>(null);
  const [localOutPhrases, setLocalOutPhrases] = useState<AnlzPhrase[] | null>(null);
  const outGrid = outgoingBeats?.length ? outgoingBeats : localOutBeats;
  const outPhraseList = outgoingPhrases?.length ? outgoingPhrases : localOutPhrases;
  const [outBands, setOutBands] = useState<WaveformBands | null>(null);
  const [inBands, setInBands] = useState<WaveformBands | null>(null);
  const [sync, setSync] = useState(true);
  const [loop, setLoop] = useState(false);
  const [outBeat, setOutBeat] = useState<BeatLoop | null>(null);
  const [inBeat, setInBeat] = useState<BeatLoop | null>(null);
  const [outBeatTrack, setOutBeatTrack] = useState(outgoingId);
  if (outBeatTrack !== outgoingId) {
    setOutBeatTrack(outgoingId);
    setOutBeat(null);
  }
  const [inCueMs, setInCueMs] = useState<number | null>(null);
  const [outCueMs, setOutCueMs] = useState<number | null>(null);
  const [inFree, setInFree] = useState(false);
  const [incomingOffsetMs, setIncomingOffsetMs] = useState(0);
  const [cross, setCross] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [cueTrack, setCueTrack] = useState(incomingId);
  if (cueTrack !== incomingId) {
    setCueTrack(incomingId);
    setInCueMs(null);
    setOutCueMs(null);
    setInFree(false);
    setIncomingOffsetMs(0);
    setZoom(1);
    setLoop(false);
    setInBeat(null);
  }
  const [outMuted, setOutMuted] = useState(false);
  const [inMuted, setInMuted] = useState(false);
  const [incomingDurationMs, setIncomingDurationMs] = useState(0);
  const [stickInCues, setStickInCues] = useState<readonly { slot: number; timeMs: number }[] | null>(null);
  const [stickOutCues, setStickOutCues] = useState<readonly { slot: number; timeMs: number }[] | null>(null);

  const outBpm = fileBpm(outgoingBpm);
  const inBpm = fileBpm(incomingBpm);
  const canSync =
    syncRate(outBpm, pitchPercent, inBpm) != null ||
    gridSyncRate(outGrid, incomingBeats, 0, 0, outBpm, inBpm, pitchPercent) != null;
  const shownInCues = incomingCues?.length ? incomingCues : (stickInCues ?? undefined);
  const shownOutCues = outgoingCues?.length ? outgoingCues : (stickOutCues ?? undefined);
  const magicOutCues = magicToTrackCues(
    magicCues(outPhraseList, outGrid, true, { id: "mix", pass: "play" }),
    (key) => t(key),
  );
  const magicInCues = magicToTrackCues(
    magicCues(incomingPhrases, incomingBeats, true, { id: "mix", pass: "play" }),
    (key) => t(key),
  );
  const chosenIn = inCueMs ?? cueStartMs(shownInCues);
  const plan = joinPlan({
    outgoingDurationMs,
    overlapMs,
    incomingCueMs: chosenIn,
    outgoingAnchorMs: outCueMs,
    outgoingBpm: outBpm,
    incomingBpm: inBpm,
    pitchPercent,
    sync: sync && canSync,
    incomingLocked: inFree,
    incomingOffsetMs,
    outgoingBeats: outGrid,
    incomingBeats,
    outgoingPhrases: outPhraseList,
    incomingPhrases,
  });
  const heardMs = Math.max(0, plan.outViewEndMs - plan.outStartMs);
  const wallOverlap = plan.outRate > 0 ? heardMs / plan.outRate : heardMs;
  const outView = sharedJoinView(plan.outStartMs, plan.outRate, wallOverlap, zoom);
  const inView = sharedJoinView(plan.inStartMs, plan.inRate, wallOverlap, zoom);
  const outSpan = outView.endMs - outView.startMs;
  const inSpan = inView.endMs - inView.startMs;
  const outEndFraction = outSpan > 0 ? (plan.outStartMs + heardMs - outView.startMs) / outSpan : 1;
  const inEndFraction = inSpan > 0 ? (plan.inStartMs + wallOverlap * plan.inRate - inView.startMs) / inSpan : 1;
  const outBandsRef = useRef(outBands);
  const inBandsRef = useRef(inBands);
  const viewRef = useRef({ out: outView, inn: inView });
  const headMsRef = useRef({ out: plan.outStartMs, inn: plan.inStartMs });
  useEffect(() => {
    loopRef.current = loop;
  }, [loop]);

  useEffect(() => {
    outBeatRef.current = outBeat;
    inBeatRef.current = inBeat;
  }, [outBeat, inBeat]);

  useEffect(() => {
    outSlipRef.current = 0;
    outPendingRef.current = null;
  }, [outgoingId]);

  useEffect(() => {
    inHoldRef.current = null;
    inPendingRef.current = null;
  }, [incomingId]);

  useEffect(() => {
    onPlayingRef.current = onPlaying;
    muteOut.current = outMuted;
    muteIn.current = inMuted;
    planRef.current = plan;
    syncing.current = sync && canSync;
    crossRef.current = cross;
    zoomRef.current = zoom;
    outBandsRef.current = outBands;
    inBandsRef.current = inBands;
    outBeatsRef.current = outGrid;
    inBeatsRef.current = incomingBeats;
    outPhrasesRef.current = outPhraseList ?? null;
    inPhrasesRef.current = incomingPhrases;
    wallOverlapRef.current = wallOverlap;
    heardRef.current = heardMs;
    const running = armed.current;
    if (running) running.overlapMs = mixOverlapMs(heardMs, overlapMs);
    outPlayedRef.current = playedBpm(outBpm, pitchPercent);
    tRef.current = t;
  });

  useEffect(() => {
    const out = outRef.current;
    const inn = inRef.current;
    if (!out || !inn) return;
    const graph = attachJoinGraph(out, inn);
    const epoch = ++joinGraphEpoch;
    graphRef.current = graph;
    if (graph) setJoinMixFailed(false);
    else if (!joinGraphs.has(out) && !joinGraphs.has(inn)) setJoinMixFailed(true);
    return () => {
      graphRef.current = null;
      window.setTimeout(() => {
        if (epoch !== joinGraphEpoch || !graph) return;
        void graph.ctx.close();
        joinGraphs.delete(out);
        joinGraphs.delete(inn);
      }, 0);
    };
  }, []);

  useEffect(() => {
    const out = outRef.current;
    if (!out) return;
    if (!outgoingSrc) {
      out.pause();
      out.removeAttribute("src");
      out.load();
      return;
    }
    out.src = outgoingSrc;
    out.load();
  }, [outgoingSrc]);

  useEffect(() => {
    function onStickWillEject() {
      readyIn.current = false;
      pendingStart.current = null;
      armed.current = null;
      hearingRef.current = false;
      onPlayingRef.current(false);
      for (const node of [outRef.current, inRef.current]) {
        if (!node) continue;
        node.pause();
        node.removeAttribute("src");
        node.load();
      }
      setIncomingSrc(null);
    }
    window.addEventListener("setbuilder-stick-will-eject", onStickWillEject);
    return () => window.removeEventListener("setbuilder-stick-will-eject", onStickWillEject);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    void (async () => {
      try {
        const resolved = await resolveTrackAudio(incomingPath);
        if (cancelled) return;
        if (!resolved) {
          setIncomingIssue(true);
          setIncomingSrc(null);
          return;
        }
        const path = resolved.relativePath || resolved.file.name || incomingPath;
        if (!isPlayableStickAudio(path) && !isPlayableStickAudio(resolved.file.name)) {
          setIncomingIssue(true);
          setIncomingSrc(null);
          return;
        }
        objectUrl = URL.createObjectURL(resolved.file);
        setIncomingIssue(false);
        setIncomingSrc(objectUrl);
      } catch {
        if (!cancelled) setIncomingIssue(true);
      }
    })();
    return () => {
      cancelled = true;
      // Do not replay the old neighbor while resolveTrackAudio is pending.
      readyIn.current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [incomingPath, stickEpoch]);

  useEffect(() => {
    const inn = inRef.current;
    if (!inn || !incomingSrc) return;
    inn.src = incomingSrc;
    inn.load();
    readyIn.current = true;
  }, [incomingSrc]);

  useEffect(() => {
    let cancel = false;
    void loadStickGrid(incomingId, incomingUri, incomingPath).then(({ beats, phrases }) => {
      if (cancel) return;
      setIncomingBeats(beats);
      setIncomingPhrases(phrases);
    });
    return () => {
      cancel = true;
    };
  }, [incomingId, incomingUri, incomingPath, stickEpoch]);

  useEffect(() => {
    if (outgoingBeats?.length) return;
    let cancel = false;
    void loadStickGrid(outgoingId, outgoingUri, outgoingPath).then(({ beats, phrases }) => {
      if (cancel) return;
      setLocalOutBeats(beats);
      setLocalOutPhrases(phrases);
    });
    return () => {
      cancel = true;
    };
  }, [outgoingBeats, outgoingId, outgoingUri, outgoingPath, stickEpoch]);

  useEffect(() => {
    if (incomingCues?.length) return;
    let cancel = false;
    const pdbId = rekordboxTrackId({ id: incomingId, uri: incomingUri }) ?? 0;
    void (async () => {
      try {
        const volume = savedVolumeHandle();
        let found: Awaited<ReturnType<typeof readStickHotCues>> = null;
        if (volume) found = await readStickHotCues(volume, pdbId, incomingPath).catch(() => null);
        if (!found?.length) {
          const persisted = await loadPersistedStickHandle().catch(() => null);
          if (persisted && persisted !== volume) {
            found = await readStickHotCues(persisted, pdbId, incomingPath).catch(() => null);
          }
        }
        if (!found?.length) found = await readRememberedHotCues(pdbId, incomingPath).catch(() => null);
        if (!cancel) setStickInCues(found ?? []);
      } catch {
        if (!cancel) setStickInCues([]);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [incomingCues, incomingId, incomingUri, incomingPath, stickEpoch]);

  useEffect(() => {
    if (outgoingCues?.length) return;
    let cancel = false;
    const pdbId = rekordboxTrackId({ id: outgoingId, uri: outgoingUri }) ?? 0;
    void (async () => {
      try {
        const volume = savedVolumeHandle();
        let found: Awaited<ReturnType<typeof readStickHotCues>> = null;
        if (volume) found = await readStickHotCues(volume, pdbId, outgoingPath).catch(() => null);
        if (!found?.length) {
          const persisted = await loadPersistedStickHandle().catch(() => null);
          if (persisted && persisted !== volume) {
            found = await readStickHotCues(persisted, pdbId, outgoingPath).catch(() => null);
          }
        }
        if (!found?.length) found = await readRememberedHotCues(pdbId, outgoingPath).catch(() => null);
        if (!cancel) setStickOutCues(found ?? []);
      } catch {
        if (!cancel) setStickOutCues([]);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [outgoingCues, outgoingId, outgoingUri, outgoingPath, stickEpoch]);

  useEffect(() => {
    const audio = outRef.current;
    const inn = inRef.current;
    if (audio) {
      audio.playbackRate = plan.outRate;
      if ("preservesPitch" in audio) audio.preservesPitch = masterTempo;
    }
    if (inn && !armed.current) {
      inn.playbackRate = plan.inRate;
      if ("preservesPitch" in inn) inn.preservesPitch = masterTempo;
    }
  }, [plan.outRate, plan.inRate, masterTempo]);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const out = outRef.current;
      const inn = inRef.current;
      const running = armed.current;
      const current = planRef.current;
      const wall = wallOverlapRef.current;
      const zoomNow = zoomRef.current;
      let nowOut = current?.outStartMs ?? 0;
      let nowIn = current?.inStartMs ?? 0;
      if (out && inn && running) {
        const ended = Boolean(out.ended);
        if (hearingRef.current && ended) {
          if (running.endedAt == null) running.endedAt = performance.now();
          running.endedAgoMs = performance.now() - running.endedAt;
        } else if (!ended) {
          running.endedAt = null;
          running.endedAgoMs = 0;
        }
        const outPull = stepBeatLoop(out.currentTime * 1000, outBeatRef.current, outPendingRef.current);
        if (outPull.seekMs != null) {
          out.currentTime = outPull.seekMs / 1000;
          if (ended && hearingRef.current && out.paused) void out.play();
          running.endedAt = null;
          running.endedAgoMs = 0;
        }
        outSlipRef.current += outPull.slipMs;
        outPendingRef.current = outPull.pending;
        const inPull = stepBeatLoop(inn.currentTime * 1000, inBeatRef.current, inPendingRef.current);
        if (inPull.seekMs != null) {
          inn.currentTime = inPull.seekMs / 1000;
          if (inn.ended && hearingRef.current && inn.paused) void inn.play();
        }
        inPendingRef.current = inPull.pending;
        const inFileMs = inPull.fileMs;
        inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
        const outFileMs = outPull.fileMs;
        const outClock = mixPlayheadMs(outFileMs, outSlipRef.current);
        const loopedOut = outPull.seekMs != null;
        const elapsed = joinElapsedWallMs({
          outgoingNowMs: outClock,
          outStartMs: running.outStartMs,
          outRate: running.outRate,
          outgoingDurationMs: Number.isFinite(out.duration) ? out.duration * 1000 : outgoingDurationMs,
          ended: ended && !loopedOut && running.endedAt != null,
          endedAgoMs: running.endedAgoMs,
        });
        const span = running.outRate > 0 ? running.overlapMs / running.outRate : running.overlapMs;
        const expected = expectedIncomingMs(running.inStartMs, Math.max(0, elapsed), running.inRate);
        const alignedNow = syncing.current ? resyncIncomingMs(running, outClock) : expected;
        nowOut = running.outStartMs + Math.max(0, elapsed) * running.outRate;
        nowIn = inBeatRef.current ? inFileMs : alignedNow;
        const holdingOffset = performance.now() < offsetHoldUntil.current;
        const lock =
          syncing.current && !inBeatRef.current
            ? barLock({
                outgoingBeats: outBeatsRef.current,
                incomingBeats: inBeatsRef.current,
                outStartMs: running.outStartMs,
                inStartMs: running.inStartMs,
                outNowMs: outClock,
                inNowMs: inFileMs,
                outRate: running.outRate,
              })
            : { rate: null, pairedMs: null, seekMs: null };
        if (hearingRef.current && lock.pairedMs != null) nowIn = lock.pairedMs;
        headMsRef.current = { out: outFileMs, inn: inFileMs };
        const syncOn = syncing.current;
        const outAt = joinViewClock({
          sync: syncOn,
          looping: Boolean(outBeatRef.current),
          fileMs: outFileMs,
          mixMs: nowOut,
        });
        const inAt = joinViewClock({
          sync: syncOn,
          looping: Boolean(inBeatRef.current),
          fileMs: inFileMs,
          mixMs: nowIn,
        });
        viewRef.current = {
          out: sharedJoinView(outAt, running.outRate, wall, zoomNow),
          inn: sharedJoinView(inAt, running.inRate, wall, zoomNow),
        };
        if (hearingRef.current) {
          const progress = span > 0 ? Math.min(1, Math.max(0, elapsed / span)) : 0;
          const mix = crossHeld.current ? crossRef.current : progress;
          if (!crossHeld.current && crossInputRef.current) {
            crossInputRef.current.value = String(mix);
            crossRef.current = mix;
          }
          const gains = equalPowerGains(mix);
          const graph = graphRef.current;
          if (graph) {
            graph.outGain.gain.value = muteOut.current ? 0 : gains.outgoing;
            graph.inGain.gain.value = muteIn.current ? 0 : gains.incoming;
          }
          if (inBeatRef.current) {
            inHoldRef.current = incomingLoopHold(true);
            if (!inn.ended) inn.playbackRate = running.inRate;
          } else {
            if (inHoldRef.current === "loop") inHoldRef.current = incomingLoopHold(false);
            if (syncing.current && !holdingOffset && lock.rate != null) {
              if (!inn.ended) inn.playbackRate = lock.rate;
            } else if (syncing.current && !holdingOffset && lock.seekMs != null) {
              if (!inn.paused && !inn.ended) inn.currentTime = lock.seekMs / 1000;
              if (!inn.ended) inn.playbackRate = running.inRate;
            } else {
              const actual = inn.currentTime * 1000;
              if (syncing.current && !holdingOffset && !inn.paused && !inn.ended) {
                const corrected = driftCorrection(actual, alignedNow);
                if (corrected != null) inn.currentTime = corrected / 1000;
              }
              const drift = alignedNow - inn.currentTime * 1000;
              if (!inn.ended) {
                inn.playbackRate = syncedIncomingRate(running.inRate, syncing.current && !holdingOffset ? drift : 0, 0);
              }
            }
          }
          if (span > 0 && elapsed >= span) {
            if (loopRef.current) {
              outSlipRef.current = 0;
              outPendingRef.current = null;
              inPendingRef.current = null;
              inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
              out.currentTime = running.outStartMs / 1000;
              inn.currentTime = running.inStartMs / 1000;
              running.endedAt = null;
              running.endedAgoMs = 0;
              if (!crossHeld.current) {
                crossRef.current = 0;
                if (crossInputRef.current) crossInputRef.current.value = "0";
                setCross(0);
              }
              if (out.paused) void out.play();
              if (inn.paused) void inn.play();
            } else {
              out.pause();
              inn.pause();
              armed.current = null;
              hearingRef.current = false;
              outSlipRef.current = 0;
              outPendingRef.current = null;
              inPendingRef.current = null;
              inHoldRef.current = null;
              onPlayingRef.current(false);
            }
          }
        }
      } else if (current) {
        const outFileMs = fileMsOf(out, current.outStartMs);
        const inFileMs = fileMsOf(inn, current.inStartMs);
        const outPull = stepBeatLoop(outFileMs, outBeatRef.current, outPendingRef.current);
        if (out && outPull.seekMs != null) out.currentTime = outPull.seekMs / 1000;
        outPendingRef.current = outPull.pending;
        const inPull = stepBeatLoop(inFileMs, inBeatRef.current, inPendingRef.current);
        if (inn && inPull.seekMs != null) inn.currentTime = inPull.seekMs / 1000;
        inPendingRef.current = inPull.pending;
        nowOut = outPull.fileMs;
        nowIn = inPull.fileMs;
        headMsRef.current = { out: nowOut, inn: nowIn };
        const syncOn = syncing.current;
        viewRef.current = {
          out: sharedJoinView(
            joinViewClock({
              sync: syncOn,
              looping: Boolean(outBeatRef.current),
              fileMs: outPull.fileMs,
              mixMs: nowOut,
            }),
            current.outRate,
            wall,
            zoomNow,
          ),
          inn: sharedJoinView(
            joinViewClock({
              sync: syncOn,
              looping: Boolean(inBeatRef.current),
              fileMs: inPull.fileMs,
              mixMs: nowIn,
            }),
            current.inRate,
            wall,
            zoomNow,
          ),
        };
      }
      const shown = viewRef.current;
      if (current) {
        paintJoinWindow(
          outCanvas.current,
          outBandsRef.current,
          outgoingDurationMs,
          shown.out.startMs,
          shown.out.endMs,
          outBeatsRef.current,
          "bottom",
          outWindowPaint.current,
        );
        paintJoinWindow(
          inCanvas.current,
          inBandsRef.current,
          incomingDurationMs,
          shown.inn.startMs,
          shown.inn.endMs,
          inBeatsRef.current,
          "top",
          inWindowPaint.current,
        );
      }
      placeWaveCues(outCueMarksRef.current, shown.out);
      placeWaveCues(inCueMarksRef.current, shown.inn);
      placeWaveCues(outMagicMarksRef.current, shown.out);
      placeWaveCues(inMagicMarksRef.current, shown.inn);
      placeLoopRegion(outLoopRef.current, outBeatRef.current, shown.out);
      placeLoopRegion(inLoopRef.current, inBeatRef.current, shown.inn);
      const chainNode = chainCanvas.current;
      if (chainNode) drawChain(chainNode, outBeatsRef.current, inBeatsRef.current, shown.out, shown.inn);
      const remainWall = running
        ? Math.max(0, running.overlapMs / running.outRate - Math.max(0, (nowOut - running.outStartMs) / running.outRate))
        : wall;
      const barsBpm = outPlayedRef.current ?? 0;
      if (barsRef.current && barsBpm > 0) {
        barsRef.current.textContent = `${mixBarsLeft(remainWall, barsBpm)} · ${mixClock(remainWall)}`;
      }
      const outPhrase = phraseAt(outPhrasesRef.current, nowOut);
      const inPhrase = phraseAt(inPhrasesRef.current, nowIn);
      if (phraseRef.current) {
        if (outPhrase && inPhrase) {
          const left = mixBarsLeft(Math.max(0, outPhrase.endMs - nowOut), barsBpm);
          const tr = tRef.current;
          phraseRef.current.textContent = tr("crates.player.joinPhrase", {
            outgoing: tr(PHRASE_KEY[outPhrase.name]),
            bars: String(left),
            incoming: tr(PHRASE_KEY[inPhrase.name]),
          });
          phraseRef.current.style.display = "";
        } else {
          phraseRef.current.style.display = "none";
        }
      }
      if (meterOutRef.current) {
        if (outPhrase) {
          meterOutRef.current.style.setProperty("--phrase-fill", `${phraseProgress(nowOut, outPhrase.timeMs, outPhrase.endMs) * 100}%`);
          meterOutRef.current.style.setProperty("--phrase-color", PHRASE_COLOR[outPhrase.name]);
        } else {
          meterOutRef.current.style.setProperty("--phrase-fill", "0%");
        }
      }
      if (meterInRef.current) {
        if (inPhrase) {
          meterInRef.current.style.setProperty("--phrase-fill", `${phraseProgress(nowIn, inPhrase.timeMs, inPhrase.endMs) * 100}%`);
          meterInRef.current.style.setProperty("--phrase-color", PHRASE_COLOR[inPhrase.name]);
        } else {
          meterInRef.current.style.setProperty("--phrase-fill", "0%");
        }
      }
      const mixOutEnd = current ? current.outStartMs + heardRef.current : 0;
      const mixInEnd = current ? current.inStartMs + wall * (current.inRate || 1) : 0;
      const outStartFrac = fractionOf(current?.outStartMs ?? 0, shown.out);
      const outEndFrac = fractionOf(mixOutEnd, shown.out);
      const inStartFrac = fractionOf(current?.inStartMs ?? 0, shown.inn);
      const inEndFrac = fractionOf(mixInEnd, shown.inn);
      const outShade = shadeStyle(outStartFrac, outEndFrac);
      const inShade = shadeStyle(inStartFrac, inEndFrac);
      if (outShade) {
        placeOverlay(outShadeRef.current, Number.parseFloat(String(outShade.left)) / 100, Number.parseFloat(String(outShade.width)) / 100);
      } else placeOverlay(outShadeRef.current, null);
      if (inShade) {
        placeOverlay(inShadeRef.current, Number.parseFloat(String(inShade.left)) / 100, Number.parseFloat(String(inShade.width)) / 100);
      } else placeOverlay(inShadeRef.current, null);
      placeOverlay(
        outEndRef.current,
        outEndFrac > JOIN_PLAYHEAD && outEndFrac <= 1 ? outEndFrac : null,
      );
      if (outgoingDurationMs > 0) {
        placeOverlay(outMarkRef.current, Math.min(1, Math.max(0, headMsRef.current.out / outgoingDurationMs)));
      }
      if (incomingDurationMs > 0) {
        placeOverlay(inMarkRef.current, Math.min(1, Math.max(0, headMsRef.current.inn / incomingDurationMs)));
      }
      if (zoomNow > 1.05) {
        const outLeft = outgoingDurationMs > 0 ? Math.max(0, shown.out.startMs / outgoingDurationMs) : 0;
        const outRight = outgoingDurationMs > 0 ? Math.min(1, shown.out.endMs / outgoingDurationMs) : 0;
        const inLeft = incomingDurationMs > 0 ? Math.max(0, shown.inn.startMs / incomingDurationMs) : 0;
        const inRight = incomingDurationMs > 0 ? Math.min(1, shown.inn.endMs / incomingDurationMs) : 0;
        placeOverlay(outWindowRef.current, outLeft, Math.max(0.004, outRight - outLeft));
        placeOverlay(inWindowRef.current, inLeft, Math.max(0.004, inRight - inLeft));
      } else {
        placeOverlay(outWindowRef.current, null);
        placeOverlay(inWindowRef.current, null);
      }
      paintJoinOverview(outOverview.current, outBandsRef.current, outgoingDurationMs, outOverviewPaint.current);
      paintJoinOverview(inOverview.current, inBandsRef.current, incomingDurationMs, inOverviewPaint.current);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [incomingDurationMs, outgoingDurationMs]);

  useEffect(() => {
    const out = outRef.current;
    const inn = inRef.current;
    return () => {
      pendingStart.current = null;
      armed.current = null;
      hearingRef.current = false;
      out?.pause();
      inn?.pause();
      onPlayingRef.current(false);
    };
  }, [outgoingSrc, incomingPath]);

  useEffect(() => {
    if (!outgoingSrc) return;
    let cancel = false;
    void loadWaveformBands(outgoingSrc, () => readAudioSource(outgoingSrc)).then((loaded) => {
      if (cancel) return;
      if (!loaded) {
        setOutWaveFailed(true);
        return;
      }
      setOutWaveFailed(false);
      outBandsRef.current = loaded.bands;
      setOutBands(loaded.bands);
    });
    return () => {
      cancel = true;
    };
  }, [outgoingSrc]);

  useEffect(() => {
    if (!incomingSrc) return;
    let cancel = false;
    void loadWaveformBands(incomingSrc, () => readAudioSource(incomingSrc)).then((loaded) => {
      if (cancel) return;
      if (!loaded) {
        setInWaveFailed(true);
        return;
      }
      setInWaveFailed(false);
      inBandsRef.current = loaded.bands;
      setIncomingDurationMs((current) => (current > 0 ? current : loaded.durationMs));
      setInBands(loaded.bands);
    });
    return () => {
      cancel = true;
    };
  }, [incomingSrc]);

  const toggle = useCallback(() => {
    const out = outRef.current;
    const inn = inRef.current;
    const current = planRef.current;
    if (!out || !inn || !current) return;
    if (hearingRef.current || pendingStart.current) {
      pendingStart.current = null;
      const running = armed.current;
      if (running?.endedAt != null) running.endedAgoMs = performance.now() - running.endedAt;
      out.pause();
      inn.pause();
      hearingRef.current = false;
      onPlayingRef.current(false);
      return;
    }
    if (!outgoingSrc || !readyIn.current) return;
    const resume = armed.current;
    const playMs = mixOverlapMs(heardRef.current, overlapMs);
    if (!(playMs > 0)) return;
    const request = Symbol();
    pendingStart.current = request;
    const isCurrent = () => pendingStart.current === request;
    const prepare = () => {
      out.playbackRate = current.outRate;
      inn.playbackRate = current.inRate;
      if ("preservesPitch" in out) out.preservesPitch = masterTempo;
      if ("preservesPitch" in inn) inn.preservesPitch = masterTempo;
      if (!resume) {
        outSlipRef.current = 0;
        outPendingRef.current = null;
        inPendingRef.current = null;
        inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
        out.currentTime = current.outStartMs / 1000;
        inn.currentTime = current.inStartMs / 1000;
        armed.current = {
          outStartMs: current.outStartMs,
          inStartMs: current.inStartMs,
          outRate: current.outRate,
          inRate: current.inRate,
          overlapMs: playMs,
          endedAt: null,
          endedAgoMs: 0,
        };
      } else if (out.ended && resume.endedAt != null) {
        resume.endedAt = performance.now() - resume.endedAgoMs;
      }
      const graphNow = graphRef.current;
      if (graphNow) {
        const mix = equalPowerGains(crossHeld.current ? crossRef.current : 0);
        graphNow.outGain.gain.value = muteOut.current ? 0 : mix.outgoing;
        graphNow.inGain.gain.value = muteIn.current ? 0 : mix.incoming;
      }
    };
    void startJoinPlayback(out, inn, graphRef.current?.ctx, prepare, isCurrent).then((playing) => {
      if (!isCurrent()) return;
      pendingStart.current = null;
      if (!playing && !resume) armed.current = null;
      hearingRef.current = playing;
      onPlayingRef.current(playing);
      setJoinPlayFailed(!playing);
    });
  }, [masterTempo, outgoingSrc, overlapMs]);

  const returnToStart = useCallback(() => {
    const out = outRef.current;
    const inn = inRef.current;
    const current = planRef.current;
    if (!out || !inn || !current) return;
    pendingStart.current = null;
    out.pause();
    inn.pause();
    hearingRef.current = false;
    out.currentTime = current.outStartMs / 1000;
    inn.currentTime = current.inStartMs / 1000;
    armed.current = null;
    outSlipRef.current = 0;
    outPendingRef.current = null;
    inPendingRef.current = null;
    inHoldRef.current = null;
    crossHeld.current = false;
    crossRef.current = 0;
    setCross(0);
    if (crossInputRef.current) crossInputRef.current.value = "0";
    onPlayingRef.current(false);
  }, []);

  useEffect(() => {
    // A zero span has no playback end point. Cancel pending starts and paused resumes too.
    if (overlapMs === 0 && (armed.current || pendingStart.current)) returnToStart();
  }, [overlapMs, returnToStart]);

  const cuePress = useCallback(() => {
    const out = outRef.current;
    const inn = inRef.current;
    const current = planRef.current;
    if (!out || !inn || !current) return;
    if (hearingRef.current || pendingStart.current) {
      returnToStart();
      return;
    }
    const running = armed.current;
    const nowOut = out.currentTime * 1000;
    const startOut = running ? running.outStartMs : current.outStartMs;
    if (Math.abs(nowOut - startOut) <= JOIN_SEEK_MS) return;
    const nowIn = inn.currentTime * 1000;
    armed.current = null;
    setOutCueMs(nowOut);
    setInFree(true);
    setInCueMs(nowIn);
  }, [returnToStart]);

  const nudgeIncomingOffset = useCallback((deltaMs: number) => {
    if (!Number.isFinite(deltaMs) || deltaMs === 0) return;
    setIncomingOffsetMs((ms) => ms + deltaMs);
    offsetHoldUntil.current = performance.now() + OFFSET_HOLD_MS;
    const running = armed.current;
    if (running) running.inStartMs += deltaMs;
    const inn = inRef.current;
    if (!inn || inn.ended) return;
    inn.currentTime = Math.max(0, inn.currentTime + deltaMs / 1000);
  }, []);

  const jumpBar = useCallback((direction: 1 | -1) => {
    const out = outRef.current;
    const inn = inRef.current;
    const current = planRef.current;
    if (!out || !inn || !current) return;
    const running = armed.current;
    const nowOut = running ? out.currentTime * 1000 : current.outStartMs;
    const nowIn = running ? inn.currentTime * 1000 : current.inStartMs;
    const nextOut = barJump(nowOut, outgoingDurationMs, outBeatsRef.current ?? [], direction);
    const nextIn = barJump(nowIn, incomingDurationMs, inBeatsRef.current ?? [], direction);
    if (running) {
      outSlipRef.current = 0;
      outPendingRef.current = null;
      inPendingRef.current = null;
      inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
      out.currentTime = nextOut / 1000;
      inn.currentTime = nextIn / 1000;
      return;
    }
    setOutCueMs(nextOut);
    setInFree(true);
    setInCueMs(nextIn);
  }, [incomingDurationMs, outgoingDurationMs]);

  useImperativeHandle(commandRef, () => ({
    toggle,
    setPlaying(playing: boolean) {
      // Row and stick commands request a state, not a toggle.
      const active = hearingRef.current || pendingStart.current !== null;
      if (playing !== active) toggle();
    },
    cue: cuePress,
    jumpBar,
  }), [toggle, cuePress, jumpBar]);

  function durationOf(side: "out" | "in"): number {
    return side === "out" ? outgoingDurationMs : incomingDurationMs;
  }

  function seekSide(side: "out" | "in", timeMs: number) {
    const running = armed.current;
    const node = side === "out" ? outRef.current : inRef.current;
    if (!node) return;
    if (side === "out") {
      outSlipRef.current = 0;
      outPendingRef.current = null;
    } else {
      inPendingRef.current = null;
      inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
    }
    node.currentTime = Math.max(0, timeMs) / 1000;
    if (running) {
      armed.current =
        side === "out"
          ? { ...running, outStartMs: timeMs, endedAt: null, endedAgoMs: 0 }
          : { ...running, inStartMs: timeMs };
    }
  }

  function placeStart(side: "out" | "in", timeMs: number, snap = false) {
    let next = slipStartMs(timeMs, 0, 1, 0, durationOf(side));
    if (snap && syncing.current) {
      const bpm = side === "out" ? outBpm : inBpm;
      const beats = side === "out" ? outBeatsRef.current : inBeatsRef.current;
      next = quantizeSlipMs(next, beats, bpm, durationOf(side));
    }
    if (side === "out") setOutCueMs(next);
    else {
      setInFree(true);
      setInCueMs(next);
    }
    seekSide(side, next);
  }

  function jumpCue(side: "out" | "in", timeMs: number) {
    if (side === "out") {
      setOutCueMs(timeMs);
      seekSide("out", timeMs);
      return;
    }
    setInFree(true);
    setInCueMs(timeMs);
    seekSide("in", timeMs);
  }

  function onWaveDown(side: "out" | "in", event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const current = planRef.current;
    const view = side === "out" ? viewRef.current.out : viewRef.current.inn;
    const start = side === "out" ? (current?.outStartMs ?? 0) : (current?.inStartMs ?? 0);
    gesture.current = {
      kind: "slip",
      side,
      x: event.clientX,
      start,
      width: rect.width,
      span: view.endMs - view.startMs,
      moved: false,
    };
    holdPointer(event);
  }

  function onEndDown(event: ReactPointerEvent<HTMLSpanElement>) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const rect = outCanvas.current?.getBoundingClientRect();
    const view = viewRef.current.out;
    gesture.current = {
      kind: "edge",
      x: event.clientX,
      overlap: overlapMs,
      width: rect?.width ?? 1,
      span: view.endMs - view.startMs,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* move and up still arrive while the pointer stays over the handle */
    }
  }

  function onWaveMove(event: ReactPointerEvent<HTMLElement>) {
    const held = gesture.current;
    if (!held || held.width <= 0) return;
    const delta = event.clientX - held.x;
    if (!held.moved) {
      if (Math.abs(delta) <= 3) return;
      held.moved = true;
    }
    if (held.kind === "edge") {
      onOverlap(Math.round(overlapFromEndDrag(held.overlap, delta, held.width, held.span, outgoingDurationMs)));
      return;
    }
    placeStart(
      held.side,
      slipStartMs(held.start, delta, held.width, held.span, durationOf(held.side)),
      !event.shiftKey,
    );
  }

  function onWaveUp(event: ReactPointerEvent<HTMLElement>) {
    gesture.current = null;
    if (event.currentTarget instanceof HTMLCanvasElement) releasePointer(event as ReactPointerEvent<HTMLCanvasElement>);
    else {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        /* already released */
      }
    }
  }

  function onOverviewDown(side: "out" | "in", event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const duration = durationOf(side);
    if (!(duration > 0) || rect.width <= 0) return;
    placeStart(side, ((event.clientX - rect.left) / rect.width) * duration, !event.shiftKey);
  }

  function changeZoom(factor: number) {
    const next = Math.min(JOIN_ZOOM_MAX, Math.max(WAVE_ZOOM_MIN, zoomRef.current * factor));
    zoomRef.current = next;
    setZoom(next);
  }

  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 1 / 1.15 : 1.15;
      const next = Math.min(JOIN_ZOOM_MAX, Math.max(WAVE_ZOOM_MIN, zoomRef.current * factor));
      zoomRef.current = next;
      setZoom(next);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, []);

  function applySyncOn(override?: {
    incomingCueMs?: number;
    incomingLocked?: boolean;
    incomingOffsetMs?: number;
  }) {
    if (!canSync) return;
    const next = joinPlan({
      outgoingDurationMs,
      overlapMs,
      incomingCueMs: override?.incomingCueMs ?? chosenIn,
      outgoingAnchorMs: outCueMs,
      outgoingBpm: outBpm,
      incomingBpm: inBpm,
      pitchPercent,
      sync: true,
      incomingLocked: override?.incomingLocked ?? inFree,
      incomingOffsetMs: override?.incomingOffsetMs ?? incomingOffsetMs,
      outgoingBeats: outGrid,
      incomingBeats,
      outgoingPhrases: outPhraseList,
      incomingPhrases,
    });
    setSync(true);
    planRef.current = next;
    syncing.current = true;
    const playMs = mixOverlapMs(next.outViewEndMs - next.outStartMs, overlapMs);
    const out = outRef.current;
    const inn = inRef.current;
    if (out) {
      out.playbackRate = next.outRate;
      if ("preservesPitch" in out) out.preservesPitch = masterTempo;
    }
    if (inn) {
      inn.playbackRate = next.inRate;
      if ("preservesPitch" in inn) inn.preservesPitch = masterTempo;
    }
    if (!out || !inn) return;
    const running = armed.current;
    if (hearingRef.current && running) {
      const outPull = stepBeatLoop(out.currentTime * 1000, outBeatRef.current, outPendingRef.current);
      if (outPull.seekMs != null) out.currentTime = outPull.seekMs / 1000;
      outSlipRef.current += outPull.slipMs;
      outPendingRef.current = outPull.pending;
      const outgoingNow = mixPlayheadMs(outPull.fileMs, outSlipRef.current);
      const target = resyncIncomingMs(next, outgoingNow);
      if (!inBeatRef.current) inn.currentTime = target / 1000;
      inPendingRef.current = null;
      inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
      armed.current = {
        ...running,
        inStartMs: pairedIncomingStartMs(next, running.outStartMs),
        outRate: next.outRate,
        inRate: next.inRate,
        overlapMs: playMs,
      };
      reseatExistingLoops(next);
      return;
    }
    out.currentTime = Math.max(0, next.outStartMs) / 1000;
    inn.currentTime = Math.max(0, next.inStartMs) / 1000;
    armed.current = null;
    outSlipRef.current = 0;
    outPendingRef.current = null;
    inPendingRef.current = null;
    inHoldRef.current = incomingLoopHold(Boolean(inBeatRef.current));
    reseatExistingLoops(next);
  }

  function dropSync() {
    setSync(false);
    syncing.current = false;
    const running = armed.current;
    if (running) running.inRate = 1;
    const inn = inRef.current;
    if (inn && !inn.ended) inn.playbackRate = 1;
  }

  function onSyncClick() {
    if (!canSync) return;
    if (sync) dropSync();
    else applySyncOn();
  }

  function onPhraseSync() {
    if (!outPhraseList?.length || !incomingPhrases?.length) return;
    const out = outRef.current;
    const inn = inRef.current;
    const running = armed.current;
    const outNow =
      running && out ? mixPlayheadMs(out.currentTime * 1000, outSlipRef.current) : plan.outStartMs;
    const inNow = running && inn ? inn.currentTime * 1000 : chosenIn;
    const aligned = phraseAlignedStartMs(
      inNow,
      outNow,
      outGrid,
      incomingBeats,
      outBpm,
      inBpm,
      outPhraseList,
      incomingPhrases,
    );
    setInFree(false);
    setIncomingOffsetMs(0);
    if (running && out && inn) {
      const wall = (outNow - running.outStartMs) / (running.outRate > 0 ? running.outRate : 1);
      const cue = Math.max(0, aligned.startMs - wall * (running.inRate > 0 ? running.inRate : 1));
      setInCueMs(cue);
      if (canSync) {
        const next = joinPlan({
          outgoingDurationMs,
          overlapMs,
          incomingCueMs: cue,
          outgoingAnchorMs: outCueMs,
          outgoingBpm: outBpm,
          incomingBpm: inBpm,
          pitchPercent,
          sync: true,
          incomingLocked: false,
          incomingOffsetMs: 0,
          outgoingBeats: outGrid,
          incomingBeats,
          outgoingPhrases: outPhraseList,
          incomingPhrases,
        });
        setSync(true);
        planRef.current = next;
        syncing.current = true;
        inn.playbackRate = next.inRate;
        running.inRate = next.inRate;
        running.inStartMs = next.inStartMs;
        inn.currentTime = resyncIncomingMs(next, outNow) / 1000;
        reseatExistingLoops(next);
      } else {
        inn.currentTime = aligned.startMs / 1000;
        running.inStartMs = cue;
        reseatExistingLoops(planRef.current ?? plan);
      }
      return;
    }
    setInCueMs(aligned.startMs);
    if (canSync) applySyncOn({ incomingCueMs: aligned.startMs, incomingLocked: false, incomingOffsetMs: 0 });
  }

  function nudgePhraseBar(direction: 1 | -1) {
    const around = armed.current && inRef.current ? inRef.current.currentTime * 1000 : plan.inStartMs;
    const bar = phraseBarMs(incomingBeats, around, inBpm);
    if (!(bar > 0)) return;
    nudgeIncomingOffset(direction * bar);
  }

  const syncTip = !sync
    ? t("crates.player.joinSyncOff")
    : plan.phase
      ? t("crates.player.joinSyncTip")
      : t("crates.player.joinSyncTempo");
  const outPlayed = playedBpm(outBpm, pitchPercent);
  const inPlayed = sync && canSync ? outPlayed : inBpm > 0 ? inBpm : null;

  function fileHeadMs(side: "out" | "in", fallbackMs: number): number {
    const node = side === "out" ? outRef.current : inRef.current;
    if (node && Number.isFinite(node.currentTime)) return node.currentTime * 1000;
    const shown = side === "out" ? headMsRef.current.out : headMsRef.current.inn;
    return Number.isFinite(shown) ? shown : fallbackMs;
  }

  /** Rebuild a deck's loop only when a seek left that deck's playhead outside it. */
  function reseatExistingLoop(side: "out" | "in", nextPlan: JoinPlan) {
    const existing = side === "out" ? outBeatRef.current : inBeatRef.current;
    if (!existing) return;
    const playhead = fileHeadMs(side, side === "out" ? nextPlan.outStartMs : nextPlan.inStartMs);
    if (playhead >= existing.startMs && playhead < existing.endMs) return;
    const heard = playedBpm(outBpm, pitchPercent) ?? 0;
    const played =
      side === "out" ? heard : syncing.current ? (heard > 0 ? heard : inBpm > 0 ? inBpm : 0) : inBpm > 0 ? inBpm : 0;
    const rate = side === "out" ? nextPlan.outRate : nextPlan.inRate;
    const beats = side === "out" ? outGrid : incomingBeats;
    const next = loopAtPlayhead(playhead, existing.bars, beats, played, rate);
    if (!next) return;
    if (side === "out") {
      outBeatRef.current = next;
      outPendingRef.current = null;
      setOutBeat(next);
      seekNodeIntoLoop(outRef.current, next, (delta) => {
        if (armed.current) outSlipRef.current += delta;
      });
      return;
    }
    inBeatRef.current = next;
    inPendingRef.current = null;
    inHoldRef.current = incomingLoopHold(true);
    setInBeat(next);
    seekNodeIntoLoop(inRef.current, next);
  }

  function reseatExistingLoops(nextPlan: JoinPlan) {
    reseatExistingLoop("out", nextPlan);
    reseatExistingLoop("in", nextPlan);
  }

  function clearBeatLoop(side: "out" | "in") {
    const node = side === "out" ? outRef.current : inRef.current;
    const here = side === "out" ? headMsRef.current.out : headMsRef.current.inn;
    if (side === "out") {
      outBeatRef.current = null;
      outPendingRef.current = null;
      setOutBeat(null);
      const slip = outSlipRef.current;
      if (node && Number.isFinite(here) && slip !== 0) {
        const resume = slipResumeMs(here, slip, outgoingDurationMs);
        node.currentTime = resume / 1000;
        outSlipRef.current = 0;
        headMsRef.current = { ...headMsRef.current, out: resume };
        return;
      }
    } else {
      inBeatRef.current = null;
      inPendingRef.current = null;
      inHoldRef.current = incomingLoopHold(false);
      setInBeat(null);
    }
    if (node && Number.isFinite(here)) node.currentTime = here / 1000;
  }

  function armBeatLoop(side: "out" | "in", bars: BeatLoopBars) {
    const existing = side === "out" ? outBeatRef.current : inBeatRef.current;
    if (existing?.bars === bars) {
      clearBeatLoop(side);
      return;
    }
    const played = side === "out" ? (outPlayed ?? 0) : (inPlayed ?? 0);
    const rate = side === "out" ? plan.outRate : plan.inRate;
    const beats = side === "out" ? outGrid : incomingBeats;
    const node = side === "out" ? outRef.current : inRef.current;
    const shownHead = side === "out" ? headMsRef.current.out : headMsRef.current.inn;
    const playhead = Number.isFinite(shownHead)
      ? shownHead
      : side === "out"
        ? plan.outStartMs
        : plan.inStartMs;
    const clock = { beats, playedBpm: played, playbackRate: rate };
    const next = existing ? resizeBeatLoop(existing, bars, clock) : beatLoopWindow({ playheadMs: playhead, bars, ...clock });
    if (!next) return;
    if (side === "out") {
      outBeatRef.current = next;
      setOutBeat(next);
      outPendingRef.current = null;
    } else {
      inBeatRef.current = next;
      setInBeat(next);
      inPendingRef.current = null;
      inHoldRef.current = incomingLoopHold(true);
    }
    seekNodeIntoLoop(node, next, (delta) => {
      if (side === "out" && armed.current) outSlipRef.current += delta;
    });
    if (armed.current && hearingRef.current && node?.paused) void node.play();
  }
  const outPhraseNow = phraseAt(outPhraseList, plan.outStartMs);
  const inPhraseNow = phraseAt(incomingPhrases, plan.inStartMs);
  const outLoopReady = (outPlayed ?? 0) > 0 || Boolean(outGrid?.length);
  const inLoopReady = (inPlayed ?? 0) > 0 || Boolean(incomingBeats?.length);
  const outCueAt = outCueMs ?? plan.outStartMs;
  const inCueAt = inCueMs ?? plan.inStartMs;

  return (
    <div className="preview-join-deck">
      <audio ref={outRef} className="preview-audio-hidden" preload="auto" />
      <audio
        ref={inRef}
        className="preview-audio-hidden"
        preload="auto"
        onLoadedMetadata={() => setIncomingDurationMs((inRef.current?.duration ?? 0) * 1000)}
      />
      <div className="preview-join-stage" ref={stageRef}>
      <div className="preview-join-strip">
        <div className="preview-join-side">
          <button
            type="button"
            aria-pressed={!outMuted}
            aria-label={t("crates.player.joinMute", { name: outgoingName })}
            title={t("crates.player.joinMute", { name: outgoingName })}
            onClick={() => setOutMuted((on) => !on)}
          >
            A
          </button>
        </div>
        <div className="preview-join-body">
          <div className="preview-join-wave" ref={outWaveRef}>
            <canvas
              ref={outCanvas}
              aria-label={t("crates.player.joinSlip")}
              onPointerDown={(event) => onWaveDown("out", event)}
              onPointerMove={onWaveMove}
              onPointerUp={onWaveUp}
              onPointerCancel={onWaveUp}
            />
            <span className="preview-loop-region" ref={outLoopRef} aria-hidden="true" />
            <WaveCues
              cues={magicOutCues}
              view={outView}
              activeMs={outCueAt}
              onJump={(timeMs) => jumpCue("out", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
              marksRef={outMagicMarksRef}
              magic
            />
            <WaveCues
              cues={shownOutCues}
              view={outView}
              activeMs={outCueAt}
              onJump={(timeMs) => jumpCue("out", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
              marksRef={outCueMarksRef}
            />
            <span className="preview-join-shade" ref={outShadeRef} style={shadeStyle(JOIN_PLAYHEAD, outEndFraction) ?? undefined} />
            <span className="preview-join-playhead" />
            <span
              className="preview-join-end"
              ref={outEndRef}
              style={{
                left: `${outEndFraction * 100}%`,
                display: outEndFraction > JOIN_PLAYHEAD && outEndFraction <= 1 ? undefined : "none",
              }}
              aria-label={t("crates.player.joinEdge")}
              onPointerDown={onEndDown}
              onPointerMove={onWaveMove}
              onPointerUp={onWaveUp}
              onPointerCancel={onWaveUp}
            />
          <div
            className="preview-join-overview"
            aria-label={t("crates.player.joinOverview")}
            onPointerDown={(event) => onOverviewDown("out", event)}
          >
            <canvas ref={outOverview} aria-hidden="true" />
            <JoinPhraseBands
              phrases={outPhraseList}
              beats={outGrid}
              durationMs={outgoingDurationMs}
              prefix="out"
              label={(role, bars) => `${t(ROLE_KEY[role])} ${bars}`}
            />
            <span
              className="preview-join-window"
              ref={outWindowRef}
              style={{
                ...windowStyle(outView, outgoingDurationMs),
                display: zoom > 1.05 ? undefined : "none",
              }}
            />
            {outgoingDurationMs > 0 ? (
              <span className="preview-join-mark" ref={outMarkRef} style={markStyle(plan.outStartMs, outgoingDurationMs)} />
            ) : null}
            <OverviewCues
              cues={magicOutCues}
              durationMs={outgoingDurationMs}
              activeMs={outCueAt}
              onJump={(timeMs) => jumpCue("out", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
              magic
            />
            <OverviewCues
              cues={shownOutCues}
              durationMs={outgoingDurationMs}
              activeMs={outCueAt}
              onJump={(timeMs) => jumpCue("out", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
            />
          </div>
          </div>
        </div>
      </div>
      <div className="preview-join-chain">
        <canvas ref={chainCanvas} aria-hidden="true" />
        <span className="preview-join-playhead" />
      </div>
      <div className="preview-join-strip">
        <div className="preview-join-side">
          <button
            type="button"
            aria-pressed={!inMuted}
            aria-label={t("crates.player.joinMute", { name: incomingName })}
            title={t("crates.player.joinMute", { name: incomingName })}
            onClick={() => setInMuted((on) => !on)}
          >
            B
          </button>
        </div>
        <div className="preview-join-body">
          <div className="preview-join-wave" ref={inWaveRef}>
            <canvas
              ref={inCanvas}
              aria-label={t("crates.player.joinSlip")}
              onPointerDown={(event) => onWaveDown("in", event)}
              onPointerMove={onWaveMove}
              onPointerUp={onWaveUp}
              onPointerCancel={onWaveUp}
            />
            <span className="preview-loop-region" ref={inLoopRef} aria-hidden="true" />
            <WaveCues
              cues={magicInCues}
              view={inView}
              activeMs={inCueAt}
              onJump={(timeMs) => jumpCue("in", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
              marksRef={inMagicMarksRef}
              magic
            />
            <WaveCues
              cues={shownInCues}
              view={inView}
              activeMs={inCueAt}
              onJump={(timeMs) => jumpCue("in", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
              marksRef={inCueMarksRef}
            />
            <span className="preview-join-shade" ref={inShadeRef} style={shadeStyle(JOIN_PLAYHEAD, inEndFraction) ?? undefined} />
            <span className="preview-join-playhead" />
          <div
            className="preview-join-overview"
            aria-label={t("crates.player.joinOverview")}
            onPointerDown={(event) => onOverviewDown("in", event)}
          >
            <canvas ref={inOverview} aria-hidden="true" />
            <JoinPhraseBands
              phrases={incomingPhrases}
              beats={incomingBeats}
              durationMs={incomingDurationMs}
              prefix="in"
              label={(role, bars) => `${t(ROLE_KEY[role])} ${bars}`}
            />
            <span
              className="preview-join-window"
              ref={inWindowRef}
              style={{
                ...windowStyle(inView, incomingDurationMs),
                display: zoom > 1.05 ? undefined : "none",
              }}
            />
            {incomingDurationMs > 0 ? (
              <span className="preview-join-mark" ref={inMarkRef} style={markStyle(plan.inStartMs, incomingDurationMs)} />
            ) : null}
            <OverviewCues
              cues={magicInCues}
              durationMs={incomingDurationMs}
              activeMs={inCueAt}
              onJump={(timeMs) => jumpCue("in", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
              magic
            />
            <OverviewCues
              cues={shownInCues}
              durationMs={incomingDurationMs}
              activeMs={inCueAt}
              onJump={(timeMs) => jumpCue("in", timeMs)}
              label={(letter) => t("crates.player.joinCue", { letter })}
              tip={t("crates.player.joinCueTip")}
            />
          </div>
          </div>
        </div>
      </div>
    </div>
      <div className="preview-join-tools">
        <div className="preview-join-mix-row">
        <div className="preview-join-mix-group preview-join-mix-controls">
        <button
          type="button"
          aria-pressed={sync && canSync}
          disabled={!canSync}
          title={syncTip}
          onClick={onSyncClick}
        >
          {t("crates.player.joinSync")}
        </button>
        <span className="preview-join-phrase-sync">
          <Tip text={t("crates.player.joinNudgeEarlierTip")} disabled={!outPhraseList?.length || !incomingPhrases?.length}>
            <button
              type="button"
              disabled={!outPhraseList?.length || !incomingPhrases?.length}
              aria-label={t("crates.player.joinNudgeEarlier")}
              onClick={() => nudgePhraseBar(-1)}
            >
              −
            </button>
          </Tip>
          <Tip text={t("crates.player.joinPhraseSyncTip")} disabled={!outPhraseList?.length || !incomingPhrases?.length}>
            <button
              type="button"
              disabled={!outPhraseList?.length || !incomingPhrases?.length}
              aria-label={t("crates.player.joinPhraseSync")}
              onClick={onPhraseSync}
            >
              {t("crates.player.joinPhraseSync")}
            </button>
          </Tip>
          <Tip text={t("crates.player.joinNudgeLaterTip")} disabled={!outPhraseList?.length || !incomingPhrases?.length}>
            <button
              type="button"
              disabled={!outPhraseList?.length || !incomingPhrases?.length}
              aria-label={t("crates.player.joinNudgeLater")}
              onClick={() => nudgePhraseBar(1)}
            >
              +
            </button>
          </Tip>
        </span>
        <span className="preview-join-offset">
        <span className="preview-join-grid">
          <Tip text={t("crates.player.joinGridBackTip")} disabled={!(incomingDurationMs > 0)}>
            <button
              type="button"
              aria-label={t("crates.player.joinGridBack")}
              disabled={!(incomingDurationMs > 0)}
              onClick={(event) => nudgeIncomingOffset(event.shiftKey ? -10 : -1)}
            >
              −
            </button>
          </Tip>
          <em>ms</em>
          <Tip text={t("crates.player.joinGridFwdTip")} disabled={!(incomingDurationMs > 0)}>
            <button
              type="button"
              aria-label={t("crates.player.joinGridFwd")}
              disabled={!(incomingDurationMs > 0)}
              onClick={(event) => nudgeIncomingOffset(event.shiftKey ? 10 : 1)}
            >
              +
            </button>
          </Tip>
        </span>
        </span>
        <Tip text={t("crates.player.joinLoopTip")}>
          <button
            type="button"
            className="preview-join-mix-loop"
            aria-pressed={loop}
            onClick={() => {
              setLoop((on) => {
                loopRef.current = !on;
                return !on;
              });
            }}
          >
            {t("crates.player.joinLoop")}
          </button>
        </Tip>
        <Tip text={t("crates.player.joinReturnTip")}>
          <button
            type="button"
            aria-label={t("crates.player.joinReturn")}
            onClick={cuePress}
          >
            {t("crates.player.joinReturn")}
          </button>
        </Tip>
        </div>
        <div className="preview-join-mix-group preview-join-mix-zoom">
        <Tip text={t("crates.player.zoomOut")} disabled={zoom <= WAVE_ZOOM_MIN}>
          <button type="button" aria-label={t("crates.player.zoomOut")} disabled={zoom <= WAVE_ZOOM_MIN} onClick={() => changeZoom(0.5)}>
            −
          </button>
        </Tip>
        <Tip text={t("crates.player.zoomReset")} disabled={zoom <= WAVE_ZOOM_MIN}>
          <button type="button" aria-label={t("crates.player.zoomReset")} disabled={zoom <= WAVE_ZOOM_MIN} onClick={() => changeZoom(WAVE_ZOOM_MIN / zoomRef.current)}>
            {zoom < 1.2 ? "1×" : `${Math.round(zoom)}×`}
          </button>
        </Tip>
        <Tip text={t("crates.player.zoomIn")} disabled={zoom >= JOIN_ZOOM_MAX}>
          <button type="button" aria-label={t("crates.player.zoomIn")} disabled={zoom >= JOIN_ZOOM_MAX} onClick={() => changeZoom(2)}>
            +
          </button>
        </Tip>
        </div>
        <div className="preview-join-mix-group preview-join-mix-status">
        {outPlayed != null && inPlayed != null ? (
          <span className="preview-join-bpm" title={plan.phase ? t("crates.player.joinPhaseTip") : syncTip}>
            {t("crates.player.joinBpm", { outgoing: String(outPlayed), incoming: String(inPlayed) })}
          </span>
        ) : null}
        {outPlayed != null ? (
          <span
            className="preview-join-bars"
            ref={barsRef}
            title={t("crates.player.joinBarsTip")}
          >
            {t("crates.player.joinBars", {
              bars: String(mixBarsLeft(wallOverlap, outPlayed)),
              clock: mixClock(wallOverlap),
            })}
          </span>
        ) : null}
        <span
          className="preview-join-phrase-now"
          ref={phraseRef}
          title={t("crates.player.joinPhraseTip")}
          style={{ display: outPhraseNow && inPhraseNow ? undefined : "none" }}
        >
          {outPhraseNow && inPhraseNow
            ? t("crates.player.joinPhrase", {
                outgoing: t(PHRASE_KEY[outPhraseNow.name]),
                bars: String(mixBarsLeft(Math.max(0, outPhraseNow.endMs - plan.outStartMs), outPlayed ?? 0)),
                incoming: t(PHRASE_KEY[inPhraseNow.name]),
              })
            : null}
        </span>
        <PhraseMeter
          outgoing={
            outPhraseNow
              ? {
                  progress: phraseProgress(plan.outStartMs, outPhraseNow.timeMs, outPhraseNow.endMs),
                  color: PHRASE_COLOR[outPhraseNow.name],
                  label: t(PHRASE_KEY[outPhraseNow.name]),
                }
              : null
          }
          incoming={
            inPhraseNow
              ? {
                  progress: phraseProgress(plan.inStartMs, inPhraseNow.timeMs, inPhraseNow.endMs),
                  color: PHRASE_COLOR[inPhraseNow.name],
                  label: t(PHRASE_KEY[inPhraseNow.name]),
                }
              : null
          }
          outgoingFillRef={meterOutRef}
          incomingFillRef={meterInRef}
        />
        </div>
        <div className="preview-join-mix-group preview-join-cross-group">
          <BeatLoopRow
            deck={outgoingName}
            tag="A"
            active={outBeat?.bars ?? null}
            ready={outLoopReady}
            onPick={(bars) => armBeatLoop("out", bars)}
          />
          <span className="preview-join-cross-rail">
            <input
              ref={crossInputRef}
              className="preview-join-cross"
              type="range"
              min={0}
              max={1}
              step="any"
              defaultValue={0}
              aria-label={t("crates.player.joinCross")}
              title={t("crates.player.joinCrossTip")}
              onPointerDown={() => {
                crossHeld.current = true;
              }}
              onChange={(event) => {
                const next = Number(event.currentTarget.value);
                crossHeld.current = true;
                crossRef.current = next;
                setCross(next);
              }}
            />
          </span>
          <BeatLoopRow
            deck={incomingName}
            tag="B"
            tagEnd
            active={inBeat?.bars ?? null}
            ready={inLoopReady}
            onPick={(bars) => armBeatLoop("in", bars)}
          />
        </div>
        </div>
      </div>
      {overlapMs === 0 ? (
        <p className="player-fallback" role="status">{t("crates.player.joinNeedLength")}</p>
      ) : null}
      {incomingIssue ? <p className="player-fallback">{t("crates.player.joinNeedStick")}</p> : null}
      {joinPlayFailed ? <p className="player-fallback">{t("crates.player.joinPlayFailed")}</p> : null}
      {joinMixFailed ? <p className="player-fallback">{t("crates.player.joinMixFailed")}</p> : null}
      {outWaveFailed || inWaveFailed ? (
        <p className="player-fallback">{t("crates.player.waveFailed")}</p>
      ) : null}
    </div>
  );
}
