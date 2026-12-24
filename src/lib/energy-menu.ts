/** What the set-wide Energy menu is allowed to offer. */
export type EnergyMenuGate = "actions" | "stick" | "files" | "loading";

/**
 * Without a stick, or without file paths, the menu must not list four
 * zero-count actions. The stick check wins when both are missing.
 * Measure/recalculate wait until the automatic tag read has finished.
 */
export function energyMenuGate(input: {
  stickReady: boolean;
  fileCount: number;
  tagsReady?: boolean;
}): EnergyMenuGate {
  if (!input.stickReady) return "stick";
  if (input.fileCount < 1) return "files";
  if (input.tagsReady === false) return "loading";
  return "actions";
}
