"use client";

import { useI18n } from "@/lib/i18n/react";
import {
  chooseSnapshotId,
  visibleRestorableSnapshots,
  type StickSnapshotInfo,
} from "@/lib/stick-snapshot";
import {
  snapshotAge,
  snapshotKindKey,
  snapshotLibraryKey,
  snapshotRowRole,
} from "@/lib/stick-snapshot-view";

export function StickSnapshotList({
  snapshots,
  liveHasLibrary,
  disabled,
  pendingId,
  onRestore,
}: {
  snapshots: StickSnapshotInfo[];
  liveHasLibrary: boolean;
  disabled?: boolean;
  pendingId?: string | null;
  onRestore: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const chosen = chooseSnapshotId(snapshots, liveHasLibrary);
  const rows = [...visibleRestorableSnapshots(snapshots, liveHasLibrary)].reverse();
  if (!rows.length) return null;

  const chosenVisible = chosen != null && rows.some((item) => item.id === chosen);

  const when = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" }).format(date);
  };

  const age = (iso: string) => {
    const parts = snapshotAge(iso);
    if (!parts) return null;
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(parts.value, parts.unit);
  };

  return (
    <div className="stick-snapshot">
      <p className="stick-snapshot-title">{t("library.stickSnapshot.title")}</p>
      <p className="stick-snapshot-lead">
        {chosenVisible
          ? t("library.stickSnapshot.lead.recommended")
          : t("library.stickSnapshot.lead.this")}
      </p>
      <ul className="stick-snapshot-list">
        {rows.map((item) => {
          const role = snapshotRowRole(item, chosen);
          const label =
            role === "recommended"
              ? t("library.stickSnapshot.restore")
              : t("library.stickSnapshot.restoreThis");
          const ageText = age(item.createdAt);
          return (
            <li key={item.id} className={role === "recommended" ? "is-recommended" : "is-older"}>
              <span className="stick-snapshot-meta">
                <span className="stick-snapshot-when">
                  <span>{when(item.createdAt)}</span>
                  {ageText ? <span className="stick-snapshot-age">{ageText}</span> : null}
                </span>
                <span className="stick-snapshot-kind">{t(snapshotKindKey(item))}</span>
                <small>
                  {t("library.stickSnapshot.counts", {
                    playlists: item.playlists,
                    tracks: item.tracks,
                  })}
                  {" · "}
                  {t(snapshotLibraryKey(item))}
                </small>
              </span>
              <button
                type="button"
                className={"btn ghost" + (pendingId === item.id ? " is-busy" : "")}
                disabled={disabled}
                onClick={() => onRestore(item.id)}
              >
                {pendingId === item.id ? t("library.stickSnapshot.working") : label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
