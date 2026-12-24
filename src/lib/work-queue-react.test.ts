import assert from "node:assert/strict";
import test from "node:test";
import { tDe, tEn } from "./i18n/core.ts";
import { deriveLiveWorkQueue, energyQueueSummary, workQueueStatus } from "./work-queue-react.ts";
import type { WorkQueueSnapshot } from "./work-queue.ts";

const snapshot: WorkQueueSnapshot = {
  count: 3,
  jobs: [
    {
      id: "running",
      operation: "energy-track",
      key: "track-a",
      label: "Measure energy",
      target: "A",
      status: "running",
      position: 0,
    },
    {
      id: "queued",
      operation: "stick-read",
      key: "stick",
      label: "Read stick",
      status: "queued",
      position: 1,
    },
    {
      id: "done",
      operation: "energy-track",
      key: "track-b",
      label: "Measure energy",
      status: "succeeded",
      position: 0,
    },
  ],
};

test("derives live and energy queue state without completed history", () => {
  const view = deriveLiveWorkQueue(snapshot);
  assert.deepEqual(view.jobs.map((job) => job.id), ["running", "queued"]);
  assert.deepEqual([...view.energyPendingIds], ["track-a"]);
  assert.equal(view.energyBusy, true);
  assert.deepEqual(view.energyPlaylistJobs, []);
  assert.deepEqual(view.magicPlaylistJobs, []);
});

test("queue status prioritizes the next waiting job", () => {
  const view = deriveLiveWorkQueue(snapshot);
  assert.match(workQueueStatus(view.jobs, tEn) ?? "", /Read stick/);
  assert.equal(workQueueStatus([], tEn), null);
});

test("energy queue summary stays compact in both languages", () => {
  const jobs = [
    {
      id: "running",
      operation: "energy-measure",
      key: "playlist:1",
      label: "Measure missing energy",
      target: "Chris le Beat - Schneckno",
      status: "running" as const,
      position: 0,
    },
    {
      id: "queued",
      operation: "energy-measure",
      key: "playlist:2",
      label: "Measure missing energy",
      target: "Stellwerk",
      status: "queued" as const,
      position: 1,
    },
  ];
  assert.equal(
    energyQueueSummary(jobs, tEn, { done: 18, total: 24 }),
    "Chris le Beat - Schneckno · 18/24 · 1 waiting",
  );
  assert.equal(
    energyQueueSummary(jobs, tDe, { done: 18, total: 24 }),
    "Chris le Beat - Schneckno · 18/24 · 1 warten",
  );
});
