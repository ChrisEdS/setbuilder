import { beatTempo } from "./beatgrid";
import { CUE_COLORS, CUE_SLOT_COUNT, MEMORY_CUE_LIMIT, type MemoryCue, type TrackCue } from "@/lib/set";

/**
 * Hot cues and, on request, the beat-grid tag inside an existing Pioneer ANLZ
 * file (PMAI, big-endian). Waveform, memory cues and phrases stay.
 */

const HOT_CUE = 1;
const MEMORY_CUE = 0;
const PCPT_LEN = 0x38;
const PCP2_LEN = 0x68;
const NAME_BYTES = 0x10;

export type AnlzCue = {
  slot: number;
  timeMs: number;
  name: string;
  /** Loop end. Absent for a point cue. */
  endMs?: number;
};

/** One beat from an existing PQTZ grid. `beat` 1 is the downbeat. */
export type AnlzBeat = {
  timeMs: number;
  beat: number;
};

type Tag = {
  kind: string;
  offset: number;
  length: number;
};

function ascii(value: string): Uint8Array {
  return Uint8Array.from(value, (char) => char.charCodeAt(0));
}

function kindAt(data: Uint8Array, offset: number): string {
  return String.fromCharCode(data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0, data[offset + 3] ?? 0);
}

function viewOf(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function listTags(data: Uint8Array): Tag[] {
  if (kindAt(data, 0) !== "PMAI" || data.length < 28) return [];
  const view = viewOf(data);
  const header = view.getUint32(4, false);
  const tags: Tag[] = [];
  let offset = header;
  while (offset + 12 <= data.length) {
    const length = view.getUint32(offset + 8, false);
    if (length < 12) break;
    // A short read still holds the start of the beat grid. Dropping that tag
    // made every long PQTZ look like "no grid".
    if (offset + length > data.length) {
      tags.push({ kind: kindAt(data, offset), offset, length: data.length - offset });
      break;
    }
    tags.push({ kind: kindAt(data, offset), offset, length });
    offset += length;
  }
  return tags;
}

function tagType(data: Uint8Array, tag: Tag): number {
  if (tag.length < 16) return -1;
  return viewOf(data).getUint32(tag.offset + 12, false);
}

function utf16be(data: Uint8Array, offset: number, bytes: number): string {
  let name = "";
  const end = Math.min(data.length, offset + bytes);
  for (let i = offset; i + 1 < end; i += 2) {
    const code = viewOf(data).getUint16(i, false);
    if (code === 0) break;
    name += String.fromCharCode(code);
  }
  return name;
}

function loopEnd(timeMs: number, end: number): number | undefined {
  if (end === 0xffffffff || !Number.isFinite(end) || end <= timeMs) return undefined;
  return end;
}

function readPcob(data: Uint8Array, tag: Tag): AnlzCue[] {
  const view = viewOf(data);
  const cues: AnlzCue[] = [];
  let offset = tag.offset + 24;
  const end = tag.offset + tag.length;
  while (offset + PCPT_LEN <= end && kindAt(data, offset) === "PCPT") {
    const length = view.getUint32(offset + 8, false);
    if (length < PCPT_LEN || offset + length > end) break;
    const hot = view.getUint32(offset + 12, false);
    const timeMs = view.getUint32(offset + 32, false);
    const endMs = loopEnd(timeMs, view.getUint32(offset + 36, false));
    const slot = hot >= 1 && hot <= CUE_SLOT_COUNT ? hot - 1 : cues.length;
    if (timeMs !== 0xffffffff) cues.push({ slot, timeMs, name: "", ...(endMs == null ? {} : { endMs }) });
    offset += length;
  }
  return cues;
}

function readPco2(data: Uint8Array, tag: Tag): AnlzCue[] {
  const view = viewOf(data);
  const cues: AnlzCue[] = [];
  let offset = tag.offset + 20;
  const end = tag.offset + tag.length;
  while (offset + 48 <= end && kindAt(data, offset) === "PCP2") {
    const length = view.getUint32(offset + 8, false);
    if (length < 48 || offset + length > end) break;
    const hot = view.getUint32(offset + 12, false);
    const timeMs = view.getUint32(offset + 20, false);
    const endMs = loopEnd(timeMs, view.getUint32(offset + 24, false));
    const nameBytes = view.getUint32(offset + 40, false);
    const name = utf16be(data, offset + 44, Math.min(nameBytes, length - 44));
    const slot = hot >= 1 && hot <= CUE_SLOT_COUNT ? hot - 1 : cues.length;
    if (timeMs !== 0xffffffff) cues.push({ slot, timeMs, name, ...(endMs == null ? {} : { endMs }) });
    offset += length;
  }
  return cues;
}

/** Path stored in the analysis file, the same Contents path as on the track. */
export function readAnlzContentPath(data: Uint8Array): string | null {
  const tag = listTags(data).find((item) => item.kind === "PPTH");
  if (!tag || tag.length < 18) return null;
  const bytes = viewOf(data).getUint32(tag.offset + 12, false);
  const path = utf16be(data, tag.offset + 16, Math.min(bytes, tag.length - 16)).trim();
  return path || null;
}

/** Point the PPTH tag at the stick Contents path and fix the file length. */
export function rewriteAnlzContentPath(data: Uint8Array, path: string): Uint8Array {
  const tag = listTags(data).find((item) => item.kind === "PPTH");
  if (!tag || !path.trim()) return data;
  const encoded = new Uint8Array(path.length * 2);
  const encodedView = new DataView(encoded.buffer);
  for (let i = 0; i < path.length; i++) encodedView.setUint16(i * 2, path.charCodeAt(i), false);
  const next = new Uint8Array(16 + encoded.length);
  const view = new DataView(next.buffer);
  next.set(ascii("PPTH"), 0);
  view.setUint32(4, 0x10, false);
  view.setUint32(8, next.length, false);
  view.setUint32(12, encoded.length, false);
  next.set(encoded, 16);
  const bytes = splice(data, tag.offset, tag.length, next);
  viewOf(bytes).setUint32(8, bytes.length, false);
  return bytes;
}

function foldAnlzPath(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\/+/, "").trim().normalize("NFC").toLowerCase();
}

/** Compare a track path with the path stored in an analysis file. */
export function anlzPathsMatch(trackPath: string, storedPath: string): boolean {
  const left = foldAnlzPath(trackPath);
  const right = foldAnlzPath(storedPath);
  if (!left || !right) return false;
  if (left === right) return true;
  const shorter = left.length < right.length ? left : right;
  const longer = shorter === left ? right : left;
  return shorter.length >= 12 && longer.endsWith(shorter);
}

