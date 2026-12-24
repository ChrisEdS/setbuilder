"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { Translate } from "@/lib/i18n";
import {
  energyJobForPlaylist,
  getWorkQueueSnapshot,
  magicJobForPlaylist,
  playlistIdFromEnergyJobKey,
  subscribeWorkQueue,
  type WorkJobSnapshot,
  type WorkQueueSnapshot,
} from "@/lib/work-queue";

export { energyJobForPlaylist, magicJobForPlaylist, playlistIdFromEnergyJobKey };

export type LiveWorkQueue = {
  snapshot: WorkQueueSnapshot;
  jobs: readonly WorkJobSnapshot[];
  /** Energy jobs whose key encodes a stick playlist (`playlist:…`). */
  energyPlaylistJobs: readonly WorkJobSnapshot[];
  magicPlaylistJobs: readonly WorkJobSnapshot[];
  energyPendingIds: ReadonlySet<string>;
  energyBusy: boolean;
};

export function deriveLiveWorkQueue(snapshot: WorkQueueSnapshot): Omit<LiveWorkQueue, "snapshot"> {
  const jobs = snapshot.jobs.filter(
    (job) => job.status === "queued" || job.status === "running",
  );
  const energyPlaylistJobs = jobs.filter(
    (job) => job.operation.startsWith("energy") && playlistIdFromEnergyJobKey(job.key) != null,
  );
  const magicPlaylistJobs = jobs.filter((job) => job.operation === "magic-cues");
  return {
    jobs,
    energyPlaylistJobs,
    magicPlaylistJobs,
    energyPendingIds: new Set(
      jobs.filter((job) => job.operation === "energy-track").map((job) => job.key),
    ),
    energyBusy: jobs.some((job) => job.operation.startsWith("energy")),
  };
}

export function workQueueStatus(jobs: readonly WorkJobSnapshot[], t: Translate): string | null {
  const queued = jobs.find((job) => job.status === "queued");
  if (queued) {
    return t("builder.work.queuedNamed", {
      label: queued.label,
      target: queued.target ? ` · ${queued.target}` : "",
      position: queued.position,
    });
  }
  const running = jobs.find((job) => job.status === "running");
  return running
    ? t("builder.work.runningNamed", {
        label: running.label,
        target: running.target ? ` · ${running.target}` : "",
      })
    : null;
}

/** One-line Energy Queue bar: live title, optional 18/24, waiting count. */
export function energyQueueSummary(
  jobs: readonly WorkJobSnapshot[],
  t: Translate,
  progress?: { done: number; total: number } | null,
): string {
  const running = jobs.find((job) => job.status === "running");
  const waiting = jobs.filter((job) => job.status === "queued");
  const live = running ?? waiting[0];
  if (!live) return "";
  const name = live.target?.trim() || live.label;
  const detail = progress
    ? `${progress.done}/${progress.total}`
    : running
      ? t("builder.work.energyQueueRunning")
      : "";
  const waitingText =
    waiting.length > 0
      ? t("builder.work.energyQueueWaitingCount", { count: waiting.length })
      : "";
  if (detail && waitingText) {
    return t("builder.work.energyQueueSummaryBoth", { name, detail, waiting: waitingText });
  }
  if (detail) return t("builder.work.energyQueueSummaryLive", { name, detail });
  if (waitingText) return t("builder.work.energyQueueSummaryWait", { name, waiting: waitingText });
  return name;
}

/** React adapter for the process-wide heavy-work queue. */
export function useLiveWorkQueue(): LiveWorkQueue {
  const snapshot = useSyncExternalStore(
    subscribeWorkQueue,
    getWorkQueueSnapshot,
    getWorkQueueSnapshot,
  );
  const derived = useMemo(() => deriveLiveWorkQueue(snapshot), [snapshot]);
  return { snapshot, ...derived };
}
