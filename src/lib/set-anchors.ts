/**
 * Explicit set opener (first performance track) and closer (last).
 * Sort and extract call applySetAnchors so pins survive reordering.
 */

import { harmonicRelation } from "@/lib/harmonic";
import type { SetDraft, SetTrack } from "@/lib/set";

function energyOf(track: SetTrack): number {
  if (track.energyLevel != null) return track.energyLevel;
  return 99;
}

/** Prefer low energy + a known key — a warm open, not a peak. */
export function suggestOpenerId(tracks: SetTrack[]): string | null {
  const pool = tracks.filter((track) => track.role !== "safety");
  if (!pool.length) return null;
  const open = pool.filter((track) => track.phase === "open");
  const candidates = open.length ? open : pool.slice(0, Math.min(4, pool.length));
  const ranked = [...candidates].sort((a, b) => {
    const keyA = a.keyCamelot?.trim() ? 0 : 1;
    const keyB = b.keyCamelot?.trim() ? 0 : 1;
    if (keyA !== keyB) return keyA - keyB;
    return energyOf(a) - energyOf(b);
  });
  return ranked[0]?.id ?? null;
}

/** Prefer a release-phase track with room to land — not the loudest peak. */
export function suggestCloserId(tracks: SetTrack[]): string | null {
  const pool = tracks.filter((track) => track.role !== "safety");
  if (!pool.length) return null;
  if (pool.length === 1) return pool[0].id;
  const release = pool.filter((track) => track.phase === "release");
  const candidates = release.length
    ? release
    : pool.slice(Math.max(0, pool.length - 4));
  const ranked = [...candidates].sort((a, b) => energyOf(a) - energyOf(b));
  const pick = ranked[0];
  return pick?.id ?? pool[pool.length - 1].id;
}

export function withSuggestedAnchors(draft: SetDraft): SetDraft {
  const openerId = draft.openerId ?? suggestOpenerId(draft.tracks);
  const closerId = draft.closerId ?? suggestCloserId(draft.tracks);
  return applySetAnchors({ ...draft, openerId, closerId });
}

/**
 * Move start/end tracks to the performance ends (phase open / release).
 * Does not write openerId/closerId — used after sort so positional ends stay
 * without silently creating pins.
 */
export function lockPerformanceEnds(
  performance: SetTrack[],
  startId: string | null,
  endId: string | null,
): SetTrack[] {
  if (!performance.length || (!startId && !endId)) return performance;

  let opener = startId
    ? performance.find((track) => track.id === startId) ?? null
    : null;
  const closer = endId
    ? performance.find((track) => track.id === endId) ?? null
    : null;

  // Prefer distinct ends when both ids collide on a multi-track set.
  if (opener && closer && opener.id === closer.id && performance.length > 1) {
    opener = null;
  }

  const middle = performance.filter(
    (track) => track.id !== opener?.id && track.id !== closer?.id,
  );

  const nextPerf: SetTrack[] = [];
  if (opener) {
    nextPerf.push({
      ...opener,
      phase: "open",
      role: opener.role === "safety" ? "groove" : opener.role,
    });
  }
  nextPerf.push(...middle);
  if (closer && closer.id !== opener?.id) {
    nextPerf.push({
      ...closer,
      phase: "release",
      role: closer.role === "safety" ? "groove" : closer.role,
    });
  }
  return nextPerf;
}

/**
 * Move pinned opener to performance start (phase open) and closer to the end
 * (phase release). Same id for both only works with a one-track set.
 */
export function applySetAnchors(draft: SetDraft): SetDraft {
  const openerId = draft.openerId?.trim() || null;
  const closerId = draft.closerId?.trim() || null;
  if (!openerId && !closerId) return draft;

  const performance = draft.tracks.filter((track) => track.role !== "safety");
  const safeties = draft.tracks.filter((track) => track.role === "safety");
  if (!performance.length) return draft;

  const nextPerf = lockPerformanceEnds(performance, openerId, closerId);

  // Drop pins that no longer exist; clear opener when it collided with closer.
  let nextOpenerId: string | null =
    openerId && performance.some((track) => track.id === openerId)
      ? openerId
      : null;
  const nextCloserId: string | null =
    closerId && performance.some((track) => track.id === closerId)
      ? closerId
      : null;
  if (
    nextOpenerId &&
    nextCloserId &&
    nextOpenerId === nextCloserId &&
    performance.length > 1
  ) {
    nextOpenerId = null;
  }

  const withRelations = nextPerf.map((track, index, arr) => {
    const prev = index > 0 ? arr[index - 1] : null;
    return {
      ...track,
      harmonicFromPrev: prev
        ? harmonicRelation(prev.keyCamelot, track.keyCamelot)
        : "unknown",
    };
  });

  return {
    ...draft,
    openerId: nextOpenerId,
    closerId: nextCloserId,
    tracks: [...withRelations, ...safeties],
  };
}

