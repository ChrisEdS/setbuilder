import type { AnlzBeat, AnlzPhrase, PhraseName } from "@/lib/anlz-cues";
import type { MessageKey } from "@/lib/i18n/core";

/** Collapsed song-section role used on overviews, pads, and Magic Cue. */
export type PhraseRole = "intro" | "verse" | "up" | "down" | "chorus" | "outro" | "bridge";

export const PHRASE_COLOR: Record<PhraseName, string> = {
  intro: "#3e76b3",
  intro1: "#326394",
  intro2: "#5c94c8",
  up1: "#c47a3c",
  up2: "#a8642c",
  up3: "#d4965e",
  down: "#9eb33a",
  chorus: "#c44e76",
  chorus1: "#d47894",
  chorus2: "#a43c60",
  outro: "#6e59b2",
  outro1: "#8a78c4",
  outro2: "#6454a4",
  verse1: "#4a9a6c",
  verse2: "#3d8860",
  verse3: "#347854",
  verse4: "#62b084",
  verse5: "#2c6848",
  verse6: "#7ec49e",
  bridge: "#3c8498",
};

export const ROLE_COLOR: Record<PhraseRole, string> = {
  intro: "#3e76b3",
  verse: "#4a9a6c",
  up: "#c47a3c",
  down: "#9eb33a",
  chorus: "#c44e76",
  outro: "#6e59b2",
  bridge: "#3c8498",
};

export const PHRASE_KEY: Record<PhraseName, MessageKey> = {
  intro: "crates.player.phrase.intro",
  intro1: "crates.player.phrase.intro1",
  intro2: "crates.player.phrase.intro2",
  up1: "crates.player.phrase.up1",
  up2: "crates.player.phrase.up2",
  up3: "crates.player.phrase.up3",
  down: "crates.player.phrase.down",
  chorus: "crates.player.phrase.chorus",
  chorus1: "crates.player.phrase.chorus1",
  chorus2: "crates.player.phrase.chorus2",
  outro: "crates.player.phrase.outro",
  outro1: "crates.player.phrase.outro1",
  outro2: "crates.player.phrase.outro2",
  verse1: "crates.player.phrase.verse1",
  verse2: "crates.player.phrase.verse2",
  verse3: "crates.player.phrase.verse3",
  verse4: "crates.player.phrase.verse4",
  verse5: "crates.player.phrase.verse5",
  verse6: "crates.player.phrase.verse6",
  bridge: "crates.player.phrase.bridge",
};

export const ROLE_KEY: Record<PhraseRole, MessageKey> = {
  intro: "crates.player.role.intro",
  verse: "crates.player.role.groove",
  up: "crates.player.role.build",
  down: "crates.player.role.break",
  chorus: "crates.player.role.drop",
  outro: "crates.player.role.outro",
  bridge: "crates.player.role.bridge",
};

export type PhraseBand = {
  role: PhraseRole;
  timeMs: number;
  endMs: number;
  bars: number;
  name: PhraseName;
};

/** Length of the bar that contains this time. Falls back to four beat steps. */
export function barSpanMs(timeMs: number, beats: readonly AnlzBeat[] | null | undefined): number {
  if (!beats?.length) return 1;
  let previous = -1;
  let gap = 0;
  for (let index = 0; index < beats.length; index += 1) {
    const beat = beats[index];
    if (!beat || beat.beat !== 1) continue;
    if (previous >= 0) {
      gap = beat.timeMs - previous;
      if (beat.timeMs > timeMs) return Math.max(1, gap);
    }
    previous = beat.timeMs;
  }
  if (gap > 0) return gap;
  if (beats.length >= 2) return Math.max(1, ((beats[1]?.timeMs ?? 0) - (beats[0]?.timeMs ?? 0)) * 4);
  return 1;
}

export function phraseDisplayRole(name: PhraseName): PhraseRole {
  if (name.startsWith("intro")) return "intro";
  if (name.startsWith("verse")) return "verse";
  if (name.startsWith("up")) return "up";
  if (name === "down") return "down";
  if (name.startsWith("chorus")) return "chorus";
  if (name.startsWith("outro")) return "outro";
  return "bridge";
}

export function countBars(startMs: number, endMs: number, beats: readonly AnlzBeat[] | null | undefined): number {
  const bar = barSpanMs(startMs, beats);
  if (!(bar > 0) || !(endMs > startMs)) return 0;
  return Math.max(1, Math.round((endMs - startMs) / bar));
}

export function barsRemaining(
  endMs: number,
  timeMs: number,
  beats: readonly AnlzBeat[] | null | undefined,
): number {
  const bar = barSpanMs(timeMs, beats);
  if (!(bar > 0)) return 0;
  return Math.max(0, Math.round((endMs - timeMs) / bar));
}

export function offsetTimeMs(
  timeMs: number,
  offsetBars: number,
  beats: readonly AnlzBeat[] | null | undefined,
): number {
  if (!offsetBars) return timeMs;
  const bar = barSpanMs(timeMs, beats);
  return Math.max(0, Math.round(timeMs + offsetBars * bar));
}

/** Merge consecutive phrases that share a display role. */
export function collapsePhraseBands(
  phrases: readonly AnlzPhrase[] | null | undefined,
  beats: readonly AnlzBeat[] | null | undefined,
): PhraseBand[] {
  if (!phrases?.length) return [];
  const bands: PhraseBand[] = [];
  for (const phrase of phrases) {
    const role = phraseDisplayRole(phrase.name);
    const last = bands[bands.length - 1];
    if (last && last.role === role) {
      last.endMs = phrase.endMs;
      last.bars = countBars(last.timeMs, last.endMs, beats);
      continue;
    }
    bands.push({
      role,
      timeMs: phrase.timeMs,
      endMs: phrase.endMs,
      bars: countBars(phrase.timeMs, phrase.endMs, beats),
      name: phrase.name,
    });
  }
  return bands;
}

export function bandAt(bands: readonly PhraseBand[], timeMs: number): PhraseBand | null {
  if (!bands.length || !Number.isFinite(timeMs)) return null;
  let last: PhraseBand | null = null;
  for (const band of bands) {
    if (timeMs >= band.timeMs - 1 && timeMs < band.endMs) return band;
    if (band.timeMs <= timeMs + 1) last = band;
  }
  return last;
}

export function phraseBoxStyle(
  timeMs: number,
  endMs: number,
  durationMs: number,
): { left: string; width: string } | null {
  if (!(durationMs > 0)) return null;
  const left = Math.max(0, timeMs / durationMs);
  const right = Math.min(1, endMs / durationMs);
  if (!(right > left)) return null;
  return { left: `${left * 100}%`, width: `${Math.max(0.4, (right - left) * 100)}%` };
}

export function phraseProgress(timeMs: number, startMs: number, endMs: number): number {
  const span = endMs - startMs;
  if (!(span > 0)) return 0;
  return Math.min(1, Math.max(0, (timeMs - startMs) / span));
}
