/**
 * Manual setlist order: move among the rows the DJ currently sees.
 * Hidden tracks keep their underlying slots.
 */

/** Same splice as a visible drag: active takes over's place in `visibleIds`. */
export function reorderAmongVisible<T extends { id: string }>(
  tracks: readonly T[],
  visibleIds: readonly string[],
  activeId: string,
  overId: string,
): T[] {
  if (!activeId || activeId === overId) return [...tracks];
  const present = new Set(tracks.map((track) => track.id));
  const shown = visibleIds.filter((id) => present.has(id));
  const from = shown.indexOf(activeId);
  const to = shown.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return [...tracks];

  const nextShown = shown.slice();
  const [moved] = nextShown.splice(from, 1);
  nextShown.splice(to, 0, moved);
  const byId = new Map(tracks.map((track) => [track.id, track]));
  const shownSet = new Set(shown);
  let cursor = 0;
  return tracks.map((track) => {
    if (!shownSet.has(track.id)) return track;
    const id = nextShown[cursor];
    cursor += 1;
    return byId.get(id) ?? track;
  });
}

/**
 * 1-based slot in the performance. 1 is before the first track, length + 1 is
 * after the last. Alternatives never occupy a performance index — they append.
 */
export function insertAtPerformanceSlot<T extends { id: string; role?: string }>(
  tracks: readonly T[],
  incoming: readonly T[],
  slot: number,
): T[] {
  if (!incoming.length) return tracks.slice();
  if (incoming.every((track) => track.role === "safety")) {
    return [...tracks, ...incoming];
  }
  const performance = tracks.filter((track) => track.role !== "safety");
  const next = tracks.slice();
  const at = Number.isFinite(slot) ? Math.max(1, Math.floor(slot)) : performance.length + 1;
  if (!performance.length) {
    next.push(...incoming);
    return next;
  }
  if (at <= 1) {
    const index = next.findIndex((track) => track.id === performance[0].id);
    next.splice(index < 0 ? 0 : index, 0, ...incoming);
    return next;
  }
  const prev = performance[Math.min(at, performance.length + 1) - 2];
  const index = prev ? next.findIndex((track) => track.id === prev.id) : -1;
  next.splice(index < 0 ? next.length : index + 1, 0, ...incoming);
  return next;
}
