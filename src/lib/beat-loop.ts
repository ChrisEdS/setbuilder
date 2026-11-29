import type { AnlzBeat } from "./anlz-cues";

/** Pioneer auto-loop lengths, in beats. 1 is one beat, 4 is one 4/4 bar. */
export const BEAT_LOOP_BARS = [1, 2, 4, 8, 16, 32] as const;

export type BeatLoopBars = (typeof BEAT_LOOP_BARS)[number];

export type BeatLoop = {
  bars: number;
  startMs: number;
  endMs: number;
};

/** Float slack so a playhead that is on a beat stays on that beat. */
const ON_BEAT_MS = 0.5;

/**
 * File tempo behind a played BPM.
 * Pitch lives in the deck playbackRate, so fileBeat = heardBeat × rate.
 * Using the played BPM directly on the file clock would shrink the loop twice.
 */
export function fileTempoBpm(playedBpm: number, playbackRate: number): number {
  const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  if (!(playedBpm > 0) || !Number.isFinite(playedBpm)) return 0;
  // playedBpm is rounded to 0.1, and rates like 1.1 are not exact in binary.
  // Six decimals puts 132 / 1.1 back on 120 without moving a real tempo.
  return Math.round((playedBpm / rate) * 1e6) / 1e6;
}

/** One beat on the file clock, in milliseconds. */
export function beatMsAtBpm(bpm: number): number {
  if (!(bpm > 0) || !Number.isFinite(bpm)) return 0;
  return 60_000 / bpm;
}

/** One 4/4 bar on the file clock, in milliseconds. */
export function barMsAtBpm(bpm: number): number {
  const beat = beatMsAtBpm(bpm);
  return beat > 0 ? beat * 4 : 0;
}

function beatTimes(beats: readonly AnlzBeat[] | null | undefined): number[] {
  if (!beats?.length) return [];
  const times: number[] = [];
  for (const beat of beats) {
    if (!Number.isFinite(beat.timeMs) || beat.timeMs < 0) continue;
    times.push(beat.timeMs);
  }
  times.sort((left, right) => left - right);
  return times;
}

function bpmStart(playheadMs: number, barMs: number): number {
  if (!(barMs > 0)) return Math.max(0, playheadMs);
  const head = Math.max(0, playheadMs);
  return Math.floor((head + 0.001) / barMs) * barMs;
}

/** Beat at or just before the playhead. Before the grid, beats count from 0. */
function gridStart(times: readonly number[], playheadMs: number, barMs: number): number {
  const head = Math.max(0, playheadMs);
  let found: number | null = null;
  for (const time of times) {
    if (time <= head + ON_BEAT_MS) found = time;
    else break;
  }
  if (found != null) return found;
  if (barMs > 0) return bpmStart(head, barMs);
  return 0;
}

function endFromGrid(times: readonly number[], startMs: number, bars: number, barMs: number): number {
  let index = -1;
  for (let i = 0; i < times.length; i += 1) {
    const time = times[i] ?? 0;
    if (Math.abs(time - startMs) <= ON_BEAT_MS) {
      index = i;
      break;
    }
    if (time > startMs + ON_BEAT_MS) break;
  }
  if (index >= 0) {
    const target = index + bars;
    const at = times[target];
    if (at != null) return at;
    const last = times.length - 1;
    const lastTime = times[last] ?? startMs;
    const prev = last > 0 ? times[last - 1] : null;
    const step = prev != null && lastTime > prev ? lastTime - prev : barMs;
    if (step > 0) return lastTime + (target - last) * step;
  }
  if (barMs > 0) return startMs + bars * barMs;
  return startMs;
}

/**
 * File-time window for an auto loop of `bars` beats (CDJ 1 / 2 / 4 / 8).
 * A beatgrid wins: the start is the beat at or just before the playhead,
 * and the end is that many beats later on the grid. Past the stored grid the
 * last beat length continues the window.
 * With no grid, beats of the file tempo count from 0.
 * Pass the BPM you hear and the deck playbackRate. The rate turns that back
 * into the file clock, so a pitched deck loops the beats you hear.
 */
