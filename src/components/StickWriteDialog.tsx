"use client";

import { useEffect, useRef, useState } from "react";
import { StickHealthCard } from "@/components/StickHealthCard";
import { errorText } from "@/lib/i18n/error";
import { useI18n } from "@/lib/i18n/react";
import { inspectStick, stickWriteBlocked, type StickHealth } from "@/lib/stick-health";
import {
  checkStickPlaylists,
  playlistsFromStickSets,
  usbAudioGapCount,
  usbCheckBlocksReady,
  type StickUsbCheck,
} from "@/lib/stick-usb-check";
import { inspectStickUsb } from "@/lib/stick-usb-probe";
import {
  listStickSnapshots,
  restoreStickSnapshot,
  syncStickSnapshots,
  type StickSnapshotInfo,
} from "@/lib/stick-snapshot";
import {
  latestBackupName,
  planStickWrite,
  prepareStickForPlayers,
  restoreLatestBackup,
  restorePlayerLibrary,
  rewriteSetToStick,
  writeSetToStick,
  writeStickSidecars,
  type DirLike,
  type StickPlan,
  type StickPrepareReporter,
  type StickWriteDone,
} from "@/lib/rekordbox-stick-write";
import { desktopLocalLibrarySource } from "@/lib/local-library-client";
import { planStickSync, syncSetToStick, type StickSyncPlan } from "@/lib/stick-sync";
import type { SetDraft, SetTrack } from "@/lib/set";
import { requestPreviewPause } from "@/lib/preview-transport";
import { clearSavedVolumeName } from "@/lib/stick-volume-client";
import {
  loadPersistedStickHandle,
  pickAndRememberStick,
  prepareStickEject,
  readStickFromHandle,
  requestStickEject,
  requestStickRepair,
  stickPermission,
  stickPicker,
} from "@/lib/stick-session";

type ConfirmAction = "rewrite" | "restore" | "restoreLibrary";

type Step =
  | { kind: "idle" }
  | { kind: "busy"; label: "reading" | "writing" | "restoring" | "copying"; copied?: number; total?: number }
  | { kind: "planned"; plan: StickPlan }
  | {
      kind: "confirm";
      action: ConfirmAction;
      plan: StickPlan | null;
      done?: { result: StickWriteDone; sidecars: string[]; sidecarFailed?: boolean; sidecarError?: string };
    }
  | { kind: "done"; result: StickWriteDone; sidecars: string[]; sidecarFailed?: boolean; sidecarError?: string }
  | { kind: "restored"; backup: string }
  | { kind: "error"; text: string };

type WriteJob = "write" | "update" | "matches" | "altsOnly" | "blocked" | "none";

function writeJob(plan: StickPlan, syncPlan: StickSyncPlan | null, sync: boolean): WriteJob {
  const canCopy = Boolean(sync && syncPlan && syncPlan.toCopy.length);
  const canSync = Boolean(sync && syncPlan && (syncPlan.toCopy.length || syncPlan.already.length));
  if (plan.refusal) return "blocked";
  if (!plan.performanceCount && !plan.alternativesCount && !canSync) return "none";
  if (canCopy) return plan.playlistExists ? "update" : "write";
  if (plan.playlistExists && plan.playlistMatches) {
    if (plan.skippedPerformance && plan.alternativesName && !plan.alreadyOnStick) return "altsOnly";
    return "matches";
  }
  if (plan.playlistExists) return "update";
  return "write";
}

function withHints(tracks: SetTrack[], hints: Record<string, number>) {
  return tracks.map((track) => ({ ...track, stickId: hints[track.id] }));
}

async function volumeFreeBytes(name: string | undefined): Promise<number | null> {
  if (!name) return null;
  try {
    const response = await fetch("/api/desktop/volumes");
    if (!response.ok) return null;
    const body = (await response.json()) as { volumes?: { name?: string; freeBytes?: number }[] };
    const hit = body.volumes?.find((volume) => volume.name === name);
    return typeof hit?.freeBytes === "number" ? hit.freeBytes : null;
  } catch {
    return null;
  }
}

