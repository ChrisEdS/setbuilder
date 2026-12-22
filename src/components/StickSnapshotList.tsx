"use client";

import { useI18n } from "@/lib/i18n/react";
import type { MessageKey } from "@/lib/i18n/core";
import {
  chooseSnapshotId,
  type StickSnapshotInfo,
} from "@/lib/stick-snapshot";

function kindKey(item: StickSnapshotInfo): MessageKey {
  if (item.playerReady) return "library.stickSnapshot.kind.playerReady";
  if (item.kind === "before-write") return "library.stickSnapshot.kind.beforeWrite";
  return "library.stickSnapshot.kind.untested";
}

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
  const rows = [...snapshots].reverse();
  if (!rows.length) return null;

  const when = (iso: string) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
  };

  return (
    <div className="stick-snapshot">
      <p className="stick-snapshot-title">{t("library.stickSnapshot.title")}</p>
      <ul className="stick-snapshot-list">
        {rows.map((item) => {
          const label =
            item.id === chosen
              ? t("library.stickSnapshot.restore")
              : t("library.stickSnapshot.restoreThis");
          return (
            <li key={item.id}>
              <span className="stick-snapshot-meta">
                <span>{when(item.createdAt)}</span>
                <small>
                  {t(kindKey(item))}
                  {" · "}
                  {t("library.stickSnapshot.counts", {
                    playlists: item.playlists,
                    tracks: item.tracks,
                  })}
                </small>
              </span>
              <button
                type="button"
                className={"btn ghost" + (pendingId === item.id ? " is-busy" : "")}
                disabled={disabled || !item.complete}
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
