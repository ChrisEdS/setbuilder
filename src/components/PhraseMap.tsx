"use client";

import type { CSSProperties, Ref } from "react";
import { useI18n } from "@/lib/i18n/react";
import {
  ROLE_COLOR,
  ROLE_KEY,
  collapsePhraseBands,
  phraseBoxStyle,
  type PhraseBand,
} from "@/lib/phrase-map";
import type { AnlzBeat, AnlzPhrase } from "@/lib/anlz-cues";

export function phraseBandsOf(
  phrases: readonly AnlzPhrase[] | null | undefined,
  beats: readonly AnlzBeat[] | null | undefined,
): PhraseBand[] {
  return collapsePhraseBands(phrases, beats);
}

export function PhraseOverview({
  bands,
  durationMs,
  playheadRef,
  labeled = true,
  onJump,
  onSeek,
}: {
  bands: readonly PhraseBand[];
  durationMs: number;
  playheadRef?: Ref<HTMLSpanElement>;
  labeled?: boolean;
  onJump: (timeMs: number) => void;
  onSeek?: (timeMs: number) => void;
}) {
  const { t } = useI18n();
  if (!(durationMs > 0) || !bands.length) return null;
  return (
    <div
      className="preview-wave-overview"
      aria-label={t("crates.player.structureMap")}
      onPointerDown={(event) => {
        if (!onSeek) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (!(rect.width > 0)) return;
        const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
        onSeek(ratio * durationMs);
      }}
    >
      {bands.map((band) => {
        const box = phraseBoxStyle(band.timeMs, band.endMs, durationMs);
        if (!box) return null;
        const title = `${t(ROLE_KEY[band.role])} ${band.bars}`;
        const wide = parseFloat(box.width) >= 7;
        return (
          <button
            key={`${band.role}-${band.timeMs}`}
            type="button"
            className="preview-phrase-band"
            style={{ ...box, background: ROLE_COLOR[band.role] } as CSSProperties}
            title={title}
            aria-label={title}
            onPointerDown={(event) => {
              event.stopPropagation();
              onJump(band.timeMs);
            }}
          >
            {labeled && wide ? (
              <span>
                {t(ROLE_KEY[band.role])} {band.bars}
              </span>
            ) : null}
          </button>
        );
      })}
      {playheadRef ? <span ref={playheadRef} className="preview-overview-playhead" aria-hidden="true" /> : null}
    </div>
  );
}

export function StructureMiniWave({
  bands,
  durationMs,
  onJump,
}: {
  bands: readonly PhraseBand[];
  durationMs: number;
  onJump?: (timeMs: number) => void;
}) {
  const { t } = useI18n();
  if (!(durationMs > 0) || !bands.length) return <span className="library-structure-mini is-empty" aria-hidden="true" />;
  return (
    <span className="library-structure-mini" aria-label={t("crates.player.structureMap")}>
      {bands.map((band) => {
        const box = phraseBoxStyle(band.timeMs, band.endMs, durationMs);
        if (!box) return null;
        return (
          <i
            key={`${band.role}-${band.timeMs}`}
            className="library-structure-band"
            style={{ ...box, background: ROLE_COLOR[band.role] }}
            title={`${t(ROLE_KEY[band.role])} ${band.bars}`}
            onClick={(event) => {
              event.stopPropagation();
              onJump?.(band.timeMs);
            }}
          />
        );
      })}
    </span>
  );
}

export function PhraseMeter({
  outgoing,
  incoming,
  outgoingFillRef,
  incomingFillRef,
}: {
  outgoing: { progress: number; color: string; label: string } | null;
  incoming: { progress: number; color: string; label: string } | null;
  outgoingFillRef?: Ref<HTMLElement | null>;
  incomingFillRef?: Ref<HTMLElement | null>;
}) {
  if (!outgoing && !incoming) return null;
  return (
    <span className="preview-phrase-meter" aria-hidden="true">
      {outgoing ? (
        <i
          ref={outgoingFillRef}
          className="preview-phrase-meter-out"
          title={outgoing.label}
          style={{ ["--phrase-color"]: outgoing.color, ["--phrase-fill"]: `${outgoing.progress * 100}%` } as CSSProperties}
        />
      ) : null}
      {incoming ? (
        <i
          ref={incomingFillRef}
          className="preview-phrase-meter-in"
          title={incoming.label}
          style={{ ["--phrase-color"]: incoming.color, ["--phrase-fill"]: `${incoming.progress * 100}%` } as CSSProperties}
        />
      ) : null}
    </span>
  );
}