/**
 * Beat times already stored in this analysis file.
 * Returns null when the file has no beat-grid tag. Does not change the file.
 */
export function readAnlzBeatGrid(data: Uint8Array): AnlzBeat[] | null {
  const tag = listTags(data).find((item) => item.kind === "PQTZ");
  if (!tag || tag.length < 32) return null;
  const view = viewOf(data);
  const count = view.getUint32(tag.offset + 20, false);
  if (count > 100_000) return null;
  const beats: AnlzBeat[] = [];
  let offset = tag.offset + 24;
  const end = tag.offset + tag.length;
  for (let index = 0; index < count && offset + 8 <= end; index += 1) {
    const beat = view.getUint16(offset, false);
    const timeMs = view.getUint32(offset + 4, false);
    if (beat >= 1 && beat <= 4) beats.push({ timeMs, beat });
    offset += 8;
  }
  return beats;
}

function pqtzTag(beats: readonly AnlzBeat[]): Uint8Array {
  const tag = new Uint8Array(24 + beats.length * 8);
  const view = new DataView(tag.buffer);
  tag.set(ascii("PQTZ"), 0);
  view.setUint32(4, 0x18, false);
  view.setUint32(8, tag.length, false);
  view.setUint32(16, 0x00080000, false);
  view.setUint32(20, beats.length, false);
  for (let index = 0; index < beats.length; index += 1) {
    const beat = beats[index];
    if (!beat) continue;
    const next = beats[index + 1]?.timeMs ?? beat.timeMs;
    const previous = beats[index - 1]?.timeMs ?? beat.timeMs;
    const gap = Math.max(1, index + 1 < beats.length ? next - beat.timeMs : beat.timeMs - previous);
    const tempo = beatTempo(gap);
    const offset = 24 + index * 8;
    view.setUint16(offset, beat.beat, false);
    view.setUint16(offset + 2, tempo, false);
    view.setUint32(offset + 4, beat.timeMs, false);
  }
  return tag;
}

/**
 * Replace every PQTZ tag with this grid and fix the file length.
 * A file with no beat-grid tag is left unchanged.
 */
export function replaceAnlzBeatGrid(
  data: Uint8Array,
  beats: readonly AnlzBeat[],
): { bytes: Uint8Array; wrote: boolean } {
  if (!beats.length) return { bytes: data, wrote: false };
  const tags = listTags(data).filter((tag) => tag.kind === "PQTZ");
  if (!tags.length) return { bytes: data, wrote: false };
  const next = pqtzTag(beats);
  let bytes = data;
  for (const tag of [...tags].sort((left, right) => right.offset - left.offset)) {
    bytes = splice(bytes, tag.offset, tag.length, next);
  }
  viewOf(bytes).setUint32(8, bytes.length, false);
  return { bytes, wrote: true };
}

/**
 * Point the two known PQT2 header times at the first new beats with those
 * beat numbers. The rest of the tag stays. Returns null when there is no
 * such header, or a beat number has no match.
 */
export function anchorAnlzGrid(data: Uint8Array, beats: readonly AnlzBeat[]): Uint8Array | null {
  const tags = listTags(data).filter(
    (tag) => tag.kind === "PQT2" && tag.length >= 40 && viewOf(data).getUint32(tag.offset + 4, false) === 0x38,
  );
  if (!tags.length) return null;
  const updates: Array<{ offset: number; timeMs: number }> = [];
  const view = viewOf(data);
  for (const tag of tags) {
    const first = view.getUint16(tag.offset + 24, false);
    const second = view.getUint16(tag.offset + 32, false);
    if (first < 1 || first > 4 || second < 1 || second > 4) return null;
    const firstTime = beats.find((beat) => beat.beat === first)?.timeMs;
    const secondTime = beats.find((beat) => beat.beat === second)?.timeMs;
    if (firstTime == null || secondTime == null) return null;
    updates.push({ offset: tag.offset + 28, timeMs: firstTime }, { offset: tag.offset + 36, timeMs: secondTime });
  }
  const bytes = data.slice();
  const next = viewOf(bytes);
  for (const update of updates) next.setUint32(update.offset, update.timeMs, false);
  return bytes;
}

const BAR_EDGE_MS = 40;

/**
 * One bar forward or back, landing on a downbeat.
 * A press on a downbeat leaves that beat. Between beats, left is the previous
 * downbeat and right is the next. The ends of the track are the limits.
 * With no downbeat in the grid, the time stays put.
 */
export function barJump(
  timeMs: number,
  durationMs: number,
  beats: readonly AnlzBeat[],
  direction: 1 | -1,
): number {
  const span = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  const now = Math.min(span, Math.max(0, Number.isFinite(timeMs) ? timeMs : 0));
  let hasDownbeat = false;
  for (let index = 0; index < beats.length; index += 1) {
    if (beats[index]?.beat === 1) {
      hasDownbeat = true;
      break;
    }
  }
  if (!hasDownbeat) return now;
  if (direction > 0) {
    for (let index = 0; index < beats.length; index += 1) {
      const beat = beats[index];
      if (beat && beat.beat === 1 && beat.timeMs > now + BAR_EDGE_MS) return Math.min(span, beat.timeMs);
    }
    return span;
  }
  for (let index = beats.length - 1; index >= 0; index -= 1) {
    const beat = beats[index];
    if (beat && beat.beat === 1 && beat.timeMs < now - BAR_EDGE_MS) return Math.max(0, beat.timeMs);
  }
  return 0;
}

/** Nearest beat 1. Other beats are ignored. The original time stays when there is no downbeat. */
export function nearestDownbeat(timeMs: number, beats: readonly AnlzBeat[]): number {
  if (!beats.length || !Number.isFinite(timeMs)) return timeMs;
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((beats[mid]?.timeMs ?? 0) < timeMs) lo = mid + 1;
    else hi = mid;
  }
  let best = timeMs;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let index = Math.max(0, lo - 16); index <= Math.min(beats.length - 1, lo + 16); index += 1) {
    const beat = beats[index];
    if (!beat || beat.beat !== 1) continue;
    const dist = Math.abs(beat.timeMs - timeMs);
    if (dist < bestDist) {
      bestDist = dist;
      best = beat.timeMs;
    }
  }
  return best;
}

/** Cue time. Quantize lands on the nearest downbeat. Off keeps the time that was asked for. */
export function snapCueTime(timeMs: number, beats: readonly AnlzBeat[], quantize: boolean): number {
  if (!quantize) return timeMs;
  return nearestDownbeat(timeMs, beats);
}

