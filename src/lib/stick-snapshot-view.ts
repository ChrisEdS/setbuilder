import type { MessageKey } from "@/lib/i18n/core";
import type { StickSnapshotInfo } from "@/lib/stick-snapshot";

export function snapshotKindKey(item: StickSnapshotInfo): MessageKey {
  if (item.treeOk === false) return "library.stickSnapshot.kind.damaged";
  if (item.playerReady) return "library.stickSnapshot.kind.playerReady";
  if (item.kind === "before-write") return "library.stickSnapshot.kind.beforeWrite";
  if (item.kind === "after-write") return "library.stickSnapshot.kind.afterWrite";
  return "library.stickSnapshot.kind.untested";
}

export function snapshotLibraryKey(item: StickSnapshotInfo): MessageKey {
  return item.hasLibrary
    ? "library.stickSnapshot.library.yes"
    : "library.stickSnapshot.library.no";
}

export type SnapshotAge = {
  value: number;
  unit: Intl.RelativeTimeFormatUnit;
};

/** Signed relative age for Intl.RelativeTimeFormat. Past times are negative. */
export function snapshotAge(iso: string, nowMs = Date.now()): SnapshotAge | null {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  const seconds = Math.round((then - nowMs) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return { value: seconds, unit: "second" };
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 45) return { value: minutes, unit: "minute" };
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 36) return { value: hours, unit: "hour" };
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 26) return { value: days, unit: "day" };
  const months = Math.round(days / 30);
  if (Math.abs(months) < 18) return { value: months, unit: "month" };
  return { value: Math.round(days / 365), unit: "year" };
}

export function snapshotRowRole(
  item: StickSnapshotInfo,
  chosenId: string | null,
): "recommended" | "older" {
  return item.id === chosenId ? "recommended" : "older";
}