export function beatLoopWindow(input: {
  playheadMs: number;
  bars: number;
  beats?: readonly AnlzBeat[] | null;
  playedBpm: number;
  playbackRate: number;
}): BeatLoop | null {
  const bars = input.bars;
  if (!Number.isFinite(bars) || bars <= 0) return null;
  const playhead = Number.isFinite(input.playheadMs) ? input.playheadMs : 0;
  const stepMs = beatMsAtBpm(fileTempoBpm(input.playedBpm, input.playbackRate));
  const times = beatTimes(input.beats);
  if (!times.length && !(stepMs > 0)) return null;
  const startMs = times.length ? gridStart(times, playhead, stepMs) : bpmStart(playhead, stepMs);
  const endMs = times.length ? endFromGrid(times, startMs, bars, stepMs) : startMs + bars * stepMs;
  if (!(endMs > startMs) || !Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return { bars, startMs, endMs };
}

/** Keep the loop start and move the end to a new beat length. */
export function resizeBeatLoop(
  loop: { startMs: number },
  bars: number,
  clock: { beats?: readonly AnlzBeat[] | null; playedBpm: number; playbackRate: number },
): BeatLoop | null {
  if (!Number.isFinite(bars) || bars <= 0 || !Number.isFinite(loop.startMs)) return null;
  const stepMs = beatMsAtBpm(fileTempoBpm(clock.playedBpm, clock.playbackRate));
  const times = beatTimes(clock.beats);
  const endMs = times.length ? endFromGrid(times, loop.startMs, bars, stepMs) : loop.startMs + bars * stepMs;
  if (!(endMs > loop.startMs) || !Number.isFinite(endMs)) return null;
  return { bars, startMs: loop.startMs, endMs };
}

/**
 * File time after the playhead has reached the loop end.
 * The overshoot stays, so a late frame does not clip the beat.
 * Null while the playhead is still inside the window.
 */
export function wrapBeatLoop(
  playheadMs: number,
  loop: { startMs: number; endMs: number },
): number | null {
  if (!Number.isFinite(playheadMs) || !(loop.endMs > loop.startMs)) return null;
  if (playheadMs < loop.endMs) return null;
  const span = loop.endMs - loop.startMs;
  const steps = Math.floor((playheadMs - loop.startMs) / span);
  if (steps < 1) return null;
  const wrapped = playheadMs - steps * span;
  if (wrapped >= loop.endMs) return loop.startMs;
  return Math.max(loop.startMs, wrapped);
}

export type BeatLoopStep = {
  /** File time to use for this frame's clock, before adding the slip. */
  fileMs: number;
  /**
   * Add this once to the slip that keeps a shared mix clock moving.
   * Loop exit must not seek by this amount; the audible file stays at fileMs.
   */
  slipMs: number;
  /** Seek the element here. Null while the playhead is still inside. */
  seekMs: number | null;
  /** File time this seek was counted from. Pass it back next frame. */
  pending: number | null;
};

/**
 * One playback frame of a beat loop.
 * The first time the playhead crosses the end, slipMs is the whole jump.
 * While that seek is still landing, later frames do not count the jump again.
 * Passing a null loop leaves fileMs where it is: no seek, no extra slip.
 */
export function stepBeatLoop(
  fileMs: number,
  loop: { startMs: number; endMs: number } | null,
  pendingFrom: number | null,
): BeatLoopStep {
  const safe = Number.isFinite(fileMs) ? fileMs : 0;
  if (!loop || !(loop.endMs > loop.startMs)) {
    return { fileMs: safe, slipMs: 0, seekMs: null, pending: null };
  }
  const wrapped = wrapBeatLoop(safe, loop);
  if (wrapped == null) return { fileMs: safe, slipMs: 0, seekMs: null, pending: null };
  const span = loop.endMs - loop.startMs;
  if (pendingFrom != null && Number.isFinite(pendingFrom)) {
    const advanced = safe - pendingFrom;
    if (advanced >= -ON_BEAT_MS && advanced < span) {
      return { fileMs: wrapped, slipMs: 0, seekMs: wrapped, pending: safe };
    }
  }
  return { fileMs: wrapped, slipMs: safe - wrapped, seekMs: wrapped, pending: safe };
}

export type LoopRegionBox = {
  /** Left edge, as a fraction of the zoom window. */
  left: number;
  /** Width, as a fraction of the zoom window. */
  width: number;
  /** The loop start sits inside the window, so its line should draw. */
  start: boolean;
  /** The loop end sits inside the window, so its line should draw. */
  end: boolean;
};

/**
 * The part of a loop that is visible in one zoom window.
 * Fractions are of that window. An edge line is omitted when that edge is off-screen.
 * Null when the loop is off or the window misses it entirely.
 */
export function loopRegionBox(
  loop: { startMs: number; endMs: number } | null | undefined,
  viewStartMs: number,
  viewEndMs: number,
): LoopRegionBox | null {
  if (!loop || !(loop.endMs > loop.startMs)) return null;
  if (!Number.isFinite(loop.startMs) || !Number.isFinite(loop.endMs)) return null;
  const span = viewEndMs - viewStartMs;
  if (!(span > 0) || !Number.isFinite(viewStartMs) || !Number.isFinite(viewEndMs)) return null;
  const left = (loop.startMs - viewStartMs) / span;
  const right = (loop.endMs - viewStartMs) / span;
  if (!(right > 0) || !(left < 1)) return null;
  const clampedLeft = Math.max(0, left);
  const clampedRight = Math.min(1, right);
  if (!(clampedRight > clampedLeft)) return null;
  return {
    left: clampedLeft,
    width: clampedRight - clampedLeft,
    start: left >= 0 && left <= 1,
    end: right >= 0 && right <= 1,
  };
}
