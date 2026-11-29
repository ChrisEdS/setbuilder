"use client";

import { useEffect, useId, useState } from "react";
import { EnergyProgressBar } from "@/components/EnergyMeter";
import type { EnergyScan } from "@/lib/energy";
import { useI18n } from "@/lib/i18n/react";
import {
  cancelWorkJob,
  playlistIdFromEnergyJobKey,
  type WorkJobSnapshot,
} from "@/lib/work-queue";
import { energyQueueSummary } from "@/lib/work-queue-react";

function jobName(job: WorkJobSnapshot): string {
  return job.target?.trim() || job.label;
}

function EnergyQueueCancel({ job }: { job: WorkJobSnapshot }) {
  const { t } = useI18n();
  const name = jobName(job);
  return (
    <button
      type="button"
      className="btn ghost energy-work-queue-cancel"
      aria-label={t("builder.work.energyQueueCancelAria", { name })}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        cancelWorkJob(job.operation, job.key);
      }}
    >
      {t("builder.work.energyQueueCancel")}
    </button>
  );
}

function rowProgress(
  job: WorkJobSnapshot,
  scan: EnergyScan | null,
): EnergyScan | null {
  if (job.status !== "running" || !scan) return null;
  const playlistId = playlistIdFromEnergyJobKey(job.key);
  return playlistId && scan.setId === playlistId ? scan : null;
}

/** Running and waiting playlist energy jobs from the process-wide work queue. */
export function EnergyScanQueue({
  jobs,
  scan = null,
}: {
  jobs: readonly WorkJobSnapshot[];
  scan?: EnergyScan | null;
}) {
  const { t } = useI18n();
  const listId = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!jobs.length) setOpen(false);
  }, [jobs.length]);
  if (!jobs.length) return null;

  const running = jobs.find((job) => job.status === "running");
  const live = running ?? jobs[0];
  const progress = running ? rowProgress(running, scan) : null;
  const summary = energyQueueSummary(
    jobs,
    t,
    progress ? { done: progress.done, total: progress.total } : null,
  );

  return (
    <div className={open ? "energy-work-queue is-open" : "energy-work-queue"}>
      <div className="energy-work-queue-bar">
        <button
          type="button"
          className="energy-work-queue-toggle"
          aria-expanded={open}
          aria-controls={listId}
          title={t("builder.work.energyQueueToggle")}
          onClick={() => setOpen((current) => !current)}
        >
          <span className="energy-work-queue-title">{t("builder.work.energyQueue")}</span>
          <span className="energy-work-queue-compact">{summary}</span>
          <i className="energy-work-queue-chevron" aria-hidden="true" />
        </button>
        {live ? <EnergyQueueCancel job={live} /> : null}
      </div>
      <ol id={listId} aria-label={t("builder.work.energyQueueAria")} hidden={!open}>
        {jobs.map((job) => {
          const progressOnRow = rowProgress(job, scan);
          const name = jobName(job);
          const isRunning = job.status === "running";
          return (
            <li key={job.id} data-status={job.status}>
              <strong className="energy-work-queue-name">{name}</strong>
              <span className="energy-work-queue-state">
                {isRunning
                  ? t("builder.work.energyQueueRunning")
                  : t("builder.work.energyQueueWaiting", { position: job.position })}
                {progressOnRow ? ` · ${progressOnRow.done}/${progressOnRow.total}` : ""}
              </span>
              <EnergyQueueCancel job={job} />
              <span className="energy-work-queue-action">{job.label}</span>
              {progressOnRow ? (
                <EnergyProgressBar
                  done={progressOnRow.done}
                  total={progressOnRow.total}
                  label={t("builder.energy.progressAria", {
                    done: progressOnRow.done,
                    total: progressOnRow.total,
                  })}
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
