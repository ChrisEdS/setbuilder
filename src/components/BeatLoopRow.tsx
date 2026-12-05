"use client";

import { useState } from "react";
import { Tip } from "@/components/Hint";
import { BEAT_LOOP_BARS, type BeatLoopBars } from "@/lib/beat-loop";
import { useI18n } from "@/lib/i18n/react";

function isBeatLoopBars(value: number | null): value is BeatLoopBars {
  return BEAT_LOOP_BARS.some((bars) => bars === value);
}

/** Djay-style `< | length | >` for one deck. Length 8 shows while the loop is off. */
export function BeatLoopRow({
  deck,
  active,
  ready = true,
  tag,
  tagEnd = false,
  onPick,
}: {
  deck: string;
  active: number | null;
  ready?: boolean;
  /** Visible A/B next to the stepper in Join. */
  tag?: string;
  tagEnd?: boolean;
  onPick: (bars: BeatLoopBars) => void;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState<BeatLoopBars>(isBeatLoopBars(active) ? active : 8);
  const [trackedActive, setTrackedActive] = useState(active);
  if (active !== trackedActive) {
    setTrackedActive(active);
    if (isBeatLoopBars(active)) setShown(active);
  }

  const loopOn = isBeatLoopBars(active);
  const displayed: BeatLoopBars = loopOn ? active : shown;
  const index = BEAT_LOOP_BARS.indexOf(displayed);
  const shorter = index > 0 ? BEAT_LOOP_BARS[index - 1] : null;
  const longer = index >= 0 && index < BEAT_LOOP_BARS.length - 1 ? BEAT_LOOP_BARS[index + 1] : null;
  const blocked = t("crates.player.beatLoopNeedClock");

  function step(next: BeatLoopBars) {
    if (!ready) return;
    if (loopOn) onPick(next);
    else setShown(next);
  }

  return (
    <div className="preview-beat-loop" role="group" aria-label={t("crates.player.beatLoop", { deck })}>
      {tag && !tagEnd ? (
        <span className="preview-beat-loop-tag" aria-hidden="true">
          {tag}
        </span>
      ) : null}
      <div className="preview-beat-loop-step">
        <Tip text={ready ? t("crates.player.beatLoopShorter") : blocked} disabled={!ready || shorter == null}>
          <button
            type="button"
            aria-label={t("crates.player.beatLoopShorter")}
            disabled={!ready || shorter == null}
            onClick={() => {
              if (shorter != null) step(shorter);
            }}
          >
            {"<"}
          </button>
        </Tip>
        <Tip text={ready ? t("crates.player.beatLoopTip", { bars: String(displayed) }) : blocked}>
          <button type="button" aria-pressed={loopOn} disabled={!ready} onClick={() => onPick(displayed)}>
            {displayed}
          </button>
        </Tip>
        <Tip text={ready ? t("crates.player.beatLoopLonger") : blocked} disabled={!ready || longer == null}>
          <button
            type="button"
            aria-label={t("crates.player.beatLoopLonger")}
            disabled={!ready || longer == null}
            onClick={() => {
              if (longer != null) step(longer);
            }}
          >
            {">"}
          </button>
        </Tip>
      </div>
      {tag && tagEnd ? (
        <span className="preview-beat-loop-tag" aria-hidden="true">
          {tag}
        </span>
      ) : null}
      <span>{t("crates.player.beatLoopBars")}</span>
    </div>
  );
}
