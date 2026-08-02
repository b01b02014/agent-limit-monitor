import { describe, expect, it } from "vitest";
import { defaultActions, DEFAULT_AUTOMATION } from "../../src/shared/defaults";
import { shouldRunAutomation } from "../../src/shared/scheduler";
import type { ProjectConfig, QuotaWindow } from "../../src/shared/types";

const resetAt = "2026-08-02T12:00:00.000Z";
const project: ProjectConfig = {
  id: "test",
  name: "Test",
  agent: "codex",
  cwd: "C:\\work",
  resumeTarget: "",
  actions: defaultActions("codex"),
  automation: {
    ...DEFAULT_AUTOMATION,
    enabled: true,
    quotaWindowId: "codex:five-hour",
    actionId: "continue",
    armedResetAt: resetAt,
    delaySeconds: 30,
    graceSeconds: 900
  },
  lastPrompt: null,
  createdAt: resetAt,
  updatedAt: resetAt
};
const window: QuotaWindow = {
  id: "codex:five-hour",
  provider: "codex",
  label: { en: "5-hour", "zh-TW": "5 小時" },
  remainingPercent: 100,
  usedPercent: 0,
  resetsAt: "2026-08-02T17:00:00.000Z",
  windowMinutes: 300,
  status: "live",
  source: "test"
};

describe("reset scheduler", () => {
  it("waits for the configured delay", () => {
    expect(shouldRunAutomation(project, window, Date.parse(resetAt) + 29_000).reason).toBe("not-due");
  });

  it("runs an armed reset even after the provider reports its next window", () => {
    expect(shouldRunAutomation(project, window, Date.parse(resetAt) + 31_000)).toEqual({ shouldRun: true, reason: "due" });
  });

  it("deduplicates a fired reset", () => {
    const fired = structuredClone(project);
    fired.automation.lastFiredResetAt = resetAt;
    expect(shouldRunAutomation(fired, window, Date.parse(resetAt) + 31_000).reason).toBe("already-fired");
  });
});
