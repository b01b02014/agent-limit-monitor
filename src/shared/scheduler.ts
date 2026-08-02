import type { ProjectConfig, QuotaWindow } from "./types";

export interface AutomationDecision {
  shouldRun: boolean;
  reason:
    | "disabled"
    | "missing-target"
    | "not-due"
    | "already-fired"
    | "outside-grace"
    | "threshold-not-met"
    | "due";
}

export function shouldRunAutomation(
  project: ProjectConfig,
  window: QuotaWindow | undefined,
  nowMs: number
): AutomationDecision {
  const rule = project.automation;
  if (!rule.enabled) return { shouldRun: false, reason: "disabled" };
  const resetAt = rule.armedResetAt ?? window?.resetsAt;
  if (!resetAt || !rule.actionId || !rule.quotaWindowId) {
    return { shouldRun: false, reason: "missing-target" };
  }

  const resetMs = Date.parse(resetAt);
  if (!Number.isFinite(resetMs)) return { shouldRun: false, reason: "missing-target" };
  if (rule.lastFiredResetAt === resetAt) {
    return { shouldRun: false, reason: "already-fired" };
  }

  if (
    rule.onlyIfRemainingAtOrBelow !== null &&
    !rule.armedResetAt &&
    window?.remainingPercent !== null &&
    window?.remainingPercent !== undefined &&
    window.remainingPercent > rule.onlyIfRemainingAtOrBelow
  ) {
    return { shouldRun: false, reason: "threshold-not-met" };
  }

  const dueMs = resetMs + Math.max(0, rule.delaySeconds) * 1_000;
  if (nowMs < dueMs) return { shouldRun: false, reason: "not-due" };
  const latestMs = dueMs + Math.max(0, rule.graceSeconds) * 1_000;
  if (nowMs > latestMs) return { shouldRun: false, reason: "outside-grace" };
  return { shouldRun: true, reason: "due" };
}
