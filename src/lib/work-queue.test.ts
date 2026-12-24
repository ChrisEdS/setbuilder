import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelWorkJob,
  energyJobForPlaylist,
  enqueueWork,
  magicJobForPlaylist,
  getWorkQueueSnapshot,
  isRunningWorkCancelled,
  playlistIdFromEnergyJobKey,
  subscribeWorkQueue,
  workQueueDepth,
} from "./work-queue.ts";

test("enqueueWork runs heavy jobs one after another", async () => {
  const order: string[] = [];
  const first = enqueueWork(async () => {
    order.push("a-start");
    assert.equal(workQueueDepth() >= 1, true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    order.push("a-end");
  });
  const second = enqueueWork(async () => {
    order.push("b");
  });
  assert.equal(workQueueDepth() >= 2, true);
  await Promise.all([first, second]);
  assert.deepEqual(order, ["a-start", "a-end", "b"]);
  assert.equal(workQueueDepth(), 0);
});

test("named work is deduplicated and exposes live positions", async () => {
  let release!: () => void;
  let runs = 0;
  const changed: number[] = [];
  const unsubscribe = subscribeWorkQueue(() => {
    changed.push(getWorkQueueSnapshot().count);
  });
  const first = enqueueWork(
    async () => {
      runs += 1;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return 7;
    },
    { operation: "energy", key: "track-a", label: "Measure energy", target: "A" },
  );
  const duplicate = enqueueWork(
    async () => 9,
    { operation: "energy", key: "track-a", label: "Measure energy", target: "A" },
  );
  const second = enqueueWork(
    async () => 11,
    { operation: "energy", key: "track-b", label: "Measure energy", target: "B" },
  );
  assert.equal(first, duplicate);
  assert.equal(getWorkQueueSnapshot().count, 2);
  assert.equal(
    getWorkQueueSnapshot().jobs.find((job) => job.key === "track-b")?.position,
    1,
  );
  release();
  assert.deepEqual(await Promise.all([first, duplicate, second]), [7, 7, 11]);
  assert.equal(runs, 1);
  assert.equal(getWorkQueueSnapshot().count, 0);
  assert.ok(changed.includes(2));
  unsubscribe();
});

test("a queued named job can be cancelled", async () => {
  let release!: () => void;
  const running = enqueueWork(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    { operation: "stick", key: "first", label: "Read stick" },
  );
  const queued = enqueueWork(
    async () => undefined,
    { operation: "stick", key: "second", label: "Read stick" },
  );
  assert.equal(cancelWorkJob("stick", "second"), true);
  await assert.rejects(queued, /cancelled/);
  release();
  await running;
});

test("a running energy job can be cancelled before it writes", async () => {
  let wrote = false;
  const running = enqueueWork(
    async () => {
      while (!isRunningWorkCancelled()) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      if (!isRunningWorkCancelled()) wrote = true;
    },
    {
      operation: "energy-measure",
      key: "playlist:1",
      label: "Measure missing energy",
      target: "Schneckno",
    },
  );
  while (getWorkQueueSnapshot().jobs[0]?.status !== "running") {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.equal(cancelWorkJob("energy-measure", "playlist:1"), true);
  await assert.rejects(running, /cancelled/);
  assert.equal(wrote, false);
  assert.equal(
    getWorkQueueSnapshot().jobs.some(
      (job) => job.status === "running" || job.status === "queued",
    ),
    false,
  );
});

test("cancelling a running non-energy job is refused", async () => {
  let release!: () => void;
  const running = enqueueWork(
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    { operation: "stick-read", key: "stick", label: "Read stick" },
  );
  while (getWorkQueueSnapshot().jobs[0]?.status !== "running") {
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.equal(cancelWorkJob("stick-read", "stick"), false);
  release();
  await running;
});

test("playlist energy job keys decode to the stick playlist id", () => {
  assert.equal(playlistIdFromEnergyJobKey("playlist:missing:playlist:9"), "playlist:9");
  assert.equal(playlistIdFromEnergyJobKey("playlist:all:history:2"), "history:2");
  assert.equal(playlistIdFromEnergyJobKey("track-a"), null);
  const jobs = [
    {
      id: "wait",
      operation: "energy-measure",
      key: "playlist:all:history:2",
      label: "Recalculate all energy",
      status: "queued" as const,
      position: 1,
    },
  ];
  assert.equal(energyJobForPlaylist(jobs, "history:2")?.id, "wait");
});

test("playlist Magic Cue jobs match the stick playlist id", () => {
  const jobs = [
    {
      id: "magic",
      operation: "magic-cues" as const,
      key: "magic:playlist:47",
      label: "Cues",
      status: "running" as const,
      position: 0,
    },
    {
      id: "energy",
      operation: "energy-measure" as const,
      key: "playlist:all:playlist:47",
      label: "Energy",
      status: "queued" as const,
      position: 1,
    },
  ];
  assert.equal(magicJobForPlaylist(jobs, "playlist:47")?.id, "magic");
  assert.equal(magicJobForPlaylist(jobs, "playlist:9"), undefined);
});

test("playlist cue jobs match read, missing, and all keys", () => {
  const jobs = [
    {
      id: "read",
      operation: "magic-cues" as const,
      key: "magic:read:playlist:47",
      label: "Vom Stick lesen",
      status: "running" as const,
      position: 0,
    },
    {
      id: "missing",
      operation: "magic-cues" as const,
      key: "magic:missing:mix:history:2",
      label: "Fehlende mit Mix",
      status: "queued" as const,
      position: 1,
    },
  ];
  assert.equal(magicJobForPlaylist(jobs, "playlist:47")?.id, "read");
  assert.equal(magicJobForPlaylist(jobs, "history:2")?.id, "missing");
  assert.equal(magicJobForPlaylist(jobs, "playlist:9"), undefined);
});
