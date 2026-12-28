import { MAX_DURATION, MIN_DURATION, performanceTracks, type SetDraft } from "@/lib/set";

/**
 * Invariants that must hold after a stored draft is loaded and after every
 * mutating set operation. Failures are codes, not user copy.
 */
export function draftInvariantFailures(draft: SetDraft): string[] {
  const failures: string[] = [];
  const trackIds = draft.tracks.map((track) => track.id);
  if (new Set(trackIds).size !== trackIds.length) failures.push("duplicate-track-ids");

  const poolIds = (draft.sourcePool ?? []).map((track) => track.id);
  if (new Set(poolIds).size !== poolIds.length) failures.push("duplicate-pool-ids");

  const minutes = draft.durationMinutes;
  if (
    !Number.isFinite(minutes) ||
    minutes < MIN_DURATION ||
    minutes > MAX_DURATION
  ) {
    failures.push("slot-out-of-range");
  }
  if (!Number.isFinite(draft.blendMs) || draft.blendMs < 0) {
    failures.push("blend-invalid");
  }

  const present = new Set(trackIds);
  const pool = new Set(poolIds);
  const opener = draft.openerId?.trim() || null;
  const closer = draft.closerId?.trim() || null;
  if (opener && !present.has(opener)) failures.push("dead-opener");
  if (closer && !present.has(closer)) failures.push("dead-closer");

  const pinned = draft.pinnedIds ?? [];
  const kept = draft.keptIds ?? [];
  const excluded = draft.excludedIds ?? [];
  const unsorted = draft.unsortedIds ?? [];

  if (opener && pinned.includes(opener)) failures.push("opener-in-pins");
  if (closer && pinned.includes(closer)) failures.push("closer-in-pins");

  const membership = new Map<string, string>();
  const claim = (id: string, role: string) => {
    const previous = membership.get(id);
    if (previous) failures.push(`membership-clash:${previous}+${role}:${id}`);
    else membership.set(id, role);
  };
  if (opener) claim(opener, "opener");
  if (closer && closer !== opener) claim(closer, "closer");
  for (const id of pinned) {
    if (!present.has(id)) failures.push(`dead-pin:${id}`);
    else claim(id, "pin");
  }
  for (const id of kept) {
    if (!present.has(id)) failures.push(`dead-keep:${id}`);
    else claim(id, "keep");
  }
  for (const id of excluded) {
    if (!present.has(id) && !pool.has(id)) failures.push(`dead-out:${id}`);
    else claim(id, "out");
  }
  for (const id of unsorted) {
    if (!present.has(id)) failures.push(`dead-unsort:${id}`);
    else claim(id, "unsort");
  }

  for (const track of draft.tracks) {
    if (track.role !== "safety") continue;
    if (track.id === opener || track.id === closer) {
      failures.push(`end-in-alternatives:${track.id}`);
    }
    if (pinned.includes(track.id)) failures.push(`pin-in-alternatives:${track.id}`);
    if (kept.includes(track.id)) failures.push(`keep-in-alternatives:${track.id}`);
  }
  for (const track of draft.tracks) {
    if (track.role === "safety") continue;
    if (excluded.includes(track.id)) failures.push(`out-in-performance:${track.id}`);
  }

  const performance = performanceTracks(draft.tracks);
  if (opener && closer && opener === closer && performance.length > 1) {
    failures.push("opener-closer-collision");
  }
  if (opener && performance[0] && performance[0].id !== opener) {
    failures.push("opener-not-first");
  }
  if (
    closer &&
    performance.length > 0 &&
    performance[performance.length - 1].id !== closer
  ) {
    failures.push("closer-not-last");
  }
  return failures;
}

export function assertDraftInvariants(draft: SetDraft): void {
  const failures = draftInvariantFailures(draft);
  if (failures.length) {
    throw new Error(`draft invariants: ${failures.join("; ")}`);
  }
}