export type StructureCueLabel =
  | "start"
  | "entry"
  | "build"
  | "verse"
  | "drop"
  | "dropEnd"
  | "drop2"
  | "break"
  | "bridge"
  | "outro";

export type StructureCue = {
  slot: number;
  timeMs: number;
  label: StructureCueLabel;
};

/** Mix-in map (first click) vs section-exit map (second click). */
export type StructurePass = "play" | "skip";

const PAD_COUNT = 8;
const LANDMARK_GAP_BARS = 4;
const FILL_BARS = 16;
/** Mix-in stays in the first 90 s. Club intros change every 16 bars; 32 bars is ~60 s. */
const OPEN_LATE_MS = 90_000;
const PLAY_OPEN_BARS = [32, 48, 16, 64];
const SKIP_OPEN_BARS = [48, 64, 32, 16];

type CueCandidate = {
  timeMs: number;
  label: StructureCueLabel;
  priority: number;
};

function phraseRole(name: PhraseName): "intro" | "verse" | "up" | "down" | "chorus" | "outro" | "other" {
  if (name.startsWith("intro")) return "intro";
  if (name.startsWith("verse")) return "verse";
  if (name.startsWith("up")) return "up";
  if (name === "down") return "down";
  if (name.startsWith("chorus")) return "chorus";
  if (name.startsWith("outro")) return "outro";
  return "other";
}

/** Length of the bar that contains this time. Falls back to four beat steps. */
function barSpanMs(timeMs: number, beats: readonly AnlzBeat[]): number {
  let previous = -1;
  let gap = 0;
  for (let index = 0; index < beats.length; index += 1) {
    const beat = beats[index];
    if (!beat || beat.beat !== 1) continue;
    if (previous >= 0) {
      gap = beat.timeMs - previous;
      if (beat.timeMs > timeMs) return Math.max(1, gap);
    }
    previous = beat.timeMs;
  }
  if (gap > 0) return gap;
  if (beats.length >= 2) return Math.max(1, ((beats[1]?.timeMs ?? 0) - (beats[0]?.timeMs ?? 0)) * 4);
  return 1;
}

function tooClose(left: number, right: number, beats: readonly AnlzBeat[], bars: number): boolean {
  return Math.abs(left - right) < barSpanMs(Math.min(left, right), beats) * bars;
}

function dedupeCandidates(items: CueCandidate[]): CueCandidate[] {
  const byTime = new Map<number, CueCandidate>();
  for (const item of items) {
    const existing = byTime.get(item.timeMs);
    if (!existing || item.priority > existing.priority) byTime.set(item.timeMs, item);
  }
  return [...byTime.values()];
}

function snapCandidates(items: CueCandidate[], beats: readonly AnlzBeat[], quantize: boolean): CueCandidate[] {
  return dedupeCandidates(
    items
      .filter((item) => Number.isFinite(item.timeMs))
      .map((item) => ({
        ...item,
        timeMs: snapCueTime(Math.round(item.timeMs), beats, quantize),
      })),
  );
}

function pickLandmarks(
  items: CueCandidate[],
  beats: readonly AnlzBeat[],
  reserved: readonly CueCandidate[],
  limit: number,
): CueCandidate[] {
  const placed: CueCandidate[] = [...reserved];
  const ordered = [...items].sort((a, b) => b.priority - a.priority || a.timeMs - b.timeMs);
  for (const cue of ordered) {
    if (placed.length >= limit) break;
    if (placed.some((other) => tooClose(cue.timeMs, other.timeMs, beats, LANDMARK_GAP_BARS))) continue;
    placed.push(cue);
  }
  return placed;
}

function labelAt(timeMs: number, phrases: readonly AnlzPhrase[]): StructureCueLabel {
  const phrase = phrases.find((item) => timeMs >= item.timeMs && timeMs < item.endMs);
  if (!phrase) return "verse";
  const role = phraseRole(phrase.name);
  if (role === "up") return "build";
  if (role === "down") return "break";
  if (role === "chorus") return "drop";
  if (role === "intro") return "entry";
  if (phrase.name === "bridge") return "bridge";
  if (role === "outro") return "verse";
  return "verse";
}

function lastDownbeat(beats: readonly AnlzBeat[], fallback: number): number {
  return beats.reduce((max, beat) => (beat.beat === 1 ? Math.max(max, beat.timeMs) : max), fallback);
}

/** 16-bar markers in the biggest gaps so the pads cover the whole track. Outro stays last. */
function fillToTrack(
  placed: CueCandidate[],
  endMs: number,
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  quantize: boolean,
  limit: number,
): CueCandidate[] {
  const startMs = placed[0]?.timeMs ?? 0;
  const bar = barSpanMs(startMs, beats);
  const step = bar * FILL_BARS;
  if (!(step > 0) || placed.length >= limit) return placed;
  const fills: CueCandidate[] = [];
  for (let time = startMs + step; time < endMs; time += step) {
    const snapped = snapCueTime(Math.round(time), beats, quantize);
    if (snapped <= startMs || snapped >= endMs) continue;
    if (placed.some((cue) => cue.timeMs === snapped) || fills.some((cue) => cue.timeMs === snapped)) continue;
    fills.push({ timeMs: snapped, label: labelAt(snapped, phrases), priority: 10 });
  }
  const next = [...placed];
  while (next.length < limit && fills.length) {
    next.sort((a, b) => a.timeMs - b.timeMs);
    let best: CueCandidate | null = null;
    let bestGap = 0;
    for (const fill of fills) {
      if (next.some((cue) => tooClose(fill.timeMs, cue.timeMs, beats, LANDMARK_GAP_BARS))) continue;
      const earlier = next.reduce((max, cue) => (cue.timeMs < fill.timeMs ? Math.max(max, cue.timeMs) : max), startMs);
      const later = next.reduce((min, cue) => (cue.timeMs > fill.timeMs ? Math.min(min, cue.timeMs) : min), endMs);
      const gap = later - earlier;
      if (gap > bestGap) {
        bestGap = gap;
        best = fill;
      }
    }
    if (!best) break;
    next.push(best);
    fills.splice(fills.indexOf(best), 1);
  }
  return next;
}

function toPads(placed: CueCandidate[]): StructureCue[] {
  return [...placed]
    .sort((a, b) => a.timeMs - b.timeMs)
    .map((cue, slot) => ({ slot, timeMs: cue.timeMs, label: cue.label }));
}

