/**
 * Ways to reorder a set inside each phase. Roles stay as given;
 * only the played order in Open → Release changes.
 * Non-excluded Alternatives are promoted in reorderDraft before this runs.
 *
 * Techniques follow Mixed In Key / Camelot community practice:
 * harmonic path, one-step energy, energy arcs, BPM ramps and neighbor chains,
 * Camelot journey, and peak groove/impact waves.
 */

import {
  harmonicRelation,
  normalizeCamelot,
  orderByHarmonicPath,
  parseBpm,
} from "@/lib/harmonic";
import { orderByPerfectHarmony } from "@/lib/perfect-harmony";
import type { SetPhaseId } from "@/lib/set";

export const SET_SORTS = [
  "perfect",
  "perfectPins",
  "harmonic",
  "gentle",
  "energy",
  "roller",
  "tempo",
  "pulse",
  "journey",
  "waves",
] as const;

export type SetSortTechnique = (typeof SET_SORTS)[number];

type Sortable = {
  id?: string;
  keyCamelot: string;
  bpm: string;
  energyLevel?: number;
  energy?: number;
  /** Used by Waves to alternate groove ↔ impact (anchor). */
  role?: string;
};

/**
 * Perfect-harmony reorder of mid-pins only: pin slot indices stay, non-pins
 * between them stay put, opener/closer are not mid-pins and are left alone.
 * Needs at least two pinned tracks in `tracks`; otherwise returns a copy.
 */
export function orderPinnedSlotsOnly<T extends Sortable & { id: string }>(
  tracks: T[],
  pinnedIds: Iterable<string>,
): T[] {
  const pinSet = new Set(
    [...pinnedIds].map((id) => id.trim()).filter(Boolean),
  );
  if (pinSet.size === 0 || tracks.length <= 1) return [...tracks];

  const slotIndexes: number[] = [];
  const pinned: T[] = [];
  tracks.forEach((track, index) => {
    if (!pinSet.has(track.id)) return;
    slotIndexes.push(index);
    pinned.push(track);
  });
  if (pinned.length <= 1) return [...tracks];

  const ordered = orderByPerfectHarmony(pinned);
  const next = [...tracks];
  slotIndexes.forEach((slot, i) => {
    next[slot] = ordered[i];
  });
  return next;
}

/**
 * Put pinned tracks back on the indexes they had in `before`.
 * Everyone else keeps the order `sorted` gave them, filling the free slots.
 * A pin that is new to the lineup (not in `before`) is left in that sorted order.
 */
export function holdPinnedIndexes<T extends { id: string }>(
  before: readonly T[],
  sorted: readonly T[],
  pinnedIds: Iterable<string>,
): T[] {
  const pins = new Set([...pinnedIds].map((id) => id.trim()).filter(Boolean));
  if (!pins.size || sorted.length === 0) return [...sorted];
  const beforeIndex = new Map(before.map((track, index) => [track.id, index]));
  const byId = new Map(sorted.map((track) => [track.id, track]));
  const placed = new Map<number, T>();
  const placedIds = new Set<string>();
  for (const id of pins) {
    const slot = beforeIndex.get(id);
    const track = byId.get(id);
    if (slot == null || !track || slot >= sorted.length || placed.has(slot)) continue;
    placed.set(slot, track);
    placedIds.add(id);
  }
  if (!placed.size) return [...sorted];
  const floating = sorted.filter((track) => !placedIds.has(track.id));
  let cursor = 0;
  return sorted.map((_, index) => {
    const held = placed.get(index);
    if (held) return held;
    const next = floating[cursor];
    cursor += 1;
    return next;
  });
}

/**
 * If a sort left an unsorted track on its old index, swap it with another
 * track that is allowed to move. Opener, closer and pins stay put.
 * A track the sort already moved is left where the sort put it.
 */
export function releaseUnsortedIndexes<T extends { id: string }>(
  before: readonly T[],
  sorted: readonly T[],
  unsortedIds: Iterable<string>,
  lockedIds: Iterable<string>,
): T[] {
  const unsorted = new Set([...unsortedIds].map((id) => id.trim()).filter(Boolean));
  const locked = new Set([...lockedIds].map((id) => id.trim()).filter(Boolean));
  if (!unsorted.size) return [...sorted];
  const next = [...sorted];
  const beforeIndex = new Map(before.map((track, index) => [track.id, index]));
  for (const id of unsorted) {
    if (locked.has(id)) continue;
    const was = beforeIndex.get(id);
    const now = next.findIndex((track) => track.id === id);
    if (was == null || now < 0 || now !== was) continue;
    const swapAt = next.findIndex(
      (track, index) => index !== now && !locked.has(track.id),
    );
    if (swapAt < 0) continue;
    const displaced = next[swapAt];
    next[swapAt] = next[now];
    next[now] = displaced;
  }
  return next;
}

