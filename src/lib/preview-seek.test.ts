import assert from "node:assert/strict";
import test from "node:test";
import { queuePreviewSeekMs, takeQueuedPreviewSeekMs } from "./preview-seek.ts";

test("queued preview seek is taken once", () => {
  queuePreviewSeekMs(12_000);
  assert.equal(takeQueuedPreviewSeekMs(), 12_000);
  assert.equal(takeQueuedPreviewSeekMs(), null);
});

test("invalid preview seeks are ignored", () => {
  queuePreviewSeekMs(-1);
  assert.equal(takeQueuedPreviewSeekMs(), null);
  queuePreviewSeekMs(Number.NaN);
  assert.equal(takeQueuedPreviewSeekMs(), null);
});