/** Last build that starts before the first drop. That is the usual 8/16-bar mix phrase. */
function lastBuildBefore(phrases: readonly AnlzPhrase[], dropMs: number | null): number | null {
  let time: number | null = null;
  for (const phrase of phrases) {
    if (phraseRole(phrase.name) !== "up") continue;
    if (dropMs != null && phrase.timeMs >= dropMs) continue;
    time = phrase.timeMs;
  }
  return time;
}

function snapOpen(timeMs: number, beats: readonly AnlzBeat[], quantize: boolean): number {
  return snapCueTime(Math.round(timeMs), beats, quantize);
}

/**
 * Mix-in: end of intro or first verse when that is still in the first 90 s.
 * A longer intro lands on 32 or 48 bars (Tobander / NI: skip the long intro).
 */
function mixInTime(
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  startMs: number,
  quantize: boolean,
  pass: StructurePass,
): number | null {
  const bar = barSpanMs(startMs, beats);
  const after = startMs + bar;
  const latest = Math.min(OPEN_LATE_MS, lastDownbeat(beats, startMs));
  if (!(after < latest)) return null;
  const outroMs = phrases.find((phrase) => phraseRole(phrase.name) === "outro")?.timeMs ?? null;
  const inWindow = (timeMs: number) => timeMs > after && timeMs <= latest && timeMs !== outroMs;
  if (pass === "skip") {
    const chorus = phrases.find((phrase) => phraseRole(phrase.name) === "chorus");
    if (chorus && inWindow(chorus.timeMs)) return snapOpen(chorus.timeMs, beats, quantize);
    for (const bars of SKIP_OPEN_BARS) {
      const time = startMs + bars * bar;
      if (inWindow(time)) return snapOpen(time, beats, quantize);
    }
    return null;
  }
  const intro = phrases.find((phrase) => phraseRole(phrase.name) === "intro");
  if (intro && inWindow(intro.endMs)) return snapOpen(intro.endMs, beats, quantize);
  const verse = phrases.find((phrase) => phraseRole(phrase.name) === "verse");
  if (verse && inWindow(verse.timeMs)) return snapOpen(verse.timeMs, beats, quantize);
  for (const bars of PLAY_OPEN_BARS) {
    const time = startMs + bars * bar;
    if (inWindow(time)) return snapOpen(time, beats, quantize);
  }
  return null;
}

function openingCues(
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  quantize: boolean,
  pass: StructurePass,
): CueCandidate[] {
  const first = beats.find((beat) => beat.beat === 1)?.timeMs ?? 0;
  const start = snapCueTime(Math.round(first), beats, quantize);
  const reserved: CueCandidate[] = [{ timeMs: start, label: "start", priority: 200 }];
  const entry = mixInTime(phrases, beats, start, quantize, pass);
  if (entry != null && entry !== start) {
    reserved.push({ timeMs: entry, label: "entry", priority: 190 });
  }
  return reserved;
}

function outroCue(
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  startMs: number,
  quantize: boolean,
): CueCandidate | null {
  const named = phrases.find((phrase) => phraseRole(phrase.name) === "outro");
  const bar = barSpanMs(startMs, beats);
  const last = lastDownbeat(beats, startMs);
  const totalBars = bar > 0 ? last / bar : 0;
  const back = Math.min(16, Math.max(4, Math.floor(totalBars / 4)));
  const fallback = last - back * bar;
  const raw = named?.timeMs ?? fallback;
  if (!Number.isFinite(raw) || raw <= startMs) return null;
  const time = snapOpen(Math.max(raw, startMs + 4 * bar), beats, quantize);
  if (time <= startMs || time >= last + bar) return null;
  return { timeMs: time, label: "outro", priority: 180 };
}

/** Section starts: drop, break, second drop, bridge. */
function playCandidates(phrases: readonly AnlzPhrase[]): CueCandidate[] {
  const verses = phrases.filter((phrase) => phraseRole(phrase.name) === "verse");
  const choruses = phrases.filter((phrase) => phraseRole(phrase.name) === "chorus");
  const down = phrases.find((phrase) => phraseRole(phrase.name) === "down");
  const bridge = phrases.find((phrase) => phrase.name === "bridge");
  const firstChorus = choruses[0];
  const build = lastBuildBefore(phrases, firstChorus?.timeMs ?? null);
  const items: CueCandidate[] = [];
  if (build != null) items.push({ timeMs: build, label: "build", priority: 75 });
  if (verses[1]) items.push({ timeMs: verses[1].timeMs, label: "verse", priority: 40 });
  else if (verses[0]) items.push({ timeMs: verses[0].timeMs, label: "verse", priority: 40 });
  if (firstChorus) items.push({ timeMs: firstChorus.timeMs, label: "drop", priority: 100 });
  if (choruses[1]) items.push({ timeMs: choruses[1].timeMs, label: "drop2", priority: 90 });
  if (down) items.push({ timeMs: down.timeMs, label: "break", priority: 60 });
  if (bridge) items.push({ timeMs: bridge.timeMs, label: "bridge", priority: 55 });
  return items;
}

/** Section exits: drop end, break exit, last hook. */
function skipCandidates(phrases: readonly AnlzPhrase[]): CueCandidate[] {
  const choruses = phrases.filter((phrase) => phraseRole(phrase.name) === "chorus");
  const down = phrases.find((phrase) => phraseRole(phrase.name) === "down");
  const bridge = phrases.find((phrase) => phrase.name === "bridge");
  const lastChorus = choruses[choruses.length - 1];
  const items: CueCandidate[] = [];
  if (choruses[0]) items.push({ timeMs: choruses[0].endMs, label: "dropEnd", priority: 100 });
  if (down) items.push({ timeMs: down.endMs, label: "break", priority: 80 });
  if (lastChorus && lastChorus !== choruses[0]) {
    items.push({ timeMs: lastChorus.timeMs, label: "drop2", priority: 90 });
  }
  if (bridge) items.push({ timeMs: bridge.endMs, label: "bridge", priority: 55 });
  return items;
}

/**
 * Hot cues from the Native Instruments and Tobander maps.
 * First click: mix-in at intro end / 32 bars, then section starts.
 * Second click: later mix-in (48 bars or first drop), then section exits.
 * A is the first downbeat. Outro is always the last pad. Empty pads fill on
 * 16-bar marks so the map covers the track. No phrases means no cues.
 */
