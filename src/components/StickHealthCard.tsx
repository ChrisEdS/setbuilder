"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Tip } from "@/components/Hint";
import { useI18n } from "@/lib/i18n/react";
import type { MessageKey, Translate } from "@/lib/i18n/core";
import {
  gigStickStatus,
  primaryStickAction,
  secondaryStickActions,
  stripShowsRecheck,
  type GigStickStatus,
  type StickAction,
  type StickHealth,
} from "@/lib/stick-health";
import { LocalizedError } from "@/lib/i18n/error";
import type { StickPrepareProgress, StickPrepareReporter } from "@/lib/rekordbox-stick-write";
import { chooseSnapshotId, type StickSnapshotInfo } from "@/lib/stick-snapshot";
import { StickSnapshotList } from "@/components/StickSnapshotList";
import {
  usbAnalysisGapCount,
  usbAnalysisGaps,
  usbAudioGapCount,
  usbCheckBlocksReady,
  usbTrackLabel,
  type StickUsbCheck,
  type UsbAnalysisGap,
  type UsbMissReason,
} from "@/lib/stick-usb-check";

/** Last-resort UI watchdog so Preparing cannot sit forever if a stick op never settles. */
const PREPARE_UI_MS = 120_000;
const ANALYSIS_NAME_LIMIT = 3;

function analysisGapKey(
  reason: UsbAnalysisGap["reason"],
):
  | "library.stickHealth.usb.gap.noGrid"
  | "library.stickHealth.usb.gap.noAnalysis"
  | "library.stickHealth.usb.gap.emptyAnalysis" {
  if (reason === "no-grid") return "library.stickHealth.usb.gap.noGrid";
  if (reason === "empty-analysis") return "library.stickHealth.usb.gap.emptyAnalysis";
  return "library.stickHealth.usb.gap.noAnalysis";
}

function analysisGapCopy(gaps: UsbAnalysisGap[], t: Translate): string {
  const named = gaps.slice(0, ANALYSIS_NAME_LIMIT).map((gap) =>
    t(analysisGapKey(gap.reason), {
      track: usbTrackLabel(gap),
      playlist: gap.playlist,
    }),
  );
  const extra = gaps.length - named.length;
  if (extra > 0) {
    return t("library.stickHealth.usb.analysisMore", { tracks: named.join(" "), count: extra });
  }
  return named.join(" ");
}

type Tone = "ok" | "warn" | "bad" | "mute";

function gigVerdictKey(status: GigStickStatus): MessageKey {
  switch (status) {
    case "ready":
      return "library.stickHealth.verdict.gig.ready";
    case "notSafe":
      return "library.stickHealth.verdict.gig.notSafe";
    case "empty":
      return "library.stickHealth.verdict.gig.empty";
    case "rekordboxHasStick":
      return "library.stickHealth.verdict.gig.rekordboxHasStick";
    case "needsRekordbox":
      return "library.stickHealth.verdict.gig.needsRekordbox";
    case "ejected":
      return "library.stickHealth.verdict.gig.ejected";
  }
}

/** Longer copy stays behind Details so the strip can stay four verdicts. */
function detailVerdictKey(health: StickHealth, canPrepare: boolean): MessageKey {
  switch (health.verdict) {
    case "ready":
      if (health.libraryAside) return "library.stickHealth.verdict.readyAside";
      if (health.libraryDb.synced) return "library.stickHealth.verdict.readySynced";
      return "library.stickHealth.verdict.ready";
    case "needsRekordbox":
      return canPrepare
        ? "library.stickHealth.verdict.needsRekordbox"
        : "library.stickHealth.verdict.needsRekordboxFiles";
    case "needsRestore":
      return "library.stickHealth.verdict.needsRestore";
    case "hiddenFolder":
      return "library.stickHealth.verdict.hiddenFolder";
    case "empty":
      return "library.stickHealth.verdict.empty";
    case "broken":
      return "library.stickHealth.verdict.broken";
    case "incomplete":
      return "library.stickHealth.verdict.incomplete";
  }
}

function meaningKey(
  health: StickHealth,
  canPrepare: boolean,
  restore: "ready" | "looking" | "none",
): MessageKey {
  switch (health.verdict) {
    case "ready":
      if (health.libraryAside) {
        return health.pioneer === ".PIONEER"
          ? "library.stickHealth.meaning.readyAsideHidden"
          : "library.stickHealth.meaning.readyAside";
      }
      if (health.libraryDb.synced) return "library.stickHealth.meaning.readySynced";
      return "library.stickHealth.meaning.ready";
    case "needsRekordbox":
      return canPrepare
        ? "library.stickHealth.meaning.needsRekordbox"
        : "library.stickHealth.meaning.needsRekordboxFiles";
    case "needsRestore":
      return restore === "ready"
        ? "library.stickHealth.meaning.needsRestore"
        : restore === "looking"
          ? "library.stickHealth.meaning.needsRestoreLooking"
          : "library.stickHealth.meaning.needsRestoreNoSnapshot";
    case "hiddenFolder":
      return "library.stickHealth.meaning.hiddenFolder";
    case "empty":
      return "library.stickHealth.meaning.empty";
    case "broken":
      return "library.stickHealth.meaning.broken";
    case "incomplete":
      return "library.stickHealth.meaning.incomplete";
  }
}