/** Drop blank ids, duplicates, and any id that is already the opener or closer. */
export function withoutEndPins(
  ids: string[] | undefined,
  openerId: string | null | undefined,
  closerId: string | null | undefined,
): string[] | undefined {
  const drop = new Set(
    [openerId, closerId]
      .map((id) => id?.trim())
      .filter((id): id is string => Boolean(id)),
  );
  const next: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const id = raw.trim();
    if (!id || drop.has(id) || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next.length ? next : undefined;
}

/** Drop blank ids and duplicates. Shared by exclude and unsort lists. */
export function normalizeIdList(ids: string[] | undefined): string[] | undefined {
  const next: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next.length ? next : undefined;
}

/** Drop blank ids and duplicates (exclude list — no end-pin filtering). */
export function normalizeExcludedIds(ids: string[] | undefined): string[] | undefined {
  return normalizeIdList(ids);
}

/** Same cleanup as exclude ids. A released slot, not a ban and not a pin. */
export function normalizeUnsortedIds(ids: string[] | undefined): string[] | undefined {
  return normalizeIdList(ids);
}

/** Same cleanup as exclude ids. Membership without a slot lock. */
export function normalizeKeptIds(ids: string[] | undefined): string[] | undefined {
  return normalizeIdList(ids);
}

/** Drop ids that stay in the set (exclude ↔ pin/keep mutual exclusion). */
export function withoutKeepPins(
  ids: string[] | undefined,
  draft: Pick<SetDraft, "openerId" | "closerId" | "pinnedIds" | "keptIds">,
): string[] | undefined {
  const drop = keepInSetIds(draft);
  const next: string[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const id = raw.trim();
    if (!id || drop.has(id) || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next.length ? next : undefined;
}

/** Opener, closer, mid-pins, and kept tracks: these stay in the performance. */
export function keepInSetIds(
  draft: Pick<SetDraft, "openerId" | "closerId" | "pinnedIds" | "keptIds">,
): Set<string> {
  const ids = new Set<string>();
  for (const raw of [
    draft.openerId,
    draft.closerId,
    ...(draft.pinnedIds ?? []),
    ...(draft.keptIds ?? []),
  ]) {
    const id = raw?.trim();
    if (id) ids.add(id);
  }
  return ids;
}

/** Tracks that must not enter / stay in the performance. */
export function excludedSetIds(
  draft: Pick<SetDraft, "excludedIds">,
): Set<string> {
  const ids = new Set<string>();
  for (const raw of draft.excludedIds ?? []) {
    const id = raw?.trim();
    if (id) ids.add(id);
  }
  return ids;
}

function sameIdList(left: string[] | undefined, right: string[] | undefined): boolean {
  const a = left ?? [];
  const b = right ?? [];
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/**
 * Drop opener/closer/pin/keep/unsort ids that are not in the track list,
 * and excluded ids that are in neither the tracks nor the playlist pool.
 * Membership lists stay mutually exclusive.
 */
export function pruneDeadAnchors(draft: SetDraft): SetDraft {
  const trackIds = new Set(draft.tracks.map((track) => track.id));
  const poolIds = new Set((draft.sourcePool ?? []).map((track) => track.id));
  const openerRaw = draft.openerId?.trim() || null;
  const closerRaw = draft.closerId?.trim() || null;
  const openerId = openerRaw && trackIds.has(openerRaw) ? openerRaw : null;
  const closerId = closerRaw && trackIds.has(closerRaw) ? closerRaw : null;
  const pinnedIds = withoutEndPins(
    (draft.pinnedIds ?? []).filter((id) => trackIds.has(id)),
    openerId,
    closerId,
  );
  const keptIds = normalizeKeptIds(
    (draft.keptIds ?? []).filter(
      (id) =>
        trackIds.has(id) &&
        id !== openerId &&
        id !== closerId &&
        !(pinnedIds ?? []).includes(id),
    ),
  );
  const excludedIds = withoutKeepPins(
    normalizeExcludedIds(
      (draft.excludedIds ?? []).filter((id) => trackIds.has(id) || poolIds.has(id)),
    ),
    { openerId, closerId, pinnedIds, keptIds },
  );
  const taken = new Set<string>([
    ...(openerId ? [openerId] : []),
    ...(closerId ? [closerId] : []),
    ...(pinnedIds ?? []),
    ...(keptIds ?? []),
    ...(excludedIds ?? []),
  ]);
  const unsortedIds = normalizeUnsortedIds(
    (draft.unsortedIds ?? []).filter((id) => trackIds.has(id) && !taken.has(id)),
  );
  const protectedIds = keepInSetIds({ openerId, closerId, pinnedIds, keptIds });
  const outIds = new Set(excludedIds ?? []);
  let tracksChanged = false;
  const tracks = draft.tracks.map((track) => {
    if (protectedIds.has(track.id) && track.role === "safety") {
      tracksChanged = true;
      return { ...track, role: "groove" as const };
    }
    if (outIds.has(track.id) && track.role !== "safety") {
      tracksChanged = true;
      return { ...track, role: "safety" as const };
    }
    return track;
  });
  if (
    !tracksChanged &&
    openerId === (draft.openerId?.trim() || null) &&
    closerId === (draft.closerId?.trim() || null) &&
    sameIdList(pinnedIds, draft.pinnedIds) &&
    sameIdList(keptIds, draft.keptIds) &&
    sameIdList(excludedIds, draft.excludedIds) &&
    sameIdList(unsortedIds, draft.unsortedIds)
  ) {
    return draft;
  }
  return {
    ...draft,
    openerId,
    closerId,
    pinnedIds,
    keptIds,
    excludedIds,
    unsortedIds,
    tracks,
  };
}

/**
 * Move an Alternative into the performance before or after a played track.
 * Without a relative id, appends at the end of the performance (before safeties).
 * Keeps phase; safety becomes groove. Optional mid-pin.
 */
export function placeInPerformance(
  draft: SetDraft,
  trackId: string,
  opts: {
    beforeId?: string | null;
    afterId?: string | null;
    pin?: boolean;
  } = {},
): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const source = draft.tracks.find((track) => track.id === id);
  if (!source) return draft;

  const promoted: SetTrack = {
    ...source,
    role: source.role === "safety" ? "groove" : source.role,
    why: source.role === "safety" ? "" : source.why,
  };

  const others = draft.tracks.filter((track) => track.id !== id);
  let performance = others.filter((track) => track.role !== "safety");
  const safeties = others.filter((track) => track.role === "safety");

  const beforeId = opts.beforeId?.trim() || null;
  const afterId = opts.afterId?.trim() || null;
  const relativeId = beforeId ?? afterId;
  if (relativeId) {
    const at = performance.findIndex((track) => track.id === relativeId);
    if (at >= 0) {
      const insertAt = beforeId ? at : at + 1;
      performance = [
        ...performance.slice(0, insertAt),
        promoted,
        ...performance.slice(insertAt),
      ];
    } else {
      performance = [...performance, promoted];
    }
  } else {
    performance = [...performance, promoted];
  }

  let openerId = draft.openerId ?? null;
  let closerId = draft.closerId ?? null;
  let pinnedIds = draft.pinnedIds;
  let keptIds = draft.keptIds;
  if (opts.pin) {
    openerId = openerId === id ? null : openerId;
    closerId = closerId === id ? null : closerId;
    pinnedIds = withoutEndPins(
      [...(draft.pinnedIds ?? []).filter((item) => item !== id), id],
      openerId,
      closerId,
    );
    keptIds = normalizeKeptIds(draft.keptIds?.filter((item) => item !== id));
  }

  return applySetAnchors({
    ...draft,
    openerId,
    closerId,
    pinnedIds,
    keptIds,
    // Bringing a track into the set clears exclude on that id.
    excludedIds: normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id)),
    // A chosen slot is no longer "resort this".
    unsortedIds: normalizeUnsortedIds(draft.unsortedIds?.filter((item) => item !== id)),
    tracks: [...performance, ...safeties],
  });
}

/**
 * Keep the track in the set through trim and reshuffle, without locking the slot.
 * Sorting may move it. Clears pin, exclude, and the resort flag on that id.
 * Calling again drops the membership flag. An Alternative is brought into the set.
 */
export function toggleKeep(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const current = draft.keptIds ?? [];
  if (current.includes(id)) {
    return { ...draft, keptIds: normalizeKeptIds(current.filter((item) => item !== id)) };
  }
  const track = draft.tracks.find((item) => item.id === id);
  const base = track?.role === "safety" ? placeInPerformance(draft, id) : draft;
  const openerId = base.openerId === id ? null : base.openerId ?? null;
  const closerId = base.closerId === id ? null : base.closerId ?? null;
  return {
    ...base,
    openerId,
    closerId,
    pinnedIds: withoutEndPins(
      base.pinnedIds?.filter((item) => item !== id),
      openerId,
      closerId,
    ),
    keptIds: normalizeKeptIds([...(base.keptIds ?? []).filter((item) => item !== id), id]),
    excludedIds: normalizeExcludedIds(base.excludedIds?.filter((item) => item !== id)),
    unsortedIds: normalizeUnsortedIds(base.unsortedIds?.filter((item) => item !== id)),
  };
}

/** Pin this slot. Sorting must not move the track, and trim must not drop it. */
export function toggleKeepPin(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const current = draft.pinnedIds ?? [];
  if (current.includes(id)) {
    return { ...draft, pinnedIds: withoutEndPins(current.filter((item) => item !== id), null, null) };
  }
  const track = draft.tracks.find((item) => item.id === id);
  // An Alternative must enter the performance first — otherwise the pin cannot protect it.
  if (track?.role === "safety") {
    return placeInPerformance(draft, id, { pin: true });
  }
  const openerId = draft.openerId === id ? null : draft.openerId ?? null;
  const closerId = draft.closerId === id ? null : draft.closerId ?? null;
  return {
    ...draft,
    openerId,
    closerId,
    pinnedIds: withoutEndPins([...(draft.pinnedIds ?? []), id], openerId, closerId),
    keptIds: normalizeKeptIds(draft.keptIds?.filter((item) => item !== id)),
    excludedIds: normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id)),
    unsortedIds: normalizeUnsortedIds(draft.unsortedIds?.filter((item) => item !== id)),
  };
}