export function structureCues(
  phrases: readonly AnlzPhrase[] | null | undefined,
  beats: readonly AnlzBeat[],
  quantize: boolean,
  pass: StructurePass = "play",
): StructureCue[] {
  if (!phrases?.length) return [];
  const opening = openingCues(phrases, beats, quantize, pass);
  const startMs = opening[0]?.timeMs ?? 0;
  const outro = outroCue(phrases, beats, startMs, quantize);
  const bodyLimit = outro ? PAD_COUNT - 1 : PAD_COUNT;
  const middle = snapCandidates(pass === "skip" ? skipCandidates(phrases) : playCandidates(phrases), beats, quantize).filter(
    (cue) => cue.timeMs > startMs && (outro == null || cue.timeMs < outro.timeMs),
  );
  const picked = pickLandmarks(middle, beats, opening, bodyLimit);
  const filled = fillToTrack(picked, outro?.timeMs ?? lastDownbeat(beats, startMs), phrases, beats, quantize, bodyLimit);
  if (outro && !filled.some((cue) => cue.timeMs === outro.timeMs)) filled.push(outro);
  return toPads(filled);
}

export const GRID_NUDGE_MS = 5;

/**
 * Move every stored beat by the same amount. Beat numbers and tempo stay.
 * A step that would put a beat before 0 is refused.
 */
export function shiftBeatTimes(beats: readonly AnlzBeat[], deltaMs: number): AnlzBeat[] | null {
  if (!beats.length || !Number.isFinite(deltaMs)) return null;
  const delta = Math.round(deltaMs);
  if (beats.some((beat) => beat.timeMs + delta < 0 || beat.timeMs + delta > 0xffffffff)) return null;
  return beats.map((beat) => ({ beat: beat.beat, timeMs: beat.timeMs + delta }));
}

/**
 * Shift the stored grid so its first downbeat sits on this time.
 * Beat numbers and the gaps stay. A step before 0 is refused.
 */
export function placeFirstDownbeat(beats: readonly AnlzBeat[], timeMs: number): AnlzBeat[] | null {
  if (!Number.isFinite(timeMs)) return null;
  const target = Math.round(timeMs);
  const first = beats.find((beat) => beat.beat === 1);
  if (!first || target < 0) return null;
  return shiftBeatTimes(beats, target - first.timeMs);
}

const PHRASE_MASK = [0xcb, 0xe1, 0xee, 0xfa, 0xe5, 0xee, 0xad, 0xee, 0xe9, 0xd2, 0xe9, 0xeb, 0xe1, 0xe9, 0xf3, 0xe8, 0xe9, 0xf4, 0xe1];

export type PhraseName =
  | "intro"
  | "intro1"
  | "intro2"
  | "up1"
  | "up2"
  | "up3"
  | "down"
  | "chorus"
  | "chorus1"
  | "chorus2"
  | "outro"
  | "outro1"
  | "outro2"
  | "verse1"
  | "verse2"
  | "verse3"
  | "verse4"
  | "verse5"
  | "verse6"
  | "bridge";

/** One rekordbox phrase. `beat` is the 1-based index into the PQTZ grid. */
export type AnlzPhrase = {
  beat: number;
  endBeat: number;
  timeMs: number;
  endMs: number;
  name: PhraseName;
};

export function phraseName(mood: number, kind: number, k1: number, k2: number, k3: number): PhraseName | null {
  if (mood === 1) {
    if (kind === 1) return k1 === 1 ? "intro1" : "intro2";
    if (kind === 2) return k2 === 1 ? "up3" : k3 === 1 ? "up2" : "up1";
    if (kind === 3) return "down";
    if (kind === 5) return k1 === 1 ? "chorus2" : "chorus1";
    if (kind === 6) return k1 === 1 ? "outro1" : "outro2";
    return null;
  }
  const mid: Partial<Record<number, PhraseName>> = {
    1: "intro",
    2: "verse1",
    3: "verse2",
    4: "verse3",
    5: "verse4",
    6: "verse5",
    7: "verse6",
    8: "bridge",
    9: "chorus",
    10: "outro",
  };
  if (mood === 2) return mid[kind] ?? null;
  if (mood === 3) {
    if (kind === 1) return "intro";
    if (kind >= 2 && kind <= 4) return "verse1";
    if (kind >= 5 && kind <= 7) return "verse2";
    if (kind === 8) return "bridge";
    if (kind === 9) return "chorus";
    if (kind === 10) return "outro";
  }
  return null;
}

function beatTime(beats: readonly AnlzBeat[], beat: number): number | null {
  if (!Number.isInteger(beat) || beat < 1 || beat > beats.length) return null;
  return beats[beat - 1]?.timeMs ?? null;
}

/** Place phrase starts on the current grid. The bands follow a grid shift. */
export function phrasesOnGrid(
  phrases: readonly Pick<AnlzPhrase, "beat" | "endBeat" | "name">[],
  beats: readonly AnlzBeat[],
): AnlzPhrase[] | null {
  if (!phrases.length || !beats.length) return null;
  const placed: AnlzPhrase[] = [];
  for (let index = 0; index < phrases.length; index += 1) {
    const phrase = phrases[index];
    if (!phrase) return null;
    const timeMs = beatTime(beats, phrase.beat);
    const endMs = beatTime(beats, phrase.endBeat);
    if (timeMs == null || endMs == null || endMs <= timeMs) return null;
    if (index > 0 && phrase.beat <= (phrases[index - 1]?.beat ?? 0)) return null;
    placed.push({ beat: phrase.beat, endBeat: phrase.endBeat, timeMs, endMs, name: phrase.name });
  }
  return placed;
}

function unmaskPssi(tag: Uint8Array, count: number): Uint8Array {
  const mask = PHRASE_MASK.map((byte) => (byte + count) & 0xff);
  const out = tag.slice();
  for (let index = 18; index < out.length; index += 1) {
    out[index] = (out[index] ?? 0) ^ (mask[(index - 18) % mask.length] ?? 0);
  }
  return out;
}

function phrasesFromTag(tag: Uint8Array, beats: readonly AnlzBeat[]): AnlzPhrase[] | null {
  if (tag.length < 32) return null;
  const view = viewOf(tag);
  const entryBytes = view.getUint32(12, false);
  const count = view.getUint16(16, false);
  if (entryBytes !== 24 || count < 1 || count > 64 || 32 + count * 24 > tag.length) return null;
  const mood = view.getUint16(18, false);
  const endBeat = view.getUint16(26, false);
  if (mood < 1 || mood > 3) return null;
  const raw: Array<Pick<AnlzPhrase, "beat" | "endBeat" | "name">> = [];
  for (let index = 0; index < count; index += 1) {
    const offset = 32 + index * 24;
    const beat = view.getUint16(offset + 2, false);
    const kind = view.getUint16(offset + 4, false);
    const name = phraseName(mood, kind, tag[offset + 7] ?? 0, tag[offset + 9] ?? 0, tag[offset + 19] ?? 0);
    if (!name) return null;
    const nextBeat = index + 1 < count ? view.getUint16(offset + 24 + 2, false) : endBeat;
    raw.push({ beat, endBeat: nextBeat, name });
  }
  return phrasesOnGrid(raw, beats);
}

