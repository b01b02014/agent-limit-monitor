import { describe, expect, it } from "vitest";
import { DEFAULT_AUTOMATION, DEFAULT_SETTINGS, defaultActions, emptyProvider } from "../../src/shared/defaults";
import { buildWidgetView, toAvailability } from "../../src/shared/widget-view";
import type {
  AgentId,
  AppViewState,
  ProjectConfig,
  ProviderSnapshot,
  QuotaWindow
} from "../../src/shared/types";

const RESET_5H = "2026-08-04T15:00:00.000Z";
const RESET_WEEK = "2026-08-09T00:00:00.000Z";

function quota(id: string, provider: AgentId, remaining: number | null, resetsAt: string | null): QuotaWindow {
  return {
    id,
    provider,
    label: { en: id, "zh-TW": id },
    remainingPercent: remaining,
    usedPercent: remaining === null ? null : 100 - remaining,
    resetsAt,
    windowMinutes: id.includes("weekly") ? 10_080 : 300,
    status: remaining === null ? "unsupported" : "live",
    source: "test"
  };
}

function provider(id: AgentId, windows: QuotaWindow[]): ProviderSnapshot {
  return {
    ...emptyProvider(id),
    status: "live",
    lastLiveAt: "2026-08-04T12:00:00.000Z",
    windows
  };
}

function projectOf(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    id: "p1",
    name: "Demo",
    agent: "claude",
    cwd: "/tmp/demo",
    resumeTarget: "",
    actions: defaultActions("claude"),
    automation: { ...DEFAULT_AUTOMATION },
    lastPrompt: null,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides
  };
}

function stateOf(overrides: Partial<AppViewState> = {}): AppViewState {
  return {
    settings: { ...DEFAULT_SETTINGS },
    providers: {
      codex: provider("codex", [
        quota("codex:five-hour", "codex", null, null),
        quota("codex:weekly", "codex", 0, RESET_WEEK)
      ]),
      claude: provider("claude", [
        quota("claude:five-hour", "claude", 62, RESET_5H),
        quota("claude:weekly", "claude", 88, RESET_WEEK)
      ]),
      antigravity: emptyProvider("antigravity")
    },
    cli: {
      codex: { id: "codex", found: true, executable: "codex", version: "0.146.0" },
      claude: { id: "claude", found: true, executable: "claude", version: "2.1.195" },
      antigravity: { id: "antigravity", found: false, executable: null, version: null }
    },
    projects: [projectOf()],
    runs: [],
    claudeBridge: {
      installed: true,
      settingsPath: "/home/.claude/settings.json",
      cachePath: "/data/claude-quota.json",
      canInstall: true,
      issue: null
    },
    refreshing: false,
    appVersion: "0.2.0",
    platform: "win32",
    ...overrides
  };
}

describe("availability grading", () => {
  it("grades a window by how much is left", () => {
    expect(toAvailability(null)).toBe("unknown");
    expect(toAvailability(0)).toBe("blocked");
    expect(toAvailability(15)).toBe("limited");
    expect(toAvailability(15.1)).toBe("available");
    expect(toAvailability(80)).toBe("available");
  });
});

