import { defaultActions } from "../shared/defaults";
import type { AgentId, ProjectConfig, ProviderSnapshot, RunRecord } from "../shared/types";

export function mockProviders(now = new Date()): Record<AgentId, ProviderSnapshot> {
  const iso = now.toISOString();
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
  return {
    codex: {
      provider: "codex",
      displayName: "Codex",
      status: "live",
      checkedAt: iso,
      lastLiveAt: iso,
      source: "Codex app-server",
      plan: "Plus",
      windows: [
        quota("codex:five-hour", "codex", "5-hour", "5 小時", 68, later(94), 300),
        quota("codex:weekly", "codex", "Weekly", "每週", 42, later(4_620), 10_080)
      ]
    },
    claude: {
      provider: "claude",
      displayName: "Claude Code",
      status: "live",
      checkedAt: iso,
      lastLiveAt: iso,
      source: "Claude Code status line",
      plan: "CLI 2.1.195",
      windows: [
        quota("claude:five-hour", "claude", "5-hour", "5 小時", 31, later(37), 300),
        quota("claude:weekly", "claude", "Weekly", "每週", 74, later(6_220), 10_080)
      ]
    },
    antigravity: {
      provider: "antigravity",
      displayName: "Antigravity",
      status: "live",
      checkedAt: iso,
      lastLiveAt: iso,
      source: "Antigravity local language server",
      plan: "Google AI Pro",
      experimental: true,
      windows: [
        quota("antigravity:gemini", "antigravity", "Gemini pool", "Gemini 額度池", 83, later(182), null),
        quota(
          "antigravity:non-google",
          "antigravity",
          "Claude + GPT pool",
          "Claude + GPT 額度池",
          12,
          later(28),
          null
        )
      ]
    }
  };
}

export function mockProjects(now = new Date()): ProjectConfig[] {
  const iso = now.toISOString();
  return [
    project("demo-codex", "Exam corpus", "codex", "Z:\\projects\\exam-corpus", iso),
    project("demo-claude", "Desktop sync", "claude", "Z:\\projects\\desktop-sync", iso),
    project("demo-agy", "Research agent", "antigravity", "Z:\\projects\\research-agent", iso)
  ];
}

export function mockRuns(now = new Date()): RunRecord[] {
  return [
    {
      id: "demo-run",
      projectId: "demo-codex",
      projectName: "Exam corpus",
      agent: "codex",
      actionId: "continue",
      actionLabel: { en: "Continue", "zh-TW": "繼續" },
      trigger: "manual",
      status: "succeeded",
      startedAt: new Date(now.getTime() - 8 * 60_000).toISOString(),
      finishedAt: new Date(now.getTime() - 3 * 60_000).toISOString(),
      exitCode: 0,
      outputTail: "Indexed 18 new documents.\nVerified split-question output.\nAll checks passed.\n",
      error: null,
      pid: null
    }
  ];
}

function quota(
  id: string,
  provider: AgentId,
  en: string,
  zhTW: string,
  remainingPercent: number,
  resetsAt: string,
  windowMinutes: number | null
) {
  return {
    id,
    provider,
    label: { en, "zh-TW": zhTW },
    remainingPercent,
    usedPercent: 100 - remainingPercent,
    resetsAt,
    windowMinutes,
    status: "live" as const,
    source: provider === "antigravity" ? "Antigravity local language server" : `${provider} local source`
  };
}

function project(id: string, name: string, agent: AgentId, cwd: string, iso: string): ProjectConfig {
  return {
    id,
    name,
    agent,
    cwd,
    resumeTarget: "",
    actions: defaultActions(agent),
    automation: {
      enabled: id === "demo-agy",
      quotaWindowId: id === "demo-agy" ? "antigravity:non-google" : null,
      actionId: id === "demo-agy" ? "continue" : null,
      delaySeconds: 30,
      graceSeconds: 900,
      onlyIfRemainingAtOrBelow: 10,
      armedResetAt: null,
      lastFiredResetAt: null
    },
    lastPrompt: null,
    createdAt: iso,
    updatedAt: iso
  };
}