/**
 * Phrases rekordbox already stored in PSSI.
 * Exported files XOR the body. A tag that does not come out as rising beat indexes is ignored.
 */
export function readAnlzPhrases(data: Uint8Array, beats: readonly AnlzBeat[]): AnlzPhrase[] | null {
  const tagInfo = listTags(data).find((item) => item.kind === "PSSI");
  if (!tagInfo || !beats.length) return null;
  const tag = data.subarray(tagInfo.offset, tagInfo.offset + tagInfo.length);
  const plain = phrasesFromTag(tag, beats);
  if (plain) return plain;
  const count = tag.length >= 18 ? viewOf(tag).getUint16(16, false) : 0;
  if (count < 1 || count > 64) return null;
  return phrasesFromTag(unmaskPssi(tag, count), beats);
}

function gridTimeOffsets(data: Uint8Array): number[] | null {
  const offsets: number[] = [];
  for (const tag of listTags(data)) {
    if (tag.kind === "PQTZ") {
      if (tag.length < 24) return null;
      const view = viewOf(data);
      const count = view.getUint32(tag.offset + 20, false);
      if (count < 1 || count > 100_000 || tag.offset + 24 + count * 8 > tag.offset + tag.length) return null;
      for (let index = 0; index < count; index += 1) offsets.push(tag.offset + 24 + index * 8 + 4);
    }
    if (tag.kind === "PQT2" && tag.length >= 40 && viewOf(data).getUint32(tag.offset + 4, false) === 0x38) {
      const view = viewOf(data);
      const first = view.getUint16(tag.offset + 24, false);
      const second = view.getUint16(tag.offset + 32, false);
      if (first >= 1 && first <= 4 && second >= 1 && second <= 4) {
        offsets.push(tag.offset + 28, tag.offset + 36);
      }
    }
  }
  return offsets.length ? offsets : null;
}

/**
 * Add one delta to every PQTZ time, and to the two time anchors in a PQT2 header.
 * The unknown PQT2 body is left as it was. A negative time refuses the whole shift.
 */
export function shiftAnlzGrid(
  dat: Uint8Array,
  ext: Uint8Array | null,
  deltaMs: number,
): { dat: Uint8Array; ext: Uint8Array | null } | null {
  if (!Number.isFinite(deltaMs)) return null;
  const delta = Math.round(deltaMs);
  const nextDat = dat.slice();
  const nextExt = ext ? ext.slice() : null;
  const datOffsets = gridTimeOffsets(nextDat);
  const extOffsets = nextExt ? (gridTimeOffsets(nextExt) ?? []) : [];
  if (!datOffsets) return null;
  const pairs: Array<[Uint8Array, number[]]> = [[nextDat, datOffsets]];
  if (nextExt) pairs.push([nextExt, extOffsets]);
  for (const [bytes, times] of pairs) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (const at of times) {
      const time = view.getUint32(at, false) + delta;
      if (time < 0 || time > 0xffffffff) return null;
    }
  }
  for (const [bytes, times] of pairs) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (const at of times) view.setUint32(at, view.getUint32(at, false) + delta, false);
  }
  return { dat: nextDat, ext: nextExt };
}

/** Even beats from a BPM, phase at the start. Used only when no stored grid exists. */
export function beatsFromBpm(bpm: number, durationMs: number): AnlzBeat[] {
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240 || durationMs <= 0) return [];
  const step = 60_000 / bpm;
  const beats: AnlzBeat[] = [];
  for (let index = 0, time = 0; time <= durationMs && index < 8_000; index += 1, time += step) {
    beats.push({ timeMs: Math.round(time), beat: (index % 4) + 1 });
  }
  return beats;
}

/** Hot cues already stored in this analysis file. Names come from PCO2 when it exists. */
export function readAnlzHotCues(data: Uint8Array): AnlzCue[] {
  const tags = listTags(data);
  const named = tags.filter((tag) => tag.kind === "PCO2" && tagType(data, tag) === HOT_CUE);
  const plain = tags.filter((tag) => tag.kind === "PCOB" && tagType(data, tag) === HOT_CUE);
  const fromNamed = named.flatMap((tag) => readPco2(data, tag));
  if (fromNamed.length) return fromNamed.slice(0, CUE_SLOT_COUNT);
  return plain.flatMap((tag) => readPcob(data, tag)).slice(0, CUE_SLOT_COUNT);
}

function prepare(cues: AnlzCue[]): AnlzCue[] {
  const used = new Set<number>();
  const next: AnlzCue[] = [];
  for (const cue of [...cues].sort((a, b) => a.slot - b.slot)) {
    const slot = Math.floor(cue.slot);
    const timeMs = Math.round(cue.timeMs);
    if (slot < 0 || slot >= CUE_SLOT_COUNT || used.has(slot)) continue;
    if (!Number.isFinite(timeMs) || timeMs < 0) continue;
    used.add(slot);
    const endMs = Math.round(cue.endMs ?? NaN);
    const stored: AnlzCue = { slot, timeMs, name: cue.name.trim().slice(0, 24) };
    if (Number.isFinite(endMs) && endMs > timeMs) stored.endMs = endMs;
    next.push(stored);
  }
  return next;
}

function pcptEntry(cue: AnlzCue): Uint8Array {
  const entry = new Uint8Array(PCPT_LEN);
  const view = new DataView(entry.buffer);
  entry.set(ascii("PCPT"), 0);
  view.setUint32(4, 0x1c, false);
  view.setUint32(8, PCPT_LEN, false);
  view.setUint32(12, cue.slot + 1, false);
  view.setUint32(20, 0x00010000, false);
  view.setUint32(24, 0xffffffff, false);
  view.setUint32(28, 0x010003e8, false);
  view.setUint32(32, cue.timeMs, false);
  view.setUint32(36, cue.endMs != null && cue.endMs > cue.timeMs ? cue.endMs : 0xffffffff, false);
  return entry;
}

