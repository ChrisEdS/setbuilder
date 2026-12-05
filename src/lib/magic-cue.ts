import {
  snapCueTime,
  structureCues,
  type AnlzBeat,
  type AnlzPhrase,
  type StructureCueLabel,
  type StructurePass,
} from "@/lib/anlz-cues";
import type { MessageKey } from "@/lib/i18n/core";
import {
  barSpanMs,
  offsetTimeMs,
  phraseDisplayRole,
  type PhraseRole,
} from "@/lib/phrase-map";
import { CUE_SLOT_COUNT, type TrackCue } from "@/lib/set";

export type MagicTargetKind = "section" | "mixIn" | "mixOut" | "audioStart";

export type MagicRule = {
  pad: number;
  kind: MagicTargetKind;
  role?: PhraseRole;
  occurrence?: number;
  offsetBars?: number;
  loopBars?: number;
};

export type MagicPreset = {
  id: "mix" | "out" | "custom";
  pass?: StructurePass;
  rules?: readonly MagicRule[];
};

export type MagicLabel = StructureCueLabel | PhraseRole | "mixIn" | "mixOut" | "audioStart";

export type MagicCue = {
  slot: number;
  timeMs: number;
  label: MagicLabel;
  offsetBars: number;
  endMs?: number;
};

export const MAGIC_PRESETS: readonly MagicPreset[] = [
  { id: "mix", pass: "play" },
  { id: "out", pass: "skip" },
];

const LABEL_KEY: Record<MagicLabel, MessageKey> = {
  start: "crates.player.structure.start",
  entry: "crates.player.structure.entry",
  build: "crates.player.structure.build",
  verse: "crates.player.structure.verse",
  drop: "crates.player.structure.drop",
  dropEnd: "crates.player.structure.dropEnd",
  drop2: "crates.player.structure.drop2",
  break: "crates.player.structure.break",
  bridge: "crates.player.structure.bridge",
  outro: "crates.player.structure.outro",
  intro: "crates.player.role.intro",
  chorus: "crates.player.role.drop",
  up: "crates.player.role.build",
  down: "crates.player.role.break",
  mixIn: "crates.player.structure.entry",
  mixOut: "crates.player.structure.outro",
  audioStart: "crates.player.structure.start",
};

export function magicCueMessageKey(label: MagicLabel): MessageKey {
  return LABEL_KEY[label];
}

export function magicToTrackCues(
  cues: readonly MagicCue[],
  nameOf: (key: MessageKey) => string,
): TrackCue[] {
  return cues.map((cue) => ({
    slot: cue.slot,
    timeMs: cue.timeMs,
    name: nameOf(magicCueMessageKey(cue.label)),
    ...(cue.endMs != null && cue.endMs > cue.timeMs ? { endMs: cue.endMs } : {}),
  }));
}

function occurrenceOf(phrases: readonly AnlzPhrase[], phrase: AnlzPhrase): number {
  const role = phraseDisplayRole(phrase.name);
  let count = 0;
  for (const item of phrases) {
    if (phraseDisplayRole(item.name) !== role) continue;
    count += 1;
    if (item.timeMs === phrase.timeMs) return count;
  }
  return count;
}

function nthSection(phrases: readonly AnlzPhrase[], role: PhraseRole, occurrence: number): AnlzPhrase | null {
  let count = 0;
  for (const phrase of phrases) {
    if (phraseDisplayRole(phrase.name) !== role) continue;
    count += 1;
    if (count === occurrence) return phrase;
  }
  return null;
}

function loopEnd(timeMs: number, loopBars: number | undefined, beats: readonly AnlzBeat[]): number | undefined {
  if (!loopBars || loopBars < 1) return undefined;
  const end = offsetTimeMs(timeMs, loopBars, beats);
  return end > timeMs ? end : undefined;
}

function fromStructure(
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  quantize: boolean,
  pass: StructurePass,
  offsetBars: number,
): MagicCue[] {
  return structureCues(phrases, beats, quantize, pass).map((cue) => {
    const timeMs = snapCueTime(offsetTimeMs(cue.timeMs, offsetBars, beats), beats, quantize);
    return { slot: cue.slot, timeMs, label: cue.label, offsetBars };
  });
}