/** Writes the set into the database of a rekordbox stick. Asks, shows what will happen, then does it. */
export function StickWriteDialog({
  open,
  onClose,
  draft,
  sync = false,
}: {
  open: boolean;
  onClose: () => void;
  draft: SetDraft;
  sync?: boolean;
}) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<DirLike | null>(null);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [canPick, setCanPick] = useState(true);
  const [hints, setHints] = useState<Record<string, number>>({});
  const [health, setHealth] = useState<StickHealth | null>(null);
  const [usbCheck, setUsbCheck] = useState<StickUsbCheck | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [ejecting, setEjecting] = useState(false);
  const [ejected, setEjected] = useState(false);
  const [ejectFailed, setEjectFailed] = useState(false);
  const [backupName, setBackupName] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<StickSnapshotInfo[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const [syncPlan, setSyncPlan] = useState<StickSyncPlan | null>(null);
  const [rekordboxRunning, setRekordboxRunning] = useState(false);
  const snapGen = useRef(0);

  async function refreshRekordboxRunning() {
    try {
      const response = await fetch("/api/desktop/rekordbox");
      if (!response.ok) {
        setRekordboxRunning(false);
        return false;
      }
      const body = (await response.json()) as { running?: boolean };
      const running = Boolean(body.running);
      setRekordboxRunning(running);
      return running;
    } catch {
      setRekordboxRunning(false);
      return false;
    }
  }

  async function healthWithUsb(handle: DirLike, next: StickHealth): Promise<StickHealth> {
    try {
      const read = await readStickFromHandle(handle);
      const playlists = playlistsFromStickSets(read.sets);
      const paths = playlists.flatMap((item) => item.tracks.map((track) => track.filePath));
      const probe = await inspectStickUsb(handle, paths);
      const check = checkStickPlaylists({
        stickPlaylists: playlists,
        present: probe.present,
        analysis: probe.analysis,
        contentsFiles: probe.contentsFiles,
        libraryPaths: read.library.map((track) => track.filePath).filter(Boolean),
        filesystem: probe.filesystem,
      });
      setUsbCheck(check);
      const blocking = usbAudioGapCount(check) || (check.filesystem === "other" ? 1 : 0);
      return { ...next, audioMissing: usbCheckBlocksReady(check) ? blocking : 0 };
    } catch {
      setUsbCheck(null);
      return next;
    }
  }

  async function refreshHealth(handle = root.current) {
    if (!handle) return;
    const gen = ++snapGen.current;
    setCheckingHealth(true);
    try {
      const next = await inspectStick(handle);
      if (gen !== snapGen.current) return;
      setHealth(await healthWithUsb(handle, next));
      setSnapshotsLoading(true);
      void listStickSnapshots(handle)
        .then((list) => {
          if (gen !== snapGen.current) return;
          setSnapshots(list);
          setSnapshotsLoading(false);
        })
        .catch(() => {
          if (gen !== snapGen.current) return;
          setSnapshots([]);
          setSnapshotsLoading(false);
        });
      void syncStickSnapshots(handle, next.verdict === "ready")
        .then((list) => {
          if (gen === snapGen.current) setSnapshots(list);
        })
        .catch(() => undefined);
    } catch {
      if (gen === snapGen.current) {
        setHealth(null);
        setUsbCheck(null);
      }
    } finally {
      if (gen === snapGen.current) setCheckingHealth(false);
    }
  }

  async function ejectStick() {
    const name = root.current?.name;
    if (!name || ejecting) return;
    setEjecting(true);
    setEjectFailed(false);
    try {
      // Stop preview + drop every FSA/File ref before diskutil (avoids force-unmount).
      requestPreviewPause();
      clearSavedVolumeName();
      root.current = null;
      setHealth(null);
      setUsbCheck(null);
      await prepareStickEject();
      await requestStickEject(name);
      setEjected(true);
    } catch {
      setEjectFailed(true);
    } finally {
      setEjecting(false);
    }
  }

  const tracks = draft.tracks;
  const title = draft.title;
  const altLabel = t("exports.pdf.alternatives");

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) {
      setStep({ kind: "idle" });
      setHints({});
      setHealth(null);
      setUsbCheck(null);
      setEjecting(false);
      setEjected(false);
      setEjectFailed(false);
      setBackupName(null);
      setSyncPlan(null);
      setRekordboxRunning(false);
      root.current = null;
      setCanPick(stickPicker() !== null);
      node.showModal();
      void refreshRekordboxRunning();
      void (async () => {
        const handle = await loadPersistedStickHandle();
        if (!handle || !(await stickPermission(handle, "readwrite", false))) return;
        root.current = handle;
        setStep({ kind: "busy", label: "reading" });
        try {
          const checked = inspectStick(handle).catch(() => null);
          const backup = latestBackupName(handle).catch(() => null);
          const nextPlan = await planStickWrite(handle, withHints(tracks, {}), title, altLabel);
          setSyncPlan(sync ? planStickSync(withHints(tracks, {}), nextPlan.library) : null);
          setStep({
            kind: "planned",
            plan: nextPlan,
          });
          const inspected = await checked;
          setHealth(inspected ? await healthWithUsb(handle, inspected) : null);
          setBackupName(await backup);
        } catch (error) {
          setStep({ kind: "error", text: errorText(error, t) });
          await refreshHealth(handle);
        }
      })();
    }
    if (!open && node.open) node.close();
    // Only when the dialog opens. tracks/title are read from this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function planFrom(handle: DirLike, nextHints = hints) {
    root.current = handle;
    setStep({ kind: "busy", label: "reading" });
    try {
      const checked = inspectStick(handle).catch(() => null);
      const backup = latestBackupName(handle).catch(() => null);
      const nextPlan = await planStickWrite(handle, withHints(tracks, nextHints), title, altLabel);
      setSyncPlan(sync ? planStickSync(withHints(tracks, nextHints), nextPlan.library) : null);
      setStep({
        kind: "planned",
        plan: nextPlan,
      });
      const inspected = await checked;
      setHealth(inspected ? await healthWithUsb(handle, inspected) : null);
      setBackupName(await backup);
    } catch (error) {
      setStep({ kind: "error", text: errorText(error, t) });
      await refreshHealth(handle);
    }
  }

  async function choose() {
    try {
      const handle = await pickAndRememberStick();
      if (!handle) return;
      await planFrom(handle);
    } catch (error) {
      setStep({ kind: "error", text: errorText(error, t) });
    }
  }

  async function finishWrite(writer: typeof writeSetToStick) {
    if (!root.current) return;
    const running = await refreshRekordboxRunning();
    if (stickWriteBlocked(health, running)) {
      if (step.kind === "confirm" && step.plan) setStep({ kind: "planned", plan: step.plan });
      return;
    }
    setStep({ kind: "busy", label: sync ? "copying" : "writing" });
    try {
      const freeBytes = sync ? await volumeFreeBytes(root.current.name) : null;
      const result = sync
        ? await syncSetToStick(
            root.current,
            withHints(tracks, hints),
            title,
            desktopLocalLibrarySource(),
            new Date(),
            altLabel,
            (progress) => {
              if (progress.stage === "copy") {
                setStep({
                  kind: "busy",
                  label: "copying",
                  copied: progress.copied,
                  total: progress.total,
                });
              } else {
                setStep({ kind: "busy", label: "writing" });
              }
            },
            freeBytes,
          )
        : await writer(
            root.current,
            withHints(tracks, hints),
            title,
            new Date(),
            altLabel,
          );
      let sidecars: string[] = [];
      let sidecarFailed = false;
      let sidecarError = "";
      try {
        sidecars = await writeStickSidecars(root.current, draft, t);
      } catch (error) {
        sidecarFailed = true;
        sidecarError = errorText(error, t);
      }
      setStep({ kind: "done", result, sidecars, sidecarFailed, sidecarError });
      await refreshHealth(root.current);
    } catch (error) {
      setStep({ kind: "error", text: errorText(error, t) });
    }
  }

  async function restore() {
    if (!root.current) return;
    setStep({ kind: "busy", label: "restoring" });
    try {
      setStep({ kind: "restored", backup: await restoreLatestBackup(root.current) });
      await refreshHealth(root.current);
    } catch (error) {
      setStep({ kind: "error", text: errorText(error, t) });
    }
  }

  async function restoreLibrary() {
    if (!root.current) return;
    setStep({ kind: "busy", label: "restoring" });
    try {
      await restorePlayerLibrary(root.current);
      await planFrom(root.current);
    } catch (error) {
      setStep({ kind: "error", text: errorText(error, t) });
    }
  }

  function askConfirm(
    action: ConfirmAction,
    plan: StickPlan | null,
    done?: { result: StickWriteDone; sidecars: string[]; sidecarFailed?: boolean; sidecarError?: string },
  ) {
    setStep({ kind: "confirm", action, plan, done });
  }

  function leaveConfirm() {
    if (step.kind !== "confirm") return;
    if (step.done) {
      setStep({
        kind: "done",
        result: step.done.result,
        sidecars: step.done.sidecars,
        sidecarFailed: step.done.sidecarFailed,
        sidecarError: step.done.sidecarError,
      });
    }
    else if (step.plan) setStep({ kind: "planned", plan: step.plan });
  }

  async function runConfirm(action: ConfirmAction) {
    if (action === "rewrite") await finishWrite(rewriteSetToStick);
    else if (action === "restore") await restore();
    else await restoreLibrary();
  }

  const busy = step.kind === "busy";
  const plan = step.kind === "planned" || step.kind === "confirm" ? step.plan : null;
  const job = plan ? writeJob(plan, syncPlan, sync) : null;
  const missing = plan?.match.missing ?? [];
  const suggestions = plan?.suggestions ?? [];
  const setTotal =
    sync && syncPlan
      ? syncPlan.already.length + syncPlan.toCopy.length + syncPlan.missingLocal.length
      : (plan?.match.matched.length ?? 0) + missing.length;
  const leftOut = (sync && syncPlan ? syncPlan.missingLocal : missing).filter(
    (track) =>
      sync ||
      !suggestions.some(
        (item) =>
          item.track.name === track.name &&
          item.track.artists.join() === track.artists.join(),
      ),
  );
  const healthReady = health?.verdict === "ready";
  const writeBlocked = stickWriteBlocked(health, rekordboxRunning);
  const deferHealthPrimary = !writeBlocked && (healthReady || job === "blocked");

  function dialogTitle(): string {
    if (step.kind === "done") return t("library.stickWrite.doneTitle");
    if (step.kind === "restored") return t("library.stickWrite.restoreTitle");
    if (step.kind === "confirm") {
      if (step.action === "rewrite") return t("library.stickWrite.titleUpdate");
      if (step.action === "restore") return t("library.stickWrite.restoreTitle");
      return t("library.stickWrite.restoreLibraryTitle");
    }
    if (job === "update") return t("library.stickWrite.titleUpdate");
    if (job === "matches") return t("library.stickWrite.titleAlready");
    return t(sync ? "library.stickSync.title" : "library.stickWrite.title");
  }
  const healthHandlers = {
    onRecheck: () => void refreshHealth(),
    onPrepare: async (report?: StickPrepareReporter) => {
      if (!root.current) throw new Error("folder");
      await prepareStickForPlayers(root.current, new Date(), report);
      report?.({ stage: "done" });
      await refreshHealth(root.current);
    },
    onRestoreLibrary: async (report?: StickPrepareReporter) => {
      if (!root.current) throw new Error("folder");
      await restorePlayerLibrary(root.current, report);
      report?.({ stage: "done" });
      await refreshHealth(root.current);
    },
    onRepair: async () => {
      const name = root.current?.name;
      if (!name) throw new Error("folder");
      await requestStickRepair(name);
      await refreshHealth();
    },
    onEject: ejectStick,
    snapshots,
    snapshotsLoading,
    onRestoreSnapshot: async (id: string) => {
      if (!root.current) throw new Error("folder");
      if (!(await stickPermission(root.current, "readwrite", true))) throw new Error("perm");
      await restoreStickSnapshot(root.current, id);
      await refreshHealth(root.current);
    },
  };

  return (
    <dialog
      ref={dialog}
      className="stick-dialog"
      aria-labelledby="stick-dialog-title"
      onClose={onClose}
      onCancel={(event) => {
        if (busy || ejecting) event.preventDefault();
      }}
    >
      <h2 id="stick-dialog-title">{dialogTitle()}</h2>

      {!canPick ? <p className="stick-warn">{t("library.stickWrite.unsupported")}</p> : null}

      {step.kind === "idle" || step.kind === "error" ? (
        <>
          <div className="stick-write-copy">
            <p className="modal-status">
              {t(sync ? "library.stickSync.intro" : "library.stickWrite.intro")}
            </p>
            <p className="modal-next">{t("library.stickWrite.introNext")}</p>
            <details className="stick-safety-fold">
              <summary>{t("library.stickWrite.safetyMore")}</summary>
              <p className="stick-safety modal-info">{t("library.stickWrite.safetyDetails")}</p>
              <p className="modal-info">{t("library.stickWrite.introInfo")}</p>
              <p className="modal-info">{t("library.stickWrite.chooseHint")}</p>
            </details>
            {step.kind === "error" ? (
              <p className="stick-warn" role="alert">
                {step.text}
              </p>
            ) : null}
          </div>
          <div className="stick-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              {t("library.stickWrite.close")}
            </button>
            <button type="button" className="btn" onClick={() => void choose()} disabled={!canPick}>
              {t("library.stickWrite.choose")}
            </button>
          </div>
        </>
      ) : null}

      {busy ? (
        <p className="modal-status" role="status">
          {step.label === "copying"
            ? t("library.stickSync.copying", {
                copied: step.copied ?? 0,
                total: step.total ?? 0,
              })
            : t(`library.stickWrite.busy.${step.label}`)}
        </p>
      ) : null}

      {step.kind === "confirm" ? (
        <>
          <div className="stick-confirm">
            <p className="modal-status">
              {step.action === "rewrite"
                ? t("library.stickWrite.rewriteConfirm")
                : step.action === "restore"
                  ? t("library.stickWrite.restoreConfirm")
                  : t("library.stickWrite.restoreLibraryConfirm")}
            </p>
            {step.action === "rewrite" && step.plan && writeJob(step.plan, syncPlan, sync) === "update" ? (
              <p className="modal-next stick-write-next">
                {step.plan.performanceCount === step.plan.existingTrackCount
                  ? t("library.stickWrite.willUpdateSameCount")
                  : t("library.stickWrite.willUpdate", {
                      count: step.plan.performanceCount,
                      existing: step.plan.existingTrackCount,
                    })}
              </p>
            ) : null}
          </div>
          <div className="stick-actions">
            <button
              type="button"
              className="btn ghost"
              onClick={leaveConfirm}
            >
              {t("library.stickWrite.back")}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void runConfirm(step.action)}
            >
              {step.action === "rewrite"
                ? t("library.stickWrite.rewritePrimary")
                : step.action === "restore"
                  ? t("library.stickWrite.restore")
                  : t("library.stickWrite.restoreLibraryAction")}
            </button>
          </div>
        </>
      ) : null}

      {step.kind === "planned" && plan ? (
        <>
          <div className="stick-write-copy">
            {setTotal ? (
              <p className="modal-status stick-write-status">
                {sync && syncPlan
                  ? leftOut.length
                    ? t("library.stickWrite.found", {
                        found: syncPlan.already.length + syncPlan.toCopy.length,
                        total: setTotal,
                      })
                    : t("library.stickWrite.allFound", { total: setTotal })
                  : missing.length
                    ? t("library.stickWrite.found", {
                        found: plan.match.matched.length,
                        total: setTotal,
                      })
                    : t("library.stickWrite.allFound", { total: setTotal })}
              </p>
            ) : null}
            {suggestions.length ? (
              <div className="stick-missing">
                <strong>{t("library.stickWrite.suggestTitle")}</strong>
                <ul>
                  {suggestions.map((item) => {
                    const setLabel = [
                      item.track.artists.filter((name) => name && name !== "Unknown").join(", "),
                      item.track.name,
                    ]
                      .filter(Boolean)
                      .join(" – ");
                    return (
                      <li key={(item.track as SetTrack).id ?? item.track.name}>
                        <span>{setLabel}</span>
                        {item.candidates.map((candidate) => {
                          const fileLabel = candidate.filePath
                            .replaceAll("\\", "/")
                            .split("/")
                            .filter(Boolean)
                            .slice(-2)
                            .join("/");
                          const stickLabel = [candidate.artist, candidate.title]
                            .filter(Boolean)
                            .join(" – ");
                          const sameLabel =
                            stickLabel.replace(/\s+/g, " ").trim().toLowerCase() ===
                            setLabel.replace(/\s+/g, " ").trim().toLowerCase();
                          return (
                            <span key={candidate.id} className="stick-missing-choice">
                              {fileLabel ? <span className="stick-missing-file">{fileLabel}</span> : null}
                              {!sameLabel && stickLabel ? (
                                <span className="stick-missing-file">{stickLabel}</span>
                              ) : null}
                              <button
                                type="button"
                                className="btn ghost"
                                onClick={() => {
                                  const id = (item.track as SetTrack).id;
                                  if (!id || !root.current) return;
                                  const next = { ...hints, [id]: candidate.id };
                                  setHints(next);
                                  void planFrom(root.current, next);
                                }}
                              >
                                {t("library.stickWrite.suggestUse")}
                              </button>
                            </span>
                          );
                        })}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {leftOut.length ? (
              <div className="stick-missing">
                <strong>{t(sync ? "library.stickSync.missingTitle" : "library.stickWrite.missingTitle")}</strong>
                <ul>
                  {leftOut.slice(0, 6).map((track, index) => (
                    <li key={`${track.name}-${index}`}>
                      {track.artists.filter((name) => name && name !== "Unknown").join(", ")}
                      {track.artists.length ? " – " : ""}
                      {track.name}
                    </li>
                  ))}
                </ul>
                {leftOut.length > 6 ? (
                  <span>{t("library.stickWrite.missingMore", { count: leftOut.length - 6 })}</span>
                ) : null}
              </div>
            ) : null}
            {plan.alternativesMissing > 0 ? (
              <p className="modal-info stick-hint">
                {t("library.stickWrite.altsLeftOut", { count: plan.alternativesMissing })}
              </p>
            ) : null}
            {plan.refusal ? (
              <>
                <p className="stick-warn" role="alert">
                  {t("library.stickWrite.refused", { reason: errorText(plan.refusal, t) })}
                </p>
                {!backupName ? (
                  <p className="modal-info stick-hint">{t("exports.stickWrite.noBackup")}</p>
                ) : null}
              </>
            ) : job === "matches" ? (
              <>
                <p className="modal-status stick-write-status">
                  {t("library.stickWrite.alreadyThere", { name: plan.playlistName })}
                </p>
                {ejected ? (
                  <p className="modal-next stick-write-next" role="status">
                    {t("library.stickWrite.ejected")}
                  </p>
                ) : (
                  <p className="modal-next stick-write-next">{t("library.stickWrite.nextReady")}</p>
                )}
                {!ejected ? (
                  <p className="modal-info stick-hint">{t("library.stickWrite.rewriteHint")}</p>
                ) : null}
              </>
            ) : job === "update" ? (
              <>
                <p className="modal-next stick-write-next">
                  {plan.performanceCount === plan.existingTrackCount
                    ? t("library.stickWrite.willUpdateSameCount")
                    : t("library.stickWrite.willUpdate", {
                        count: plan.performanceCount + (syncPlan?.toCopy.length ?? 0),
                        existing: plan.existingTrackCount,
                      })}
                </p>
                {sync && syncPlan?.toCopy.length ? (
                  <p className="modal-info stick-hint">
                    {t("library.stickSync.willCopy", { count: syncPlan.toCopy.length })}
                  </p>
                ) : null}
                {plan.alternativesName ? (
                  <p className="modal-info stick-hint">
                    {t("library.stickWrite.willWriteAlts", { name: plan.alternativesName })}
                  </p>
                ) : null}
              </>
            ) : plan.skippedPerformance && plan.alternativesName ? (
              <p className="modal-next stick-write-next">
                {t("library.stickWrite.willAddAltsOnly", {
                  name: plan.playlistName,
                  alts: plan.alternativesName,
                })}
              </p>
            ) : plan.performanceCount || plan.alternativesCount || (sync && syncPlan && (syncPlan.toCopy.length || syncPlan.already.length)) ? (
              <>
                {sync && syncPlan?.toCopy.length ? (
                  <p className="modal-next stick-write-next">
                    {t("library.stickSync.willCopy", { count: syncPlan.toCopy.length })}
                  </p>
                ) : null}
                {sync && syncPlan?.already.length ? (
                  <p className="modal-info stick-hint">
                    {t("library.stickSync.alreadyOnStick", { count: syncPlan.already.length })}
                  </p>
                ) : null}
                <p className="modal-next stick-write-next">
                  {plan.performanceCount || syncPlan?.toCopy.length
                    ? t("library.stickWrite.willWrite", {
                        name: plan.playlistName,
                        count: plan.performanceCount + (syncPlan?.toCopy.length ?? 0),
                      })
                    : ""}
                  {plan.alternativesName
                    ? ` ${t("library.stickWrite.willWriteAlts", { name: plan.alternativesName })}`
                    : ""}
                </p>
              </>
            ) : (
              <p className="stick-warn">
                {t(sync ? "library.stickSync.nonePlayable" : "library.stickWrite.noneFound")}
              </p>
            )}
          </div>
          {health && !ejected ? (
            <StickHealthCard
              health={health}
              usbCheck={usbCheck}
              checking={checkingHealth}
              canFix
              // Never lead with Eject while planning/writing — only the footer after write.
              deprioritizeEject
              deferPrimaryAction={deferHealthPrimary}
              {...healthHandlers}
              onRepair={health.verdict === "ready" ? undefined : healthHandlers.onRepair}
            />
          ) : null}
          {ejectFailed ? (
            <p className="stick-warn" role="alert">
              {t("library.stickWrite.ejectFailed")}
            </p>
          ) : null}
          {writeBlocked && !ejected ? (
            <p className="stick-warn" role="alert">
              {t(
                rekordboxRunning
                  ? "library.stickWrite.blockedRunning"
                  : "library.stickWrite.blockedHealth",
              )}
            </p>
          ) : null}
          {!ejected ? (
            <details className="stick-safety-fold">
              <summary>{t("library.stickWrite.safetyMore")}</summary>
              <p className="stick-safety">{t("library.stickWrite.safetyDetails")}</p>
              <p className="modal-info">{t("library.stickWrite.introInfo")}</p>
            </details>
          ) : null}
          <div className="stick-actions">
            {ejected ? (
              <button type="button" className="btn" onClick={onClose}>
                {t("library.stickWrite.close")}
              </button>
            ) : (
              <>
                <button type="button" className="btn ghost" onClick={onClose} disabled={ejecting}>
                  {t("library.stickWrite.cancel")}
                </button>
                {writeBlocked ? null : job === "blocked" ? (
                  <>
                    {health?.libraryAside ? (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => askConfirm("restoreLibrary", plan)}
                        disabled={ejecting}
                      >
                        {t("library.stickWrite.restoreLibraryAction")}
                      </button>
                    ) : null}
                    {backupName ? (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => askConfirm("restore", plan)}
                        disabled={ejecting}
                      >
                        {t("library.stickWrite.restore")}
                      </button>
                    ) : null}
                  </>
                ) : job === "matches" ? (
                  <>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => askConfirm("rewrite", plan)}
                      disabled={ejecting || writeBlocked}
                    >
                      {t("library.stickWrite.rewrite")}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void ejectStick()}
                      disabled={ejecting}
                    >
                      {ejecting
                        ? t("library.stickWrite.ejecting")
                        : t("library.stickWrite.eject")}
                    </button>
                  </>
                ) : job === "update" ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => askConfirm("rewrite", plan)}
                    disabled={ejecting || writeBlocked}
                  >
                    {t("library.stickWrite.rewritePrimary")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void finishWrite(writeSetToStick)}
                    disabled={
                      ejecting ||
                      writeBlocked ||
                      (sync
                        ? !syncPlan?.toCopy.length && !syncPlan?.already.length
                        : !plan.performanceCount && !plan.alternativesCount)
                    }
                  >
                    {t(sync ? "library.stickSync.write" : "library.stickWrite.write")}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      ) : null}

      {step.kind === "done" ? (
        <>
          <div className="stick-write-done" role="status">
            <strong className="modal-status-title stick-write-status-title">
              {t("library.stickWrite.doneTitle")}
            </strong>
            <p className="modal-status stick-write-status">
              {ejected
                ? t("library.stickWrite.ejected")
                : step.result.trackCount > 0
                  ? t("library.stickWrite.done", {
                      name: step.result.playlistName,
                      count: step.result.trackCount,
                    })
                  : t("library.stickWrite.noneFound")}
            </p>
            <details className="stick-safety-fold stick-if-wrong">
              <summary>{t("library.stickWrite.ifSomethingWentWrong")}</summary>
              <p className="stick-safety modal-info">{t("library.stickWrite.safetyDetails")}</p>
              <p className="modal-info">{t("library.stickWrite.introInfo")}</p>
              <p className="modal-info">
                {t(
                  step.result.library === "written"
                    ? "library.stickWrite.where.written"
                    : step.result.library === "missing"
                      ? "library.stickWrite.where.missing"
                      : "library.stickWrite.where.untouched",
                  { library: step.result.libraryTrackCount },
                )}
              </p>
              {step.result.alternativesName ? (
                <p className="modal-info">
                  {t("library.stickWrite.doneAlts", {
                    name: step.result.alternativesName,
                    count: step.result.alternativesCount,
                  })}
                </p>
              ) : null}
              <p className="modal-info">
                {t("library.stickWrite.doneBackup", { backup: step.result.backupName })}
              </p>
              {step.result.libraryBackupName ? (
                <p className="modal-info">
                  {t("library.stickWrite.doneLibraryBackup", { backup: step.result.libraryBackupName })}
                </p>
              ) : null}
              {step.sidecars.length ? (
                <p className="modal-info">
                  {t("library.stickWrite.sidecar", { files: step.sidecars.join(", ") })}
                </p>
              ) : null}
              {step.sidecarFailed ? (
                <p className="modal-info">
                  {step.sidecarError || t("library.stickWrite.sidecarFailed")}
                </p>
              ) : null}
              {!ejected ? (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    askConfirm("restore", null, {
                      result: step.result,
                      sidecars: step.sidecars,
                      sidecarFailed: step.sidecarFailed,
                      sidecarError: step.sidecarError,
                    })
                  }
                  disabled={ejecting}
                >
                  {t("library.stickWrite.restore")}
                </button>
              ) : null}
            </details>
          </div>
          {health && !ejected ? (
            <StickHealthCard
              health={health}
              usbCheck={usbCheck}
              checking={checkingHealth}
              canFix
              afterWrite
              deferPrimaryAction
              {...healthHandlers}
            />
          ) : null}
          {ejectFailed ? (
            <p className="stick-warn" role="alert">
              {t("library.stickWrite.ejectFailed")}
            </p>
          ) : null}
          <div className="stick-actions">
            {ejected ? (
              <button type="button" className="btn" onClick={onClose}>
                {t("library.stickWrite.close")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={onClose}
                  disabled={ejecting}
                >
                  {t("library.stickWrite.close")}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void ejectStick()}
                  disabled={ejecting}
                >
                  {ejecting
                    ? t("library.stickWrite.ejecting")
                    : t("library.stickWrite.eject")}
                </button>
              </>
            )}
          </div>
        </>
      ) : null}

      {step.kind === "restored" ? (
        <>
          <div className="stick-write-copy">
            <p className="modal-status" role="status">
              {t("library.stickWrite.restoreDone", { backup: step.backup })}
            </p>
            <p className="modal-next">{t("library.stickWrite.restoreNext")}</p>
          </div>
          <div className="stick-actions">
            <button type="button" className="btn" onClick={onClose}>
              {t("library.stickWrite.close")}
            </button>
          </div>
        </>
      ) : null}
    </dialog>
  );
}