function pcobTag(cues: AnlzCue[]): Uint8Array {
  const len = 24 + cues.length * PCPT_LEN;
  const tag = new Uint8Array(len);
  const view = new DataView(tag.buffer);
  tag.set(ascii("PCOB"), 0);
  view.setUint32(4, 0x18, false);
  view.setUint32(8, len, false);
  view.setUint32(12, HOT_CUE, false);
  view.setUint32(16, cues.length, false);
  view.setUint32(20, 0xffffffff, false);
  cues.forEach((cue, index) => tag.set(pcptEntry(cue), 24 + index * PCPT_LEN));
  return tag;
}

/**
 * Rekordbox palette index for each pad, the nearest hue to `CUE_COLORS`.
 * Gold is 0x21 so pad D stays off the orange pad.
 * A CDJ lights the pad from the RGB bytes after this index.
 * Index 0, or a red byte left on its own, lights every set pad red.
 */
const HOT_CUE_COLOR_CODE = [0x13, 0x31, 0x04, 0x21, 0x3c, 0x32, 0x0c, 0x25] as const;

function writeHotCueColor(view: DataView, slot: number): void {
  const hex = CUE_COLORS[slot] ?? CUE_COLORS[0];
  const at = 44 + NAME_BYTES;
  view.setUint8(at, HOT_CUE_COLOR_CODE[slot] ?? HOT_CUE_COLOR_CODE[0]);
  view.setUint8(at + 1, Number.parseInt(hex.slice(1, 3), 16));
  view.setUint8(at + 2, Number.parseInt(hex.slice(3, 5), 16));
  view.setUint8(at + 3, Number.parseInt(hex.slice(5, 7), 16));
}

function pcp2Entry(cue: AnlzCue): Uint8Array {
  const entry = new Uint8Array(PCP2_LEN);
  const view = new DataView(entry.buffer);
  entry.set(ascii("PCP2"), 0);
  view.setUint32(4, 0x10, false);
  view.setUint32(8, PCP2_LEN, false);
  view.setUint32(12, cue.slot + 1, false);
  view.setUint32(16, 0x010003e8, false);
  view.setUint32(20, cue.timeMs, false);
  view.setUint32(24, cue.endMs != null && cue.endMs > cue.timeMs ? cue.endMs : 0xffffffff, false);
  view.setUint32(28, 0x00010000, false);
  view.setUint32(40, NAME_BYTES, false);
  const name = (cue.name || `Cue ${cue.slot + 1}`).slice(0, 7);
  for (let i = 0; i < name.length; i += 1) {
    view.setUint16(44 + i * 2, name.charCodeAt(i), false);
  }
  writeHotCueColor(view, cue.slot);
  return entry;
}

function pco2Tag(cues: AnlzCue[]): Uint8Array {
  const len = 20 + cues.length * PCP2_LEN;
  const tag = new Uint8Array(len);
  const view = new DataView(tag.buffer);
  tag.set(ascii("PCO2"), 0);
  view.setUint32(4, 0x14, false);
  view.setUint32(8, len, false);
  view.setUint32(12, HOT_CUE, false);
  view.setUint32(16, cues.length << 16, false);
  cues.forEach((cue, index) => tag.set(pcp2Entry(cue), 20 + index * PCP2_LEN));
  return tag;
}

function splice(data: Uint8Array, offset: number, length: number, next: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length - length + next.length);
  out.set(data.subarray(0, offset), 0);
  out.set(next, offset);
  out.set(data.subarray(offset + length), offset + next.length);
  return out;
}

/**
 * Replace every hot-cue tag (PCOB and PCO2, type 1) and fix the file length.
 * Returns the original bytes when this file has no hot-cue tag to update.
 */
export function writeAnlzHotCues(data: Uint8Array, cues: AnlzCue[]): { bytes: Uint8Array; wrote: boolean } {
  const hot = listTags(data).filter(
    (tag) => (tag.kind === "PCOB" || tag.kind === "PCO2") && tagType(data, tag) === HOT_CUE,
  );
  if (!hot.length) return { bytes: data, wrote: false };
  const prepared = prepare(cues);
  let bytes = data;
  for (const tag of [...hot].sort((a, b) => b.offset - a.offset)) {
    const next = tag.kind === "PCO2" ? pco2Tag(prepared) : pcobTag(prepared);
    bytes = splice(bytes, tag.offset, tag.length, next);
  }
  viewOf(bytes).setUint32(8, bytes.length, false);
  return { bytes, wrote: true };
}

export function cuesMatch(left: readonly AnlzCue[], right: readonly AnlzCue[]): boolean {
  if (left.length !== right.length) return false;
  const bySlot = (cues: readonly AnlzCue[]) => [...cues].sort((a, b) => a.slot - b.slot);
  return bySlot(left).every((cue, index) => {
    const other = bySlot(right)[index];
    if (!other) return false;
    const end = cue.endMs != null && cue.endMs > cue.timeMs ? cue.endMs : 0xffffffff;
    const otherEnd = other.endMs != null && other.endMs > other.timeMs ? other.endMs : 0xffffffff;
    return cue.slot === other.slot && cue.timeMs === other.timeMs && end === otherEnd;
  });
}

export function toTrackCues(cues: readonly AnlzCue[]): TrackCue[] {
  return cues.map((cue) => ({
    slot: cue.slot,
    timeMs: cue.timeMs,
    name: cue.name,
    ...(cue.endMs != null && cue.endMs > cue.timeMs ? { endMs: cue.endMs } : {}),
  }));
}

function prepareMemory(cues: readonly MemoryCue[]): MemoryCue[] {
  const next: MemoryCue[] = [];
  for (const cue of cues) {
    const timeMs = Math.round(cue.timeMs);
    if (!Number.isFinite(timeMs) || timeMs < 0 || timeMs > 0xffffffff) continue;
    next.push({ timeMs, name: cue.name.trim().slice(0, 24) });
    if (next.length >= MEMORY_CUE_LIMIT) break;
  }
  next.sort((left, right) => left.timeMs - right.timeMs || left.name.localeCompare(right.name));
  return next;
}

function readMemoryPcob(data: Uint8Array, tag: Tag): MemoryCue[] {
  const view = viewOf(data);
  const cues: MemoryCue[] = [];
  let offset = tag.offset + 24;
  const end = tag.offset + tag.length;
  while (offset + PCPT_LEN <= end && kindAt(data, offset) === "PCPT" && cues.length < MEMORY_CUE_LIMIT) {
    const length = view.getUint32(offset + 8, false);
    if (length < PCPT_LEN || offset + length > end) break;
    const timeMs = view.getUint32(offset + 32, false);
    if (timeMs !== 0xffffffff) cues.push({ timeMs, name: "" });
    offset += length;
  }
  return cues;
}