/**
 * Mark a track so trim, refill and reshuffle never cast it into the performance.
 * Clears opener/closer/pin/keep on that id. If it is currently playing, demotes
 * it to Alternatives (same parking as a trim demotion). Pass a localized `why`.
 */
export function toggleExclude(
  draft: SetDraft,
  trackId: string,
  why = "",
): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const current = draft.excludedIds ?? [];
  if (current.includes(id)) {
    return {
      ...draft,
      excludedIds: normalizeExcludedIds(current.filter((item) => item !== id)),
    };
  }

  const openerId = draft.openerId === id ? null : draft.openerId ?? null;
  const closerId = draft.closerId === id ? null : draft.closerId ?? null;
  const pinnedIds = withoutEndPins(
    draft.pinnedIds?.filter((item) => item !== id),
    openerId,
    closerId,
  );
  const excludedIds = normalizeExcludedIds([...(draft.excludedIds ?? []), id]);
  const unsortedIds = normalizeUnsortedIds(draft.unsortedIds?.filter((item) => item !== id));
  const keptIds = normalizeKeptIds(draft.keptIds?.filter((item) => item !== id));
  const track = draft.tracks.find((item) => item.id === id);
  if (!track || track.role === "safety") {
    return { ...draft, openerId, closerId, pinnedIds, keptIds, excludedIds, unsortedIds };
  }

  return {
    ...draft,
    openerId,
    closerId,
    pinnedIds,
    keptIds,
    excludedIds,
    unsortedIds,
    tracks: draft.tracks.map((item) =>
      item.id === id
        ? {
            ...item,
            role: "safety" as const,
            phase: item.phase,
            why,
          }
        : item,
    ),
  };
}

