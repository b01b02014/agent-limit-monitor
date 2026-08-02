import type {
  AgentId,
  AppSettings,
  AutomationRule,
  PersistedConfig,
  ProjectAction,
  ProviderSnapshot,
  QuotaWindow
} from "./types";

export const DEFAULT_SETTINGS: AppSettings = {
  locale: "en",
  theme: "system",
  pollIntervalSeconds: 90,
  keepInTray: true,
  launchAtLogin: false,
  preventSleepWhileRunning: true,
  notifyOnReset: true
};

export const DEFAULT_AUTOMATION: AutomationRule = {
  enabled: false,
  quotaWindowId: null,
  actionId: null,
  delaySeconds: 30,
  graceSeconds: 900,
  onlyIfRemainingAtOrBelow: null,
  armedResetAt: null,
  lastFiredResetAt: null
};

export function defaultActions(agent: AgentId): ProjectAction[] {
  return [
    {
      id: "continue",
      label: { en: "Continue", "zh-TW": "繼續" },
      prompt:
        "Continue the current project. Review the latest state, take the next unfinished task, verify the work, and keep going until complete or genuinely blocked.",
      mode: "prompt",
      confirmBeforeRun: false
    },
    {
      id: "resend",
      label: { en: "Resend", "zh-TW": "重送" },
      prompt:
        "Retry the last unfinished step. Inspect the most recent failure or interruption, correct it, and continue the project.",
      mode: "repeat-last",
      confirmBeforeRun: false
    },
    {
      id: "loop",
      label: { en: "Loop", "zh-TW": "循環" },
      prompt: agent === "codex" ? "Continue autonomously until the project is complete or genuinely blocked." : "/loop",
      mode: "prompt",
      confirmBeforeRun: true
    }
  ];
}

export function emptyProvider(provider: AgentId, now = new Date()): ProviderSnapshot {
  const names: Record<AgentId, string> = {
    codex: "Codex",
    claude: "Claude Code",
    antigravity: "Antigravity"
  };
  const windows: Record<AgentId, QuotaWindow[]> = {
    codex: [
      emptyWindow("codex:five-hour", provider, "5-hour", "5 小時"),
      emptyWindow("codex:weekly", provider, "Weekly", "每週")
    ],
    claude: [
      emptyWindow("claude:five-hour", provider, "5-hour", "5 小時"),
      emptyWindow("claude:weekly", provider, "Weekly", "每週")
    ],
    antigravity: [
      emptyWindow("antigravity:gemini", provider, "Gemini pool", "Gemini 額度池"),
      emptyWindow("antigravity:non-google", provider, "Claude + GPT pool", "Claude + GPT 額度池")
    ]
  };
  return {
    provider,
    displayName: names[provider],
    status: provider === "claude" ? "needs-setup" : "unavailable",
    checkedAt: now.toISOString(),
    lastLiveAt: null,
    source: provider === "claude" ? "Claude Code status line" : "Not connected",
    plan: null,
    windows: windows[provider],
    experimental: provider === "antigravity"
  };
}

function emptyWindow(
  id: string,
  provider: AgentId,
  en: string,
  zhTW: string
): QuotaWindow {
  return {
    id,
    provider,
    label: { en, "zh-TW": zhTW },
    remainingPercent: null,
    usedPercent: null,
    resetsAt: null,
    windowMinutes: null,
    status: provider === "claude" ? "needs-setup" : "unavailable",
    source: ""
  };
}

export function defaultConfig(): PersistedConfig {
  return {
    schemaVersion: 1,
    settings: { ...DEFAULT_SETTINGS },
    projects: [],
    runs: [],
    cachedProviders: {},
    claudeBridge: {
      installed: false,
      installedCommand: null,
      originalStatusLine: null,
      installedAt: null
    }
  };
}

export function clampPercent(value: unknown): number | null {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.min(100, Math.max(0, numeric));
}