function readMemoryPco2(data: Uint8Array, tag: Tag): MemoryCue[] {
  const view = viewOf(data);
  const cues: MemoryCue[] = [];
  let offset = tag.offset + 20;
  const end = tag.offset + tag.length;
  while (offset + 48 <= end && kindAt(data, offset) === "PCP2" && cues.length < MEMORY_CUE_LIMIT) {
    const length = view.getUint32(offset + 8, false);
    if (length < 48 || offset + length > end) break;
    const timeMs = view.getUint32(offset + 20, false);
    const nameBytes = view.getUint32(offset + 40, false);
    const name = utf16be(data, offset + 44, Math.min(nameBytes, length - 44));
    if (timeMs !== 0xffffffff) cues.push({ timeMs, name });
    offset += length;
  }
  return cues;
}

/** Memory cues (cue-list type 0). Hot cues are left unread. */
export function readAnlzMemoryCues(data: Uint8Array): MemoryCue[] | null {
  if (kindAt(data, 0) !== "PMAI") return null;
  const tags = listTags(data);
  const named = tags.filter((tag) => tag.kind === "PCO2" && tagType(data, tag) === MEMORY_CUE);
  const plain = tags.filter((tag) => tag.kind === "PCOB" && tagType(data, tag) === MEMORY_CUE);
  if (named.length) return named.flatMap((tag) => readMemoryPco2(data, tag)).slice(0, MEMORY_CUE_LIMIT);
  return plain.flatMap((tag) => readMemoryPcob(data, tag)).slice(0, MEMORY_CUE_LIMIT);
}

function memoryPcpt(cue: MemoryCue): Uint8Array {
  const entry = new Uint8Array(PCPT_LEN);
  const view = new DataView(entry.buffer);
  entry.set(ascii("PCPT"), 0);
  view.setUint32(4, 0x1c, false);
  view.setUint32(8, PCPT_LEN, false);
  view.setUint32(12, 0, false);
  view.setUint32(20, 0x00010000, false);
  view.setUint32(24, 0xffffffff, false);
  view.setUint32(28, 0x010003e8, false);
  view.setUint32(32, cue.timeMs, false);
  view.setUint32(36, 0xffffffff, false);
  return entry;
}

function memoryPcp2(cue: MemoryCue): Uint8Array {
  const entry = new Uint8Array(PCP2_LEN);
  const view = new DataView(entry.buffer);
  entry.set(ascii("PCP2"), 0);
  view.setUint32(4, 0x10, false);
  view.setUint32(8, PCP2_LEN, false);
  view.setUint32(12, 0, false);
  view.setUint32(16, 0x010003e8, false);
  view.setUint32(20, cue.timeMs, false);
  view.setUint32(24, 0xffffffff, false);
  view.setUint32(28, 0x00010000, false);
  view.setUint32(40, NAME_BYTES, false);
  const name = cue.name.slice(0, 7);
  for (let index = 0; index < name.length; index += 1) {
    view.setUint16(44 + index * 2, name.charCodeAt(index), false);
  }
  return entry;
}

function memoryPcob(cues: readonly MemoryCue[]): Uint8Array {
  const len = 24 + cues.length * PCPT_LEN;
  const tag = new Uint8Array(len);
  const view = new DataView(tag.buffer);
  tag.set(ascii("PCOB"), 0);
  view.setUint32(4, 0x18, false);
  view.setUint32(8, len, false);
  view.setUint32(12, MEMORY_CUE, false);
  view.setUint32(16, cues.length, false);
  view.setUint32(20, 0xffffffff, false);
  cues.forEach((cue, index) => tag.set(memoryPcpt(cue), 24 + index * PCPT_LEN));
  return tag;
}

function memoryPco2(cues: readonly MemoryCue[]): Uint8Array {
  const len = 20 + cues.length * PCP2_LEN;
  const tag = new Uint8Array(len);
  const view = new DataView(tag.buffer);
  tag.set(ascii("PCO2"), 0);
  view.setUint32(4, 0x14, false);
  view.setUint32(8, len, false);
  view.setUint32(12, MEMORY_CUE, false);
  view.setUint32(16, cues.length << 16, false);
  cues.forEach((cue, index) => tag.set(memoryPcp2(cue), 20 + index * PCP2_LEN));
  return tag;
}

function appendTag(data: Uint8Array, tag: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + tag.length);
  out.set(data, 0);
  out.set(tag, data.length);
  return out;
}

/**
 * Replace memory-cue tags only (type 0). Hot cues and every other section stay.
 * A file with no memory tag gains one at the end. An empty list does not invent a tag.
 */
export function writeAnlzMemoryCues(
  data: Uint8Array,
  cues: readonly MemoryCue[],
): { bytes: Uint8Array; wrote: boolean } {
  if (kindAt(data, 0) !== "PMAI") return { bytes: data, wrote: false };
  const prepared = prepareMemory(cues);
  const memory = listTags(data).filter(
    (tag) => (tag.kind === "PCOB" || tag.kind === "PCO2") && tagType(data, tag) === MEMORY_CUE,
  );
  if (!memory.length) {
    if (!prepared.length) return { bytes: data, wrote: false };
    let bytes = appendTag(data, memoryPcob(prepared));
    const named = prepared.some((cue) => cue.name.length > 0) || listTags(data).some((tag) => tag.kind === "PCO2");
    if (named) bytes = appendTag(bytes, memoryPco2(prepared));
    viewOf(bytes).setUint32(8, bytes.length, false);
    return { bytes, wrote: true };
  }
  let bytes = data;
  for (const tag of [...memory].sort((left, right) => right.offset - left.offset)) {
    const next = tag.kind === "PCO2" ? memoryPco2(prepared) : memoryPcob(prepared);
    bytes = splice(bytes, tag.offset, tag.length, next);
  }
  const hasNamed = listTags(bytes).some((tag) => tag.kind === "PCO2" && tagType(bytes, tag) === MEMORY_CUE);
  if (!hasNamed && prepared.some((cue) => cue.name.length > 0)) bytes = appendTag(bytes, memoryPco2(prepared));
  viewOf(bytes).setUint32(8, bytes.length, false);
  return { bytes, wrote: true };
}

export function memoryMatch(left: readonly MemoryCue[], right: readonly MemoryCue[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((cue, index) => cue.timeMs === right[index]?.timeMs && cue.name === right[index]?.name);
}