export function pinOpener(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const closerId = draft.closerId === id && draft.tracks.filter((t) => t.role !== "safety").length > 1
    ? null
    : draft.closerId;
  return applySetAnchors({
    ...draft,
    openerId: id,
    closerId,
    pinnedIds: withoutEndPins(draft.pinnedIds, id, closerId),
    keptIds: normalizeKeptIds(draft.keptIds?.filter((item) => item !== id)),
    excludedIds: normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id)),
    unsortedIds: normalizeUnsortedIds(draft.unsortedIds?.filter((item) => item !== id)),
  });
}

export function pinCloser(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const openerId = draft.openerId === id && draft.tracks.filter((t) => t.role !== "safety").length > 1
    ? null
    : draft.openerId;
  return applySetAnchors({
    ...draft,
    openerId,
    closerId: id,
    pinnedIds: withoutEndPins(draft.pinnedIds, openerId, id),
    keptIds: normalizeKeptIds(draft.keptIds?.filter((item) => item !== id)),
    excludedIds: normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id)),
    unsortedIds: normalizeUnsortedIds(draft.unsortedIds?.filter((item) => item !== id)),
  });
}

export function clearOpener(draft: SetDraft): SetDraft {
  return { ...draft, openerId: null };
}

export function clearCloser(draft: SetDraft): SetDraft {
  return { ...draft, closerId: null };
}