function nextKey(action: StickAction, verdict: StickHealth["verdict"]): MessageKey {
  switch (action) {
    case "eject":
      return verdict === "ready"
        ? "library.stickHealth.next.eject"
        : "library.stickHealth.next.ejectUnsafe";
    case "prepare":
      return "library.stickHealth.next.prepare";
    case "openRekordbox":
      return "library.stickHealth.next.openRekordbox";
    case "restoreSnapshot":
      return "library.stickHealth.next.restoreSnapshot";
  }
}

type Fact = {
  id: string;
  tone: Tone;
  label: string;
  value: string;
  parts?: string[];
  more?: number;
};

function folderFact(health: StickHealth, t: Translate): Fact {
  if (health.pioneer === "none") {
    return {
      id: "folder",
      tone: "warn",
      label: t("library.stickHealth.fact.folder"),
      value: t("library.stickHealth.fact.folderNone"),
    };
  }
  if (health.pioneer === "both") {
    return {
      id: "folder",
      tone: "ok",
      label: t("library.stickHealth.fact.folder"),
      value: t("library.stickHealth.fact.folderBoth"),
    };
  }
  if (health.pioneer === ".PIONEER") {
    return {
      id: "folder",
      tone: health.libraryAside || health.verdict === "ready" ? "ok" : "warn",
      label: t("library.stickHealth.fact.folder"),
      value: t("library.stickHealth.fact.folderHidden"),
    };
  }
  return {
    id: "folder",
    tone: "ok",
    label: t("library.stickHealth.fact.folder"),
    value: t("library.stickHealth.fact.folderPlain"),
  };
}

/** Facts a DJ can act on. Problems first; the file-system trivia last. */
function facts(health: StickHealth, t: Translate): Fact[] {
  const list: Fact[] = [folderFact(health, t)];

  const dbOk = health.pdb.present && !health.pdb.error;
  if (!health.tree.ok) {
    list.push({
      id: "tree",
      tone: "bad",
      label: t("library.stickHealth.fact.tree"),
      value: t("library.stickHealth.fact.treeFail"),
    });
  }
  list.push({
    id: "db",
    tone: !dbOk ? "bad" : !health.tree.ok ? "warn" : health.pdb.playlists === 0 ? "warn" : "ok",
    label: t("library.stickHealth.fact.db"),
    value: !dbOk
      ? t("library.stickHealth.fact.dbFail")
      : health.pdb.playlists === 0
        ? t("library.stickHealth.fact.dbEmpty", { tracks: health.pdb.tracks })
        : t("library.stickHealth.fact.dbOk", {
            tracks: health.pdb.tracks,
            playlists: health.pdb.playlists,
          }),
  });

  const library =
    !health.libraryDb.present && health.libraryAside
      ? { tone: "warn" as const, key: "library.stickHealth.fact.libraryAside" as const }
      : !health.libraryDb.present
        ? { tone: "warn" as const, key: "library.stickHealth.fact.libraryNone" as const }
        : health.libraryDb.synced
          ? { tone: "ok" as const, key: "library.stickHealth.fact.librarySynced" as const }
          : { tone: "warn" as const, key: "library.stickHealth.fact.libraryStale" as const };
  list.push({
    id: "library",
    tone: library.tone,
    label: t("library.stickHealth.fact.library"),
    value: t(library.key),
  });

  const setform = health.pdb.setform;
  const setformShown = setform.slice(0, 2);
  const setformMore = Math.max(0, setform.length - setformShown.length);
  list.push({
    id: "setform",
    tone: setform.length ? "ok" : "mute",
    label: t("library.stickHealth.fact.setform"),
    value: setform.length
      ? setformShown.join(" · ") +
        (setformMore > 0
          ? " · " + t("library.stickHealth.fact.setformMore", { count: setformMore })
          : "")
      : t("library.stickHealth.fact.setformNone"),
    parts: setform.length ? setformShown : undefined,
    more: setformMore > 0 ? setformMore : undefined,
  });

  const rank: Record<Tone, number> = { bad: 0, warn: 1, ok: 2, mute: 3 };
  list.sort((a, b) => rank[a.tone] - rank[b.tone]);

  const word = (ok: boolean) => t(ok ? "library.stickHealth.present" : "library.stickHealth.missing");
  list.push({
    id: "tech",
    tone: "mute",
    label: t("library.stickHealth.fact.tech"),
    value: t("library.stickHealth.fact.techLine", {
      analysis: word(health.analysis),
      sidecar: word(health.sidecar),
    }),
  });
  return list;
}

type Busy = StickAction | "restore" | "repair" | "snapshot" | null;