export function orderPhase<T extends Sortable>(
  tracks: T[],
  phase: SetPhaseId,
  technique: SetSortTechnique,
): T[] {
  const rise = phase !== "release";
  switch (technique) {
    case "perfect":
      // Global perfect mode is handled in reorderDraft; per-phase fallback.
      return orderByPerfectHarmony(
        tracks.map((track, index) => ({ ...track, id: track.id ?? `t${index}` })),
      );
    case "perfectPins":
      // Handled in reorderDraft (pin slots across the whole performance).
      return tracks;
    case "harmonic":
      return orderByHarmonicPath(tracks, rise);
    case "gentle":
      return orderByGentleEnergy(tracks, rise);
    case "energy":
      return orderByEnergy(tracks, rise);
    case "roller":
      return orderByEnergyRoller(tracks, phase);
    case "tempo":
      return orderByTempo(tracks, rise);
    case "pulse":
      return orderByTempoPulse(tracks, rise);
    case "journey":
      return orderByCamelotJourney(tracks);
    case "waves":
      return orderByWaves(tracks, phase);
  }
}

function energyValue(track: Sortable): number | null {
  if (track.energyLevel != null) return track.energyLevel;
  if (track.energy != null) return track.energy * 10;
  return null;
}

function cmpMissing(a: number | null, b: number | null): number | null {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return null;
}

function camelotNumber(input: string): number | null {
  const code = normalizeCamelot(input);
  if (!code) return null;
  return Number(code.slice(0, -1));
}

function camelotMode(input: string): string | null {
  const code = normalizeCamelot(input);
  if (!code) return null;
  return code.slice(-1);
}

/** Clockwise steps on the Camelot wheel (0–11). */
function clockwise(from: number, to: number): number {
  return (to - from + 12) % 12;
}

/**
 * Energy primary; Camelot key clusters equal-energy ties; BPM last.
 * Matches the “Key is only the tie-breaker” sort hint.
 */
export function orderByEnergy<T extends Sortable>(tracks: T[], rise = true): T[] {
  return [...tracks].sort((a, b) => {
    const missing = cmpMissing(energyValue(a), energyValue(b));
    if (missing != null) return missing;
    const delta = (energyValue(a) as number) - (energyValue(b) as number);
    if (delta !== 0) return rise ? delta : -delta;

    const numA = camelotNumber(a.keyCamelot);
    const numB = camelotNumber(b.keyCamelot);
    const keyMissing = cmpMissing(numA, numB);
    if (keyMissing != null) return keyMissing;
    if (numA !== numB) return (numA as number) - (numB as number);
    const modeA = camelotMode(a.keyCamelot) ?? "";
    const modeB = camelotMode(b.keyCamelot) ?? "";
    if (modeA !== modeB) return modeA.localeCompare(modeB);

    const bpmA = parseBpm(a.bpm);
    const bpmB = parseBpm(b.bpm);
    const bpmMissing = cmpMissing(bpmA, bpmB);
    if (bpmMissing != null) return bpmMissing;
    const bpm = (bpmA as number) - (bpmB as number);
    return rise ? bpm : -bpm;
  });
}

/**
 * BPM ramp from the current first track. That track stays — it is the phase
 * opener — and the next track is the smallest step that still follows the
 * phase (up, or down in Release). A full sort of the other tempos would
 * forget this track once the set pins it back at the front. Missing BPM stays
 * at the end and is never treated as 0. Equal tempo prefers lower energy.
 */
