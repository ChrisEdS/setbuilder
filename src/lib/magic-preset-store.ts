import type { MagicRule } from "@/lib/magic-cue";

type Listener = () => void;

const listeners = new Set<Listener>();
let rules: MagicRule[] | null = null;
let learnedFrom = 0;

export function setLearnedMagicRules(next: MagicRule[] | null, tracks = 0) {
  rules = next?.length ? next : null;
  learnedFrom = next?.length ? tracks : 0;
  for (const listener of listeners) listener();
}

export function getLearnedMagicRules(): MagicRule[] | null {
  return rules;
}

export function getLearnedMagicCount(): number {
  return learnedFrom;
}

export function subscribeLearnedMagic(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
