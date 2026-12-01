"use client";

import { useI18n } from "@/lib/i18n/react";
import { mixJoin, relationHint } from "@/lib/harmonic";
import type { SetTrack } from "@/lib/set";

export function MixJoinLine({
  tracks,
  track,
}: {
  tracks: SetTrack[];
  track: SetTrack;
}) {
  const { t } = useI18n();
  const index = tracks.findIndex((item) => item.id === track.id);
  const join = index > 0 ? mixJoin(tracks[index - 1], track, t) : null;
  if (!join) return null;
  const className = `mix-join harm-${join.relation}`;
  const title = relationHint(join.relation, t);
  return (
    <p className={className} title={title}>
      {join.label}
    </p>
  );
}