export function orderByTempo<T extends Sortable>(tracks: T[], rise = true): T[] {
  if (tracks.length <= 1) return tracks;
  const remaining = [...tracks];
  const ordered: T[] = [remaining.shift()!];

  while (remaining.length) {
    const prevBpm = parseBpm(ordered[ordered.length - 1].bpm);
    let bestIdx = 0;
    let bestCost = Number.POSITIVE_INFINITY;
    let bestEnergy = Number.POSITIVE_INFINITY;

    remaining.forEach((candidate, index) => {
      const nextBpm = parseBpm(candidate.bpm);
      let cost: number;
      if (nextBpm == null) {
        cost = 1_000_000;
      } else if (prevBpm == null) {
        cost = rise ? nextBpm : -nextBpm;
      } else {
        const forward = rise ? nextBpm - prevBpm : prevBpm - nextBpm;
        if (forward > 0) cost = forward;
        else if (forward === 0) cost = 10_000;
        else cost = 20_000 + Math.abs(nextBpm - prevBpm);
      }
      // Missing tempos keep their relative order. Known ties prefer lower energy;
      // a blank energy is not 0 — it sorts after known values, like a missing BPM.
      const energy =
        nextBpm == null ? index : (energyValue(candidate) ?? Number.POSITIVE_INFINITY);
      if (cost < bestCost || (cost === bestCost && energy < bestEnergy)) {
        bestCost = cost;
        bestEnergy = energy;
        bestIdx = index;
      }
    });

    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * Mixed In Key: move energy one level at a time. Keeps the opener, then greedily
 * picks the remaining track with the smallest |Δenergy|, preferring a +1/−1
 * step in the phase direction over flat or larger jumps.
 */
export function orderByGentleEnergy<T extends Sortable>(
  tracks: T[],
  rise = true,
): T[] {
  if (tracks.length <= 1) return tracks;
  const remaining = [...tracks];
  const ordered: T[] = [remaining.shift()!];

  while (remaining.length) {
    const prev = ordered[ordered.length - 1];
    const prevE = energyValue(prev);
    let bestIdx = 0;
    let best = Number.POSITIVE_INFINITY;

    remaining.forEach((candidate, index) => {
      const nextE = energyValue(candidate);
      let cost: number;
      if (prevE == null || nextE == null) {
        cost = 40;
      } else {
        const step = nextE - prevE;
        const abs = Math.abs(step);
        if (abs === 0) cost = 1.2;
        else if (abs === 1) cost = (step > 0) === rise ? 0 : 0.55;
        else if (abs === 2) cost = (step > 0) === rise ? 6 : 8;
        else cost = 20 + abs * 3;
      }
      const prevBpm = parseBpm(prev.bpm);
      const nextBpm = parseBpm(candidate.bpm);
      if (prevBpm != null && nextBpm != null) {
        cost += Math.abs(nextBpm - prevBpm) * 0.02;
      } else if (prevBpm != null || nextBpm != null) {
        // Missing BPM must not beat a same-energy neighbour with a known tempo.
        cost += 0.5;
      }
      // Prefer mixable keys when energy cost ties.
      const relation = harmonicRelation(prev.keyCamelot, candidate.keyCamelot);
      if (relation === "clash") cost += 2.5;
      else if (relation === "contrast") cost += 1.2;
      else if (relation === "same" || relation === "relative") cost -= 0.15;
      else if (relation === "adjacent") cost -= 0.08;
      if (cost < best) {
        best = cost;
        bestIdx = index;
      }
    });
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * BPM neighbor chain (±2–4 preferred). Keeps the opener, then picks the closest
 * BPM that still leans with the phase — classic “stay in the pocket” mixing.
 */
export function orderByTempoPulse<T extends Sortable>(
  tracks: T[],
  rise = true,
): T[] {
  if (tracks.length <= 1) return tracks;
  const remaining = [...tracks];
  const ordered: T[] = [remaining.shift()!];

  while (remaining.length) {
    const prev = ordered[ordered.length - 1];
    const prevBpm = parseBpm(prev.bpm);
    let bestIdx = 0;
    let best = Number.POSITIVE_INFINITY;

    remaining.forEach((candidate, index) => {
      const nextBpm = parseBpm(candidate.bpm);
      let cost: number;
      if (prevBpm == null || nextBpm == null) {
        cost = 50;
      } else {
        const delta = nextBpm - prevBpm;
        const abs = Math.abs(delta);
        cost = abs;
        if (abs <= 2) cost -= 0.4;
        else if (abs <= 4) cost -= 0.15;
        else if (abs > 6) cost += abs * 0.25;
        if (delta !== 0 && (delta > 0) === rise) cost -= 0.35;
        else if (delta !== 0) cost += 0.2;
      }
      const ePrev = energyValue(prev);
      const eNext = energyValue(candidate);
      if (ePrev != null && eNext != null) {
        cost += Math.abs(eNext - ePrev) * 0.05;
      }
      if (cost < best) {
        best = cost;
        bestIdx = index;
      }
    });
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * Mixed In Key energy arc: climb, dip about two levels, climb again to the
 * high point. Only Peak gets the dip; Open/Lift/Rise climb, Release falls.
 */
export function orderByEnergyRoller<T extends Sortable>(
  tracks: T[],
  phase: SetPhaseId,
): T[] {
  if (phase === "release") return orderByEnergy(tracks, false);
  if (phase !== "peak") return orderByEnergy(tracks, true);

  const ranked = orderByEnergy(tracks, true);
  const n = ranked.length;
  if (n < 4) return ranked;

  const valleyCount = Math.min(2, Math.max(1, Math.floor(n / 4)));
  const valleyIdx = Math.min(
    Math.floor(n * 0.3),
    n - valleyCount - 1,
  );
  const valley = ranked.slice(valleyIdx, valleyIdx + valleyCount);
  const withoutValley = [
    ...ranked.slice(0, valleyIdx),
    ...ranked.slice(valleyIdx + valleyCount),
  ];
  const mid = Math.ceil(withoutValley.length / 2);
  return [
    ...withoutValley.slice(0, mid),
    ...valley,
    ...withoutValley.slice(mid),
  ];
}

/**
 * Walk the Camelot wheel clockwise instead of clustering the same key.
 * Same-key stacking is penalized; +1 adjacent is preferred.
 */
export function orderByCamelotJourney<T extends Sortable>(tracks: T[]): T[] {
  if (tracks.length <= 1) return tracks;
  const remaining = [...tracks];
  const ordered: T[] = [remaining.shift()!];

  while (remaining.length) {
    const prev = ordered[ordered.length - 1];
    const prevNum = camelotNumber(prev.keyCamelot);
    let bestIdx = 0;
    let best = Number.POSITIVE_INFINITY;
    remaining.forEach((candidate, index) => {
      const relation = harmonicRelation(prev.keyCamelot, candidate.keyCamelot);
      const num = camelotNumber(candidate.keyCamelot);
      let score = 80;
      if (prevNum != null && num != null) {
        const spin = clockwise(prevNum, num);
        if (relation === "adjacent" && spin === 1) score = 0;
        else if (relation === "relative") score = 0.5;
        else if (relation === "energyBoost" && spin === 1) score = 1.2;
        else if (relation === "adjacent" && spin === 11) score = 2.2;
        else if (relation === "same") score = 3.5;
        else if (relation === "energyBoost") score = 2.5 + spin * 0.15;
        else if (relation === "contrast") score = 12 + spin;
        else if (relation === "clash") score = 40 + spin;
        else score = spin + 0.6;
      }
      if (score < best) {
        best = score;
        bestIdx = index;
      }
    });
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }
  return ordered;
}

/**
 * Peak: groove and impact (anchor) alternate when roles are set;
 * otherwise low/high energy interleave. Other phases follow energy of the slot.
 */
export function orderByWaves<T extends Sortable>(tracks: T[], phase: SetPhaseId): T[] {
  if (phase === "release") return orderByEnergy(tracks, false);
  if (phase !== "peak") return orderByEnergy(tracks, true);

  const grooves = tracks.filter((track) => track.role === "groove");
  const impacts = tracks.filter((track) => track.role === "anchor");
  const others = tracks.filter(
    (track) => track.role !== "groove" && track.role !== "anchor",
  );

  if (grooves.length > 0 && impacts.length > 0) {
    const g = orderByEnergy(grooves, true);
    const i = orderByEnergy(impacts, true);
    const o = orderByEnergy(others, true);
    const out: T[] = [];
    let gi = 0;
    let ii = 0;
    let takeImpact = false;
    while (gi < g.length || ii < i.length) {
      if (takeImpact && ii < i.length) out.push(i[ii++]);
      else if (!takeImpact && gi < g.length) out.push(g[gi++]);
      else if (ii < i.length) out.push(i[ii++]);
      else out.push(g[gi++]);
      takeImpact = !takeImpact;
    }
    // Sprinkle remaining roles into the middle by energy order.
    for (const track of o) {
      const mid = Math.min(out.length, Math.max(1, Math.floor(out.length / 2)));
      out.splice(mid, 0, track);
    }
    return out;
  }

  const ranked = orderByEnergy(tracks, true);
  const out: T[] = [];
  let low = 0;
  let high = ranked.length - 1;
  let takeHigh = false;
  while (low <= high) {
    out.push(ranked[takeHigh ? high-- : low++]);
    takeHigh = !takeHigh;
  }
  return out;
}
