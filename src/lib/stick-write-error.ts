import { errorText, LocalizedError } from "@/lib/i18n/error";
import type { Translate } from "@/lib/i18n/core";

export type StickWriteKind = "permission" | "locked" | "refused" | "other";

/** Chromium / Node / our volume client often throw a permission token, not a sentence. */
export function isUselessWriteDetail(detail: string): boolean {
  const folded = detail.trim().replace(/[\s_-]+/g, "");
  if (!folded) return true;
  return /^(write|read|volume|error|denied|abort|failed|notallowederror|securityerror|stickwriteerror)$/i.test(
    folded,
  );
}

function errorBlob(error: unknown): string {
  if (error instanceof Error) return `${error.name} ${error.message}`;
  return String(error ?? "");
}

export function classifyStickWriteError(error: unknown): StickWriteKind {
  if (error instanceof LocalizedError) {
    if (
      error.key === "builder.energy.denied" ||
      error.key === "builder.tags.noPermission"
    ) {
      return "permission";
    }
    if (
      error.key === "builder.tags.locked" ||
      error.key === "builder.energy.writeLocked"
    ) {
      return "locked";
    }
    if (
      error.key === "builder.energy.writeFailed" ||
      error.key === "builder.tags.stickWrite"
    ) {
      return "refused";
    }
  }

  const blob = errorBlob(error);
  if (
    /NotAllowed|SecurityError|permission|denied/i.test(blob) &&
    !/EBUSY|EPERM|EACCES|NoModificationAllowed|NotReadable|locked|in use|busy/i.test(
      blob,
    )
  ) {
    return "permission";
  }
  if (
    /NoModificationAllowed|NotReadable|EBUSY|EPERM|EACCES|locked|in use|busy/i.test(
      blob,
    )
  ) {
    return "locked";
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (/StickWriteError/i.test(blob) || (message.trim() !== "" && isUselessWriteDetail(message))) {
    return "refused";
  }
  if (/could not be read or written|nicht gelesen oder geschrieben/i.test(blob)) {
    return "refused";
  }
  return "other";
}

/** Status line for a named MP3 tag write. Never a bare `: write`. */
export function tagWriteStatus(name: string, error: unknown, t: Translate): string {
  const kind = classifyStickWriteError(error);
  if (kind === "permission") return t("builder.tags.noPermission", { name });
  if (kind === "locked") return t("builder.tags.locked", { name });
  if (kind === "refused") return t("builder.tags.stickWrite", { name });
  const detail = errorText(error, t).trim();
  if (detail && !isUselessWriteDetail(detail)) {
    return t("builder.tags.failedReason", { name, reason: detail });
  }
  return t("builder.tags.failed", { name });
}

/** Reason shown in an energy scan / write status line. */
export function energyWriteReason(error: unknown, t: Translate): string {
  const kind = classifyStickWriteError(error);
  if (kind === "permission") return t("builder.energy.denied");
  if (kind === "locked") return t("builder.energy.writeLocked");
  if (kind === "refused") return t("builder.energy.writeFailed");
  if (error instanceof LocalizedError) return t(error.key, error.vars);
  const detail = errorText(error, t).trim();
  if (detail && !isUselessWriteDetail(detail)) return detail;
  return t("builder.energy.writeFailed");
}

/** Measure vs write failure for the energy scan tally. */
export function energyScanFailure(error: unknown, t: Translate): string {
  if (error instanceof LocalizedError) return t(error.key, error.vars);
  const kind = classifyStickWriteError(error);
  if (kind !== "other") return energyWriteReason(error, t);
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (
    !raw.trim() ||
    isUselessWriteDetail(raw) ||
    raw.includes("Exception catching is disabled") ||
    raw === "Could not measure energy from this file"
  ) {
    return t("builder.energy.measureFailed");
  }
  return raw.trim();
}
