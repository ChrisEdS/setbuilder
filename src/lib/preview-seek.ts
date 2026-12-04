let pendingMs: number | null = null;

export function queuePreviewSeekMs(timeMs: number) {
  pendingMs = Number.isFinite(timeMs) && timeMs >= 0 ? timeMs : null;
}

export function takeQueuedPreviewSeekMs(): number | null {
  const next = pendingMs;
  pendingMs = null;
  return next;
}