export function StickHealthCard({
  health,
  onRecheck,
  checking,
  onPrepare,
  onRestoreLibrary,
  onEject,
  onRepair,
  snapshots,
  onRestoreSnapshot,
  snapshotsLoading,
  canFix,
  deprioritizeEject,
  /** After a successful stick write: lead with eject, not the generic ready line. */
  afterWrite = false,
  /**
   * Parent dialog owns the primary CTA (e.g. write-dialog footer Eject).
   * Strip keeps status, repair, and details — no competing primary / “Next:” line.
   */
  deferPrimaryAction = false,
  placement = "card",
  trailing,
  /** Shown inside the same disclosure as the health facts (found path, intro). */
  detailsExtra,
  usbCheck,
  onSyncStick,
  onLoadCollection,
}: {
  health: StickHealth;
  onRecheck?: () => void | Promise<void>;
  checking?: boolean;
  onPrepare?: (report?: StickPrepareReporter) => void | Promise<void>;
  onRestoreLibrary?: (report?: StickPrepareReporter) => void | Promise<void>;
  onEject?: () => void | Promise<void>;
  /** Clears dirty FAT (CDJ read-only) while the stick is still on the Mac. */
  onRepair?: () => void | Promise<void>;
  /** Paired database + player-library snapshots already on this stick. */
  snapshots?: StickSnapshotInfo[];
  /** Puts one snapshot back. The id comes from the list or the latest playable stand. */
  onRestoreSnapshot?: (id: string) => void | Promise<void>;
  /** Snapshot folders are still being read — do not claim there is no restore yet. */
  snapshotsLoading?: boolean;
  /** We hold the whole stick, not just a file list — prepare and restore can write. */
  canFix?: boolean;
  /** Stick-Status after import: eject stays available but not as the main action. */
  deprioritizeEject?: boolean;
  afterWrite?: boolean;
  deferPrimaryAction?: boolean;
  /** `header` sits in the Rekordbox-stick bar: verdict in the middle, actions on the right. */
  placement?: "card" | "header";
  trailing?: ReactNode;
  detailsExtra?: ReactNode;
  usbCheck?: StickUsbCheck | null;
  onSyncStick?: () => void;
  onLoadCollection?: () => void;
}) {
  const { t, locale } = useI18n();
  const detailsId = useId();
  const [rekordbox, setRekordbox] = useState(false);
  const [rekordboxRunning, setRekordboxRunning] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [busyDetail, setBusyDetail] = useState<string | null>(null);
  const [note, setNote] = useState<MessageKey | null>(null);
  const [pendingSnapshot, setPendingSnapshot] = useState<string | null>(null);
  const [noteOk, setNoteOk] = useState(false);
  /** After a successful eject — override the green “ready” strip so unplug is obvious. */
  const [ejected, setEjected] = useState(false);
  // null = follow default; after the DJ toggles, keep their choice until the verdict changes.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const [seenVerdict, setSeenVerdict] = useState(health.verdict);
  if (health.verdict !== seenVerdict) {
    setSeenVerdict(health.verdict);
    setUserOpen(null);
    setEjected(false);
  }
  useEffect(() => {
    let ignore = false;
    void fetch("/api/desktop/rekordbox")
      .then((response) => (response.ok ? response.json() : { available: false }))
      .then((body: { available?: boolean; running?: boolean }) => {
        if (!ignore) {
          setRekordbox(Boolean(body.available));
          setRekordboxRunning(Boolean(body.running));
        }
      })
      .catch(() => {
        if (!ignore) setRekordbox(false);
      });
    return () => {
      ignore = true;
    };
  }, []);

  const playableId = chooseSnapshotId(snapshots ?? [], health.libraryDb.present);
  const caps = {
    canPrepare: Boolean(canFix && onPrepare && health.libraryDb.present),
    canEject: Boolean(onEject),
    canOpenRekordbox: rekordbox,
    canRestore: Boolean(canFix && onRestoreLibrary),
    canRestoreSnapshot: Boolean(canFix && onRestoreSnapshot && playableId),
  };
  const actionOpts = deprioritizeEject && !afterWrite
    ? { deprioritizeEject: true as const }
    : undefined;
  // Eject-failed always keeps repair as the strip primary, even when the parent
  // normally owns the CTA — the DJ must not unplug until repair/retry.
  const ejectFailed = note === "library.stickHealth.fix.ejectFailed";
  // Keep the header calm: long essays stay behind Details. Auto-open only
  // when the stick is unusable or eject failed.
  const open =
    userOpen ??
    (ejected ||
      ejectFailed ||
      health.verdict === "broken" ||
      health.verdict === "needsRestore" ||
      health.verdict === "empty" ||
      health.verdict === "incomplete" ||
      (usbCheckBlocksReady(usbCheck) && health.verdict === "ready"));
  // After write or repair the copy says “eject now” — that CTA must be visible.
  const repairedOk = noteOk && note === "library.stickHealth.fix.repaired";
  const leadWithEject =
    caps.canEject && health.verdict === "ready" && (afterWrite || repairedOk);
  const waitingRecheck = note === "library.stickHealth.prepare.opened";
  const restore =
    playableId ? ("ready" as const) : snapshotsLoading ? ("looking" as const) : ("none" as const);
  const audioGap = usbAudioGapCount(usbCheck) > 0 && health.verdict === "ready";
  const movedGap =
    (usbCheck?.totals.moved ?? 0) > 0 &&
    (usbCheck?.totals.missing ?? 0) +
      (usbCheck?.totals["no-access"] ?? 0) +
      (usbCheck?.totals["not-on-stick"] ?? 0) ===
      0 &&
    health.verdict === "ready";
  const fsGap = usbCheck?.filesystem === "other" && health.verdict === "ready";
  const analysisGaps = usbAnalysisGaps(usbCheck);
  const analysisGap =
    analysisGaps.length > 0 &&
    health.verdict === "ready" &&
    !audioGap &&
    !fsGap;
  const analysisNames = analysisGaps.length ? analysisGapCopy(analysisGaps, t) : "";
  const gig = gigStickStatus(
    {
      verdict: health.verdict,
      audioMissing: audioGap || fsGap ? usbCheck?.incomplete || usbAudioGapCount(usbCheck) || 1 : health.audioMissing,
    },
    { ejected, rekordboxRunning },
  );
  const usbLeadOpen =
    !ejected && !waitingRecheck && !rekordboxRunning && !deferPrimaryAction && health.verdict === "ready";
  const usbAction = !usbLeadOpen
    ? null
    : audioGap && !movedGap
      ? usbCheck?.collectionLoaded && onSyncStick
        ? ("sync" as const)
        : onLoadCollection
          ? ("load" as const)
          : null
      : movedGap
        ? rekordbox
          ? ("rekordbox" as const)
          : onRecheck
            ? ("recheck" as const)
            : null
        : fsGap
          ? ("details" as const)
          : analysisGap
            ? rekordbox
              ? ("rekordbox" as const)
              : onRecheck
                ? ("recheck" as const)
                : null
            : null;
  const primary = ejected || waitingRecheck || rekordboxRunning
    ? null
    : deferPrimaryAction && !ejectFailed
      ? null
      : leadWithEject && !audioGap && !fsGap
        ? ("eject" as const)
        : usbAction === "rekordbox"
          ? ("openRekordbox" as const)
          : primaryStickAction(health, caps, actionOpts);
  const secondary = ejected
    ? ([] as ReturnType<typeof secondaryStickActions>)
    : secondaryStickActions(health, caps, actionOpts).filter(
        (kind) =>
          kind !== primary &&
          !(waitingRecheck && kind === "openRekordbox"),
      );
  const showPlayable = primary === "restoreSnapshot";
  const recheckOnStrip = usbAction === "recheck" || stripShowsRecheck({
    canRecheck: Boolean(onRecheck),
    ejected,
    waitingRecheck,
    rekordboxRunning,
    detailsOpen: open,
    deferPrimaryAction,
    primary,
    gig,
    verdict: health.verdict,
    restore,
  });
  const recheckLead = ejected || waitingRecheck || rekordboxRunning || usbAction === "recheck";
  const usbLead =
    usbAction === "sync" || usbAction === "load"
      ? `${t("library.stickHealth.usb.missing", {
          count:
            (usbCheck?.totals.missing ?? 0) +
            (usbCheck?.totals["no-access"] ?? 0) +
            (usbCheck?.totals["not-on-stick"] ?? 0),
        })} ${t(usbAction === "sync" ? "library.stickHealth.usb.next.sync" : "library.stickHealth.usb.next.load")}`
      : usbAction && movedGap
        ? `${t("library.stickHealth.usb.moved", { count: usbCheck?.totals.moved ?? 0 })} ${t(
            usbAction === "rekordbox"
              ? "library.stickHealth.usb.next.rekordbox"
              : "library.stickHealth.usb.next.recheckMoved",
          )}`
        : usbAction === "details"
          ? `${t("library.stickHealth.usb.fs.other", { fs: usbCheck?.filesystemLabel ?? "" })} ${t(
              "library.stickHealth.usb.next.details",
            )}`
          : usbAction && analysisGap
            ? `${analysisNames} ${t(
                usbAction === "rekordbox"
                  ? "library.stickHealth.usb.next.analysisRekordbox"
                  : "library.stickHealth.usb.next.recheckAnalysis",
              )}`
            : null;

  async function restoreSnapshot(id: string) {
    if (busy || !onRestoreSnapshot) return;
    const item = (snapshots ?? []).find((snapshot) => snapshot.id === id);
    if (!item) return;
    const when = new Date(item.createdAt);
    const whenText = Number.isNaN(when.getTime())
      ? item.createdAt
      : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(when);
    if (
      !window.confirm(
        t("library.stickSnapshot.confirm", {
          when: whenText,
          playlists: item.playlists,
          tracks: item.tracks,
        }),
      )
    ) {
      return;
    }
    setBusy("snapshot");
    setPendingSnapshot(id);
    setNote(null);
    setNoteOk(false);
    try {
      await onRestoreSnapshot(id);
      setNoteOk(true);
      setNote("library.stickSnapshot.done");
    } catch (error) {
      setNoteOk(false);
      setNote(error instanceof LocalizedError ? error.key : "library.stickSnapshot.failed");
    } finally {
      setBusy(null);
      setPendingSnapshot(null);
    }
  }

  const tone = ejectFailed
    ? "warn"
    : gig === "ready"
      ? "ok"
      : gig === "ejected"
        ? "mute"
        : gig === "rekordboxHasStick" || gig === "empty" || gig === "needsRekordbox"
          ? "warn"
          : "bad";

  async function openRekordbox() {
    const response = await fetch("/api/desktop/rekordbox", { method: "POST" });
    const body = (await response.json().catch(() => ({}))) as { opened?: boolean };
    if (!response.ok || !body.opened) throw new Error("rekordbox");
  }

  function formatPrepareProgress(progress: StickPrepareProgress): string {
    switch (progress.stage) {
      case "locate":
        return t("library.stickHealth.fix.preparingLocate");
      case "copy": {
        const total = progress.bytesTotal ?? 0;
        const done = progress.bytesDone ?? 0;
        const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
        return t("library.stickHealth.fix.preparingCopy", { percent });
      }
      case "verify":
        return t("library.stickHealth.fix.preparingVerify");
      case "remove":
        return t("library.stickHealth.fix.preparingRemove");
      case "done":
        return t("library.stickHealth.fix.preparingRefresh");
    }
  }

  async function run(kind: Exclude<Busy, null>) {
    if (busy) return;
    if (kind === "prepare" && !window.confirm(t("library.stickHealth.fix.confirm"))) return;
    setBusy(kind);
    setBusyDetail(null);
    setNote(null);
    setNoteOk(false);
    // Collapse the essay while work runs — progress is the only line that matters.
    if (kind === "prepare" || kind === "restore") setUserOpen(false);
    const report: StickPrepareReporter = (progress) => {
      setBusyDetail(formatPrepareProgress(progress));
    };
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    try {
      const work = async () => {
        if (kind === "prepare") await onPrepare?.(report);
        else if (kind === "restore") await onRestoreLibrary?.(report);
        else if (kind === "repair") await onRepair?.();
        else if (kind === "eject") {
          await onEject?.();
          setEjected(true);
          setNoteOk(true);
          setNote(null);
          return "ejected" as const;
        } else await openRekordbox();
        return "ok" as const;
      };
      const result =
        kind === "prepare" || kind === "restore"
          ? await Promise.race([
              work(),
              new Promise<"timeout">((resolve) => {
                watchdog = setTimeout(() => resolve("timeout"), PREPARE_UI_MS);
              }),
            ])
          : await work();
      if (result === "ejected") return;
      if (result === "timeout") {
        setNoteOk(false);
        setNote("library.stickHealth.fix.timeout");
        return;
      }
      setNoteOk(true);
      setNote(
        kind === "prepare"
          ? "library.stickHealth.fix.done"
          : kind === "restore"
            ? "library.stickHealth.fix.restored"
            : kind === "repair"
              ? "library.stickHealth.fix.repaired"
              : "library.stickHealth.prepare.opened",
      );
    } catch (error) {
      setNoteOk(false);
      const key =
        error instanceof LocalizedError
          ? error.key === "exports.stickWrite.libraryBusy"
            ? "library.stickHealth.fix.busy"
            : error.key === "exports.stickWrite.prepareTimeout"
              ? "library.stickHealth.fix.timeout"
              : null
          : null;
      setNote(
        key ??
          (kind === "eject"
            ? "library.stickHealth.fix.ejectFailed"
            : kind === "repair"
              ? "library.stickHealth.fix.repairFailed"
              : kind === "openRekordbox"
                ? "library.stickHealth.prepare.failed"
                : "library.stickHealth.fix.failed"),
      );
    } finally {
      if (watchdog !== undefined) clearTimeout(watchdog);
      setBusy(null);
      setBusyDetail(null);
    }
  }

  function label(kind: StickAction | "restore" | "repair"): string {
    const working = busy === kind;
    switch (kind) {
      case "prepare":
        return t(working ? "library.stickHealth.fix.preparing" : "library.stickHealth.fix.prepare");
      case "eject":
        return t(working ? "library.stickHealth.fix.ejecting" : "library.stickHealth.fix.eject");
      case "repair":
        return t(working ? "library.stickHealth.fix.repairing" : "library.stickHealth.fix.repair");
      case "openRekordbox":
        return t(working ? "library.stickHealth.prepare.opening" : "library.stickHealth.prepare.open");
      case "restore":
        return t("library.stickHealth.fix.restore");
      case "restoreSnapshot":
        return t(working ? "library.stickSnapshot.working" : "library.stickSnapshot.restore");
    }
  }

  function tip(kind: StickAction | "restore" | "repair"): string {
    switch (kind) {
      case "prepare":
        return t("library.stickHealth.tip.prepare");
      case "eject":
        return t("library.stickHealth.tip.eject");
      case "repair":
        return t("library.stickHealth.tip.repair");
      case "openRekordbox":
        return t("library.stickHealth.tip.openRekordbox");
      case "restore":
        return t("library.stickHealth.tip.restore");
      case "restoreSnapshot":
        return t("library.stickSnapshot.tip");
    }
  }

  const verdict = ejectFailed
    ? t("library.stickHealth.verdict.ejectFailed")
    : t(gigVerdictKey(gig));
  const verdictFollowUp =
    busy && busyDetail ? (
      <p className="stick-strip-note is-busy" role="status">
        {busyDetail}
      </p>
    ) : ejected ? (
      <p className="stick-strip-note is-ejected">{t("library.stickHealth.meaning.ejected")}</p>
    ) : ejectFailed ? (
      <p className="stick-strip-note is-bad">{t("library.stickHealth.meaning.ejectFailed")}</p>
    ) : afterWrite && health.verdict === "ready" && !audioGap && !fsGap && !deferPrimaryAction ? (
      <p className="stick-strip-note is-write-done">{t("library.stickHealth.meaning.writeDone")}</p>
    ) : note ? (
      <p
        className={
          "stick-strip-note is-callout" +
          (repairedOk && health.verdict !== "ready" ? " is-bad" : noteOk ? " is-ok" : " is-bad")
        }
        role="status"
      >
        {t(
          repairedOk && health.verdict !== "ready"
            ? "library.stickHealth.fix.repairedUnsafe"
            : note,
        )}
      </p>
    ) : rekordboxRunning && !open ? (
      <p className="stick-strip-next">{t("library.stickHealth.meaning.gig.rekordboxHasStick")}</p>
    ) : usbLead && !open ? (
      <p className={"stick-strip-next is-callout" + (analysisGap && !audioGap && !fsGap ? " is-warn" : " is-bad")}>
        {usbLead}
      </p>
    ) : primary && !deferPrimaryAction && !open ? (
      <p
        className={
          "stick-strip-next is-callout" +
          (primary === "restoreSnapshot"
            ? " is-bad"
            : primary === "eject" && health.verdict === "ready"
              ? " is-ok"
              : " is-warn")
        }
      >
        {t(nextKey(primary, health.verdict))}
      </p>
    ) : gig === "empty" && !deferPrimaryAction && !open ? (
      <p className="stick-strip-next is-callout is-warn">{t("library.stickHealth.next.empty")}</p>
    ) : null;
  const analysisFollowUp =
    analysisNames &&
    !open &&
    !ejected &&
    !audioGap &&
    !fsGap &&
    !(usbLead && analysisGap) ? (
      <p className="stick-strip-next is-callout is-warn">
        {analysisNames}{" "}
        {primary === "openRekordbox" || usbAction === "rekordbox"
          ? t("library.stickHealth.usb.next.analysisRekordbox")
          : t("library.stickHealth.usb.next.recheckAnalysis")}
      </p>
    ) : null;
  const followUp = analysisFollowUp ? (
    <>
      {verdictFollowUp}
      {analysisFollowUp}
    </>
  ) : (
    verdictFollowUp
  );
  const headerSheet = placement === "header";
  const details = open && !busy ? (
    <div className={"stick-strip-details" + (headerSheet ? " is-sheet" : "")} id={detailsId}>
          {detailVerdictKey(health, caps.canPrepare) === "library.stickHealth.verdict.needsRekordbox" ? (
            <ul className="stick-strip-explain">
              <li>
                <span className="stick-strip-explain-label">{t("library.stickHealth.explain.playlists")}</span>
                <span>{t("library.stickHealth.explain.playlistsBody")}</span>
              </li>
              <li>
                <span className="stick-strip-explain-label">{t("library.stickHealth.explain.players")}</span>
                <span>{t("library.stickHealth.explain.playersBody")}</span>
              </li>
              <li>
                <span className="stick-strip-explain-label">{t("library.stickHealth.explain.next")}</span>
                <span>{t("library.stickHealth.explain.nextBody")}</span>
              </li>
            </ul>
          ) : usbLead ? (
            <p className="stick-strip-meaning">{usbLead}</p>
          ) : (
            <p className="stick-strip-meaning">{t(meaningKey(health, caps.canPrepare, restore))}</p>
          )}
          {usbCheck &&
          (usbCheck.incomplete > 0 ||
            usbCheck.totals.streaming > 0 ||
            usbAnalysisGapCount(usbCheck) > 0 ||
            usbCheck.unlisted > 0 ||
            usbCheck.filesystem === "exfat" ||
            usbCheck.filesystem === "other") ? (
            <ul className="stick-strip-explain">
              {usbCheck.playlists
                .filter((item) => item.missing.length > 0)
                .map((item) => (
                  <li key={item.id}>
                    <span className="stick-strip-explain-label">{item.path}</span>
                    <span>{item.missing.length}</span>
                  </li>
                ))}
              {analysisGaps.map((gap) => (
                <li key={`${gap.playlist}|${gap.trackId}|${gap.reason}`}>
                  <span>
                    {t(analysisGapKey(gap.reason), {
                      track: usbTrackLabel(gap),
                      playlist: gap.playlist,
                    })}
                  </span>
                </li>
              ))}
              {(
                [
                  ["missing", "library.stickHealth.usb.reason.missing"],
                  ["no-access", "library.stickHealth.usb.reason.noAccess"],
                  ["not-on-stick", "library.stickHealth.usb.reason.notOnStick"],
                  ["moved", "library.stickHealth.usb.reason.moved"],
                  ["streaming", "library.stickHealth.usb.reason.streaming"],
                  ["no-analysis", "library.stickHealth.usb.reason.noAnalysis"],
                  ["empty-analysis", "library.stickHealth.usb.reason.emptyAnalysis"],
                  ["no-grid", "library.stickHealth.usb.reason.noGrid"],
                ] as Array<
                  [
                    UsbMissReason,
                    | "library.stickHealth.usb.reason.missing"
                    | "library.stickHealth.usb.reason.noAccess"
                    | "library.stickHealth.usb.reason.notOnStick"
                    | "library.stickHealth.usb.reason.moved"
                    | "library.stickHealth.usb.reason.streaming"
                    | "library.stickHealth.usb.reason.noAnalysis"
                    | "library.stickHealth.usb.reason.emptyAnalysis"
                    | "library.stickHealth.usb.reason.noGrid",
                  ]
                >
              )
                .filter(([reason]) => (usbCheck.totals[reason] ?? 0) > 0)
                .map(([reason, key]) => (
                  <li key={reason}>
                    <span>{t(key, { count: usbCheck.totals[reason] })}</span>
                  </li>
                ))}
              {usbCheck.unlisted > 0 ? (
                <li>
                  <span>{t("library.stickHealth.usb.unlisted", { count: usbCheck.unlisted })}</span>
                </li>
              ) : null}
              {usbCheck.filesystem === "exfat" ? (
                <li>
                  <span>{t("library.stickHealth.usb.fs.exfat")}</span>
                </li>
              ) : null}
            </ul>
          ) : null}
          <dl className="stick-strip-facts">
            {usbAudioGapCount(usbCheck) > 0 ? (
              <div className="is-bad">
                <dt>{t("library.stickHealth.fact.audio")}</dt>
                <dd>
                  {(usbCheck?.totals.moved ?? 0) > 0 &&
                  (usbCheck?.totals.missing ?? 0) +
                    (usbCheck?.totals["no-access"] ?? 0) +
                    (usbCheck?.totals["not-on-stick"] ?? 0) ===
                    0
                    ? t("library.stickHealth.usb.moved", { count: usbCheck?.totals.moved ?? 0 })
                    : t("library.stickHealth.usb.missing", { count: usbAudioGapCount(usbCheck) })}
                </dd>
              </div>
            ) : null}
            {usbAnalysisGapCount(usbCheck) > 0 ? (
              <div className="is-warn">
                <dt>{t("library.stickHealth.fact.analysis")}</dt>
                <dd>{analysisNames || t("library.stickHealth.usb.analysis", { count: usbAnalysisGapCount(usbCheck) })}</dd>
              </div>
            ) : null}
            {usbCheck && usbCheck.unlisted > 0 ? (
              <div className="is-warn">
                <dt>{t("library.stickHealth.fact.unlisted")}</dt>
                <dd>{t("library.stickHealth.usb.unlisted", { count: usbCheck.unlisted })}</dd>
              </div>
            ) : null}
            {usbCheck?.filesystem === "other" || usbCheck?.filesystem === "exfat" ? (
              <div className={usbCheck.filesystem === "other" ? "is-bad" : "is-warn"}>
                <dt>{t("library.stickHealth.fact.filesystem")}</dt>
                <dd>
                  {usbCheck.filesystem === "other"
                    ? t("library.stickHealth.usb.fs.other", { fs: usbCheck.filesystemLabel ?? "" })
                    : t("library.stickHealth.usb.fs.exfat")}
                </dd>
              </div>
            ) : null}
            {facts(health, t).map((fact) => (
              <div key={fact.id} className={`is-${fact.tone}`}>
                <dt>{fact.label}</dt>
                <dd>
                  {fact.parts ? (
                    <span className="stick-strip-fact-parts">
                      {fact.parts.map((part) => (
                        <span key={part} title={part}>
                          {part}
                        </span>
                      ))}
                      {fact.more ? (
                        <span className="is-more">
                          {t("library.stickHealth.fact.setformMore", { count: fact.more })}
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    fact.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {detailVerdictKey(health, caps.canPrepare) === "library.stickHealth.verdict.needsRekordbox" ? null : (
            <p className="stick-strip-why">
              {t(headerSheet ? "library.stickHealth.whyShort" : "library.stickHealth.why")}
            </p>
          )}
          {!headerSheet && detailsExtra ? <div className="stick-strip-extra">{detailsExtra}</div> : null}
          {snapshots && onRestoreSnapshot ? (
            <StickSnapshotList
              snapshots={snapshots}
              liveHasLibrary={health.libraryDb.present}
              disabled={busy !== null}
              pendingId={pendingSnapshot}
              onRestore={(id) => void restoreSnapshot(id)}
            />
          ) : null}
          <div className="stick-strip-more">
            {onRecheck && !recheckOnStrip ? (
              <Tip
                text={t("library.stickHealth.recheckTip")}
                disabled={checking || busy !== null}
              >
                <button
                  type="button"
                  className="btn ghost"
                  disabled={checking || busy !== null}
                  onClick={() => void onRecheck()}
                >
                  {checking ? t("library.loading") : t("library.stickHealth.recheck")}
                </button>
              </Tip>
            ) : null}
            {secondary.map((kind) => (
              <Tip key={kind} text={tip(kind)} disabled={busy !== null} end>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy !== null}
                  onClick={() => void run(kind)}
                >
                  {label(kind)}
                </button>
              </Tip>
            ))}
            {onRepair && !ejected && !ejectFailed ? (
              <Tip text={tip("repair")} disabled={busy !== null} end>
                <button
                  type="button"
                  className={"btn ghost" + (busy === "repair" ? " is-busy" : "")}
                  disabled={busy !== null}
                  onClick={() => void run("repair")}
                >
                  {label("repair")}
                </button>
              </Tip>
            ) : null}
          </div>
        </div>
      ) : null;

  const showTrail = Boolean(trailing) && busy === null;
  const actions = (
    <div
      className={
        (placement === "header" ? "stick-strip-actions stick-actions" : "stick-strip-actions") +
        (showTrail ? " has-trail" : "")
      }
    >
      <div className="stick-strip-actions-main">
        {ejectFailed && onRepair ? (
          <Tip text={tip("repair")} disabled={busy !== null}>
            <button
              type="button"
              className={"btn" + (busy === "repair" ? " is-busy" : "")}
              disabled={busy !== null}
              onClick={() => void run("repair")}
            >
              {label("repair")}
            </button>
          </Tip>
        ) : null}
        {showPlayable && playableId ? (
          <Tip text={t("library.stickSnapshot.tip")} disabled={busy !== null}>
            <button
              type="button"
              className={"btn" + (busy === "snapshot" ? " is-busy" : "")}
              disabled={busy !== null}
              onClick={() => void restoreSnapshot(playableId)}
            >
              {t(busy === "snapshot" ? "library.stickSnapshot.working" : "library.stickSnapshot.restore")}
            </button>
          </Tip>
        ) : null}
        {usbAction === "sync" || usbAction === "load" ? (
          <button
            type="button"
            className="btn"
            disabled={busy !== null}
            onClick={() => (usbAction === "sync" ? onSyncStick?.() : onLoadCollection?.())}
          >
            {t(usbAction === "sync" ? "library.stickHealth.usb.sync" : "library.stickHealth.usb.load")}
          </button>
        ) : null}
        {primary && primary !== "restoreSnapshot" ? (
          <Tip text={tip(primary)} disabled={busy !== null}>
            <button
              type="button"
              className={"btn" + (busy === primary ? " is-busy" : "")}
              disabled={busy !== null}
              onClick={() => void run(primary)}
            >
              {label(primary)}
            </button>
          </Tip>
        ) : null}
        {recheckOnStrip && onRecheck ? (
          <Tip text={t("library.stickHealth.recheckTip")} disabled={checking || busy !== null}>
            <button
              type="button"
              className={recheckLead ? "btn" : "btn ghost"}
              disabled={checking || busy !== null}
              onClick={() => {
                if (ejected) setEjected(false);
                else {
                  setNote(null);
                  setNoteOk(false);
                }
                void onRecheck();
              }}
            >
              {checking ? t("library.loading") : t("library.stickHealth.recheck")}
            </button>
          </Tip>
        ) : null}
        {!busy ? (
          <Tip
            text={t(open ? "library.stickHealth.lessTip" : "library.stickHealth.detailsTip")}
            end={!showTrail}
          >
            <button
              type="button"
              className="btn ghost stick-strip-toggle"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setUserOpen(!open)}
            >
              {t(open ? "library.stickHealth.less" : "library.stickHealth.details")}
            </button>
          </Tip>
        ) : null}
      </div>
      {showTrail ? <div className="stick-strip-actions-trail">{trailing}</div> : null}
    </div>
  );

  if (placement === "header") {
    return (
      <div className={`stick-head-cluster is-${tone}`}>
        <p className="stick-head-verdict" role={tone === "bad" ? "alert" : "status"}>
          <span className="stick-strip-dot" aria-hidden="true" />
          <span className="stick-strip-verdict">{verdict}</span>
        </p>
        {followUp}
        {actions}
        {details ? <div className="stick-head-more">{details}</div> : null}
      </div>
    );
  }

  return (
    <section
      className={`stick-strip is-${tone}`}
      aria-label={t("library.stickHealth.title")}
      role={tone === "bad" ? "alert" : "status"}
    >
      <div className="stick-strip-row">
        <span className="stick-strip-dot" aria-hidden="true" />
        <div className="stick-strip-copy">
          <span className="stick-strip-verdict">{verdict}</span>
          {followUp}
        </div>
        {actions}
      </div>
      {details}
    </section>
  );
}