/**
 * Ask the next sort to leave this slot. Clears pin, keep, exclude, opener and
 * closer on that id. This is not membership: trim may still drop the track.
 * Calling again drops the flag without pinning or keeping it.
 * A parked alternative is brought back into the performance, still unpinned.
 */
export function toggleUnsort(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const current = draft.unsortedIds ?? [];
  if (current.includes(id)) {
    return {
      ...draft,
      unsortedIds: normalizeUnsortedIds(current.filter((item) => item !== id)),
    };
  }

  const openerId = draft.openerId === id ? null : draft.openerId ?? null;
  const closerId = draft.closerId === id ? null : draft.closerId ?? null;
  const pinnedIds = withoutEndPins(
    draft.pinnedIds?.filter((item) => item !== id),
    openerId,
    closerId,
  );
  const excludedIds = normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id));
  const keptIds = normalizeKeptIds(draft.keptIds?.filter((item) => item !== id));
  const unsortedIds = normalizeUnsortedIds([...(draft.unsortedIds ?? []), id]);
  const track = draft.tracks.find((item) => item.id === id);
  if (track?.role === "safety") {
    return {
      ...draft,
      openerId,
      closerId,
      pinnedIds,
      keptIds,
      excludedIds,
      unsortedIds,
      tracks: draft.tracks.map((item) =>
        item.id === id ? { ...item, role: "groove" as const, why: "" } : item,
      ),
    };
  }
  return { ...draft, openerId, closerId, pinnedIds, keptIds, excludedIds, unsortedIds };
}

/**
 * Lift an exclude made from the player. Clears the ban and, if the track was
 * parked as an alternative, puts it back in the performance at the same row.
 */
export function restoreExcludedTrack(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id) return draft;
  const excludedIds = normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id));
  const track = draft.tracks.find((item) => item.id === id);
  if (!track || track.role !== "safety") return { ...draft, excludedIds };
  return {
    ...draft,
    excludedIds,
    tracks: draft.tracks.map((item) =>
      item.id === id ? { ...item, role: "groove" as const, why: "" } : item,
    ),
  };
}

/** Remove a track from the set. No alternative row, no leftover pin or ban. */
export function deleteTrackFromSet(draft: SetDraft, trackId: string): SetDraft {
  const id = trackId.trim();
  if (!id || !draft.tracks.some((track) => track.id === id)) return draft;
  const openerId = draft.openerId === id ? null : draft.openerId ?? null;
  const closerId = draft.closerId === id ? null : draft.closerId ?? null;
  return {
    ...draft,
    openerId,
    closerId,
    pinnedIds: withoutEndPins(
      draft.pinnedIds?.filter((item) => item !== id),
      openerId,
      closerId,
    ),
    keptIds: normalizeKeptIds(draft.keptIds?.filter((item) => item !== id)),
    excludedIds: normalizeExcludedIds(draft.excludedIds?.filter((item) => item !== id)),
    unsortedIds: normalizeUnsortedIds(draft.unsortedIds?.filter((item) => item !== id)),
    tracks: draft.tracks.filter((track) => track.id !== id),
  };
}