function resolveRule(
  rule: MagicRule,
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  quantize: boolean,
): { timeMs: number; label: MagicLabel } | null {
  let timeMs: number | null = null;
  let label: MagicLabel = "verse";
  if (rule.kind === "audioStart") {
    timeMs = phrases[0]?.timeMs ?? 0;
    label = "audioStart";
  } else if (rule.kind === "mixIn") {
    timeMs = structureCues(phrases, beats, quantize, "play").find((cue) => cue.label === "entry")?.timeMs ?? null;
    label = "mixIn";
  } else if (rule.kind === "mixOut") {
    timeMs = structureCues(phrases, beats, quantize, "play").find((cue) => cue.label === "outro")?.timeMs ?? null;
    label = "mixOut";
  } else if (rule.role) {
    const phrase = nthSection(phrases, rule.role, rule.occurrence ?? 1);
    if (!phrase) return null;
    timeMs = phrase.timeMs;
    label = rule.role;
  }
  if (timeMs == null) return null;
  const shifted = snapCueTime(offsetTimeMs(timeMs, rule.offsetBars ?? 0, beats), beats, quantize);
  return { timeMs: shifted, label };
}

function fromRules(
  phrases: readonly AnlzPhrase[],
  beats: readonly AnlzBeat[],
  quantize: boolean,
  rules: readonly MagicRule[],
  offsetBars: number,
): MagicCue[] {
  const cues: MagicCue[] = [];
  const used = new Set<number>();
  for (const rule of rules) {
    if (rule.pad < 0 || rule.pad >= CUE_SLOT_COUNT || used.has(rule.pad)) continue;
    const resolved = resolveRule(rule, phrases, beats, quantize);
    if (!resolved) continue;
    const timeMs = snapCueTime(offsetTimeMs(resolved.timeMs, offsetBars, beats), beats, quantize);
    used.add(rule.pad);
    cues.push({
      slot: rule.pad,
      timeMs,
      label: resolved.label,
      offsetBars: (rule.offsetBars ?? 0) + offsetBars,
      ...(loopEnd(timeMs, rule.loopBars, beats) != null
        ? { endMs: loopEnd(timeMs, rule.loopBars, beats) }
        : {}),
    });
  }
  return cues.sort((left, right) => left.slot - right.slot);
}

/** Overlay cues from a Mix/Out map or a learned pad-by-pad preset. Never writes user A–H. */
export function magicCues(
  phrases: readonly AnlzPhrase[] | null | undefined,
  beats: readonly AnlzBeat[] | null | undefined,
  quantize: boolean,
  preset: MagicPreset,
  offsetBars = 0,
): MagicCue[] {
  if (!phrases?.length || !beats?.length) return [];
  if (preset.rules?.length) return fromRules(phrases, beats, quantize, preset.rules, offsetBars);
  return fromStructure(phrases, beats, quantize, preset.pass ?? "play", offsetBars);
}

export type MagicSample = {
  cues: readonly TrackCue[];
  phrases: readonly AnlzPhrase[];
  beats: readonly AnlzBeat[];
};

function nearestPhrase(phrases: readonly AnlzPhrase[], timeMs: number): AnlzPhrase | null {
  let best: AnlzPhrase | null = null;
  let dist = Infinity;
  for (const phrase of phrases) {
    const gap = Math.abs(phrase.timeMs - timeMs);
    if (gap < dist) {
      best = phrase;
      dist = gap;
    }
  }
  return best;
}

/**
 * Majority vote per pad: which section the cue sits on, which occurrence,
 * and how many bars from that section start.
 */
export function learnMagicRules(samples: readonly MagicSample[]): MagicRule[] {
  const votes = new Map<string, { count: number; rule: MagicRule }>();
  for (const sample of samples) {
    if (!sample.cues.length || !sample.phrases.length || !sample.beats.length) continue;
    for (const cue of sample.cues) {
      if (cue.slot < 0 || cue.slot >= CUE_SLOT_COUNT) continue;
      const phrase = nearestPhrase(sample.phrases, cue.timeMs);
      if (!phrase) continue;
      const bar = barSpanMs(phrase.timeMs, sample.beats);
      if (!(bar > 0)) continue;
      const offsetBars = Math.round((cue.timeMs - phrase.timeMs) / bar);
      const role = phraseDisplayRole(phrase.name);
      const occurrence = occurrenceOf(sample.phrases, phrase);
      const key = `${cue.slot}:${role}:${occurrence}:${offsetBars}`;
      const existing = votes.get(key);
      if (existing) existing.count += 1;
      else {
        votes.set(key, {
          count: 1,
          rule: { pad: cue.slot, kind: "section", role, occurrence, offsetBars },
        });
      }
    }
  }
  const best = new Map<number, { count: number; rule: MagicRule }>();
  for (const vote of votes.values()) {
    const current = best.get(vote.rule.pad);
    if (!current || vote.count > current.count) best.set(vote.rule.pad, vote);
  }
  return [...best.values()]
    .filter((vote) => vote.count >= 1)
    .map((vote) => vote.rule)
    .sort((left, right) => left.pad - right.pad);
}

export function learnedPreset(rules: readonly MagicRule[]): MagicPreset {
  return { id: "custom", rules };
}