describe("widget view", () => {
  it("keeps both the 5-hour and the weekly window for every agent", () => {
    const view = buildWidgetView(stateOf());
    const claude = view.providers.find((item) => item.provider === "claude");
    expect(claude?.windows.map((item) => item.id)).toEqual(["claude:five-hour", "claude:weekly"]);
  });

  it("reports the tightest window as the provider availability", () => {
    const view = buildWidgetView(stateOf());
    const claude = view.providers.find((item) => item.provider === "claude");
    expect(claude?.worstRemaining).toBe(62);
    expect(claude?.nextResetAt).toBe(RESET_5H);
    expect(claude?.availability).toBe("available");
  });

  it("ignores windows that report nothing when grading a provider", () => {
    const view = buildWidgetView(stateOf());
    const codex = view.providers.find((item) => item.provider === "codex");
    expect(codex?.worstRemaining).toBe(0);
    expect(codex?.nextResetAt).toBe(RESET_WEEK);
    expect(codex?.availability).toBe("blocked");
  });

  it("summarises the worst agent as the overall state", () => {
    expect(buildWidgetView(stateOf()).overall).toBe("blocked");
  });

  it("stays unknown when nothing has reported yet", () => {
    const empty = stateOf({
      providers: {
        codex: emptyProvider("codex"),
        claude: emptyProvider("claude"),
        antigravity: emptyProvider("antigravity")
      }
    });
    expect(buildWidgetView(empty).overall).toBe("unknown");
  });

  it("only shows the agents chosen in settings", () => {
    const view = buildWidgetView(
      stateOf({ settings: { ...DEFAULT_SETTINGS, widgetProviders: ["claude"] } })
    );
    expect(view.providers.map((item) => item.provider)).toEqual(["claude"]);
  });

  it("falls back to every agent when the selection is empty", () => {
    const view = buildWidgetView(stateOf({ settings: { ...DEFAULT_SETTINGS, widgetProviders: [] } }));
    expect(view.providers).toHaveLength(3);
  });

  it("pins the project chosen for the widget", () => {
    const second = projectOf({ id: "p2", name: "Second" });
    const view = buildWidgetView(
      stateOf({
        projects: [projectOf(), second],
        settings: { ...DEFAULT_SETTINGS, widgetProjectId: "p2" }
      })
    );
    expect(view.project?.project.id).toBe("p2");
    expect(view.projectCount).toBe(2);
  });

  it("falls back to the first project when the pinned one is gone", () => {
    const view = buildWidgetView(stateOf({ settings: { ...DEFAULT_SETTINGS, widgetProjectId: "missing" } }));
    expect(view.project?.project.id).toBe("p1");
  });

  it("reports no project without blowing up", () => {
    expect(buildWidgetView(stateOf({ projects: [] })).project).toBeNull();
  });

  it("counts the delay when working out the automatic start time", () => {
    const view = buildWidgetView(
      stateOf({
        projects: [
          projectOf({
            automation: {
              ...DEFAULT_AUTOMATION,
              enabled: true,
              quotaWindowId: "claude:five-hour",
              actionId: "continue",
              delaySeconds: 120
            }
          })
        ]
      })
    );
    expect(view.project?.automation.enabled).toBe(true);
    expect(view.project?.automation.dueAt).toBe("2026-08-04T15:02:00.000Z");
    expect(view.project?.automation.actionLabel?.en).toBe("Continue");
    expect(view.project?.automation.windowLabel?.en).toBe("claude:five-hour");
  });

  it("clears the due time once that reset has already fired", () => {
    const view = buildWidgetView(
      stateOf({
        projects: [
          projectOf({
            automation: {
              ...DEFAULT_AUTOMATION,
              enabled: true,
              quotaWindowId: "claude:five-hour",
              actionId: "continue",
              lastFiredResetAt: RESET_5H
            }
          })
        ]
      })
    );
    expect(view.project?.automation.dueAt).toBeNull();
  });

  it("hides the due time while automation is switched off", () => {
    const view = buildWidgetView(
      stateOf({
        projects: [
          projectOf({
            automation: { ...DEFAULT_AUTOMATION, quotaWindowId: "claude:five-hour", actionId: "continue" }
          })
        ]
      })
    );
    expect(view.project?.automation.enabled).toBe(false);
    expect(view.project?.automation.dueAt).toBeNull();
  });

  it("marks an armed rule and surfaces the running state", () => {
    const view = buildWidgetView(
      stateOf({
        projects: [
          projectOf({
            automation: {
              ...DEFAULT_AUTOMATION,
              enabled: true,
              quotaWindowId: "claude:five-hour",
              actionId: "continue",
              armedResetAt: RESET_5H
            }
          })
        ],
        runs: [
          {
            id: "run-1",
            projectId: "p1",
            projectName: "Demo",
            agent: "claude",
            actionId: "continue",
            actionLabel: { en: "Continue", "zh-TW": "繼續" },
            trigger: "manual",
            status: "running",
            startedAt: "2026-08-04T12:30:00.000Z",
            finishedAt: null,
            exitCode: null,
            outputTail: "",
            error: null,
            pid: 1234
          }
        ]
      })
    );
    expect(view.project?.automation.armed).toBe(true);
    expect(view.project?.running).toBe(true);
    expect(view.project?.runningId).toBe("run-1");
  });
});
