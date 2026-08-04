import { EventEmitter } from "node:events";
import { promises as fs } from "node:fs";
import { emptyProvider } from "../shared/defaults";
import { shouldRunAutomation } from "../shared/scheduler";
import type {
  AgentId,
  AppSettings,
  AppViewState,
  CliStatus,
  ProjectConfig,
  ProviderSnapshot,
  QuotaWindow,
  RunRecord
} from "../shared/types";
import { ActionRunner } from "./action-runner";
import { ClaudeBridgeManager } from "./claude-bridge";
import { detectAllClis } from "./cli";
import { collectAntigravityQuota } from "./collectors/antigravity";
import { collectClaudeQuota } from "./collectors/claude";
import { CodexCollector } from "./collectors/codex";
import { mockProjects, mockProviders, mockRuns } from "./mock-state";
import { AppStore } from "./store";

interface ControllerOptions {
  appVersion: string;
  e2e: boolean;
  onSettingsChanged: (settings: AppSettings) => void;
  onAutomationRun: (projectName: string) => void;
}

export class AppController extends EventEmitter {
  private providers: Record<AgentId, ProviderSnapshot> = {
    codex: emptyProvider("codex"),
    claude: emptyProvider("claude"),
    antigravity: emptyProvider("antigravity")
  };
  private cli: Record<AgentId, CliStatus> = {
    codex: { id: "codex", found: false, executable: null, version: null },
    claude: { id: "claude", found: false, executable: null, version: null },
    antigravity: { id: "antigravity", found: false, executable: null, version: null }
  };
  private runs: RunRecord[] = [];
  private refreshing = false;
  private refreshPromise: Promise<void> | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private schedulerTimer: NodeJS.Timeout | null = null;
  private persistRunsTimer: NodeJS.Timeout | null = null;
  private readonly codex = new CodexCollector();
  private readonly runner: ActionRunner;

  constructor(
    private readonly store: AppStore,
    private readonly claudeBridge: ClaudeBridgeManager,
    private readonly options: ControllerOptions
  ) {
    super();
    this.runner = new ActionRunner((record) => this.handleRunUpdate(record));
  }

  async initialize(): Promise<void> {
    const config = this.store.get();
    this.runs = config.runs;
    this.providers = {
      codex: config.cachedProviders.codex ?? emptyProvider("codex"),
      claude: config.cachedProviders.claude ?? emptyProvider("claude"),
      antigravity: config.cachedProviders.antigravity ?? emptyProvider("antigravity")
    };

    if (this.options.e2e) {
      this.providers = mockProviders();
      this.runs = mockRuns();
      await this.store.update((draft) => {
        draft.projects = mockProjects();
        draft.runs = this.runs;
      });
      this.cli = {
        codex: { id: "codex", found: true, executable: "codex", version: "0.146.0" },
        claude: { id: "claude", found: true, executable: "claude", version: "2.1.195" },
        antigravity: { id: "antigravity", found: true, executable: "agy", version: "1.1.9" }
      };
    } else {
      this.cli = await detectAllClis();
      void this.refreshQuotas();
    }
    this.restartTimers();
    this.emitState();
  }

  dispose(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    if (this.persistRunsTimer) clearTimeout(this.persistRunsTimer);
    this.codex.dispose();
  }

  async getState(): Promise<AppViewState> {
    const config = this.store.get();
    return {
      settings: config.settings,
      providers: structuredClone(this.providers),
      cli: structuredClone(this.cli),
      projects: config.projects,
      runs: structuredClone(this.runs),
      claudeBridge: await this.claudeBridge.getState(),
      refreshing: this.refreshing,
      appVersion: this.options.appVersion,
      platform: process.platform
    };
  }

  async refreshQuotas(): Promise<void> {
    if (this.options.e2e) return;
    if (this.refreshPromise) return this.refreshPromise;
    this.refreshPromise = this.performRefresh();
    try {
      await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppViewState> {
    await this.store.update((draft) => {
      draft.settings = {
        ...draft.settings,
        ...patch,
        pollIntervalSeconds: Math.max(
          90,
          Math.min(3_600, Number(patch.pollIntervalSeconds ?? draft.settings.pollIntervalSeconds))
        )
      };
    });
    const settings = this.store.get().settings;
    this.options.onSettingsChanged(settings);
    this.restartTimers();
    this.emitState();
    return this.getState();
  }

  async saveProject(input: ProjectConfig): Promise<AppViewState> {
    validateProject(input);
    const stat = await fs.stat(input.cwd).catch(() => null);
    if (!stat?.isDirectory()) throw coded("PROJECT_DIRECTORY_INVALID", "The project directory does not exist.");
    const now = new Date().toISOString();
    const project: ProjectConfig = {
      ...structuredClone(input),
      name: input.name.trim(),
      cwd: input.cwd.trim(),
      resumeTarget: input.resumeTarget.trim(),
      createdAt: input.createdAt || now,
      updatedAt: now,
      automation: {
        ...input.automation,
        delaySeconds: Math.max(0, Math.min(86_400, Number(input.automation.delaySeconds) || 0)),
        graceSeconds: Math.max(60, Math.min(86_400, Number(input.automation.graceSeconds) || 900))
      }
    };
    await this.store.update((draft) => {
      const index = draft.projects.findIndex((item) => item.id === project.id);
      if (index >= 0) draft.projects[index] = project;
      else draft.projects.unshift(project);
    });
    this.emitState();
    return this.getState();
  }

  async deleteProject(projectId: string): Promise<AppViewState> {
    if (this.runs.some((run) => run.projectId === projectId && run.status === "running")) {
      throw coded("PROJECT_RUNNING", "Stop the active run before deleting this project.");
    }
    await this.store.update((draft) => {
      draft.projects = draft.projects.filter((item) => item.id !== projectId);
      if (draft.settings.widgetProjectId === projectId) draft.settings.widgetProjectId = null;
    });
    this.emitState();
    return this.getState();
  }

  async runAction(projectId: string, actionId: string, trigger: "manual" | "reset" = "manual"): Promise<RunRecord> {
    const project = this.store.get().projects.find((item) => item.id === projectId);
    if (!project) throw coded("PROJECT_NOT_FOUND", "Project was not found.");
    const action = project.actions.find((item) => item.id === actionId);
    if (!action) throw coded("ACTION_NOT_FOUND", "Action was not found.");

    if (action.mode === "prompt") {
      project.lastPrompt = action.prompt;
      await this.store.update((draft) => {
        const target = draft.projects.find((item) => item.id === project.id);
        if (target) target.lastPrompt = action.prompt;
      });
    }
    return this.runner.run(project, action, trigger);
  }

  async stopRun(runId: string): Promise<void> {
    await this.runner.stop(runId);
  }

  async installClaudeBridge(): Promise<AppViewState> {
    await this.claudeBridge.install();
    await this.refreshClaudeOnly();
    this.emitState();
    return this.getState();
  }

  async uninstallClaudeBridge(): Promise<AppViewState> {
    await this.claudeBridge.uninstall();
    this.providers.claude = emptyProvider("claude");
    this.emitState();
    return this.getState();
  }

  get activeRunCount(): number {
    return this.runner.activeCount;
  }

  private async performRefresh(): Promise<void> {
    await this.evaluateAutomations();
    this.refreshing = true;
    this.emitState();
    const bridgeInstalled = this.store.get().claudeBridge.installed;
    const results = await Promise.allSettled([
      this.codex.collect(),
      collectClaudeQuota(this.store.claudeCachePath, bridgeInstalled),
      collectAntigravityQuota()
    ]);
    const ids: AgentId[] = ["codex", "claude", "antigravity"];
    ids.forEach((id, index) => {
      const result = results[index];
      if (!result) return;
      if (result.status === "fulfilled") {
        this.providers[id] = this.withCacheFallback(id, result.value);
      } else {
        this.providers[id] = this.failureWithCache(id, result.reason);
      }
    });
    this.refreshing = false;
    await this.store.update((draft) => {
      draft.cachedProviders = structuredClone(this.providers);
    });
    this.emitState();
    await this.evaluateAutomations();
  }

  private async refreshClaudeOnly(): Promise<void> {
    const snapshot = await collectClaudeQuota(
      this.store.claudeCachePath,
      this.store.get().claudeBridge.installed
    );
    this.providers.claude = this.withCacheFallback("claude", snapshot);
  }

  private withCacheFallback(id: AgentId, snapshot: ProviderSnapshot): ProviderSnapshot {
    if (snapshot.status === "live" || snapshot.status === "needs-setup") return snapshot;
    const cached = this.store.get().cachedProviders[id];
    if (!cached?.lastLiveAt) return snapshot;
    return {
      ...cached,
      status: "cached",
      checkedAt: snapshot.checkedAt,
      errorCode: snapshot.errorCode,
      errorDetail: snapshot.errorDetail,
      windows: cached.windows.map((window) => ({ ...window, status: "cached" }))
    };
  }

  private failureWithCache(id: AgentId, reason: unknown): ProviderSnapshot {
    const cached = this.store.get().cachedProviders[id];
    const message = reason instanceof Error ? reason.message : String(reason);
    if (cached?.lastLiveAt) {
      return {
        ...cached,
        status: "cached",
        checkedAt: new Date().toISOString(),
        errorCode: "COLLECTOR_FAILED",
        errorDetail: message,
        windows: cached.windows.map((window) => ({ ...window, status: "cached" }))
      };
    }
    return {
      ...emptyProvider(id),
      status: "error",
      errorCode: "COLLECTOR_FAILED",
      errorDetail: message
    };
  }

  private async evaluateAutomations(): Promise<void> {
    const config = this.store.get();
    const windows = new Map<string, QuotaWindow>();
    Object.values(this.providers).forEach((provider) =>
      provider.windows.forEach((window) => windows.set(window.id, window))
    );
    for (const project of config.projects) {
      const target = project.automation.quotaWindowId
        ? windows.get(project.automation.quotaWindowId)
        : undefined;
      const now = Date.now();
      let currentArm = project.automation.armedResetAt;
      const armExpired = currentArm
        ? now > Date.parse(currentArm) + project.automation.delaySeconds * 1_000 + project.automation.graceSeconds * 1_000
        : false;
      if (armExpired) {
        project.automation.armedResetAt = null;
        currentArm = null;
        await this.store.update((draft) => {
          const stored = draft.projects.find((item) => item.id === project.id);
          if (stored) stored.automation.armedResetAt = null;
        });
      }
      const thresholdMet =
        project.automation.onlyIfRemainingAtOrBelow === null ||
        (target?.remainingPercent !== null &&
          target?.remainingPercent !== undefined &&
          target.remainingPercent <= project.automation.onlyIfRemainingAtOrBelow);
      const candidateWithinGrace = target?.resetsAt
        ? now <= Date.parse(target.resetsAt) + project.automation.delaySeconds * 1_000 + project.automation.graceSeconds * 1_000
        : false;
      if (
        project.automation.enabled &&
        project.automation.actionId &&
        target?.resetsAt &&
        thresholdMet &&
        candidateWithinGrace &&
        !currentArm &&
        project.automation.lastFiredResetAt !== target.resetsAt
      ) {
        project.automation.armedResetAt = target.resetsAt;
        await this.store.update((draft) => {
          const stored = draft.projects.find((item) => item.id === project.id);
          if (stored) stored.automation.armedResetAt = target.resetsAt;
        });
      }
      const decision = shouldRunAutomation(project, target, now);
      const resetAt = project.automation.armedResetAt ?? target?.resetsAt;
      if (!decision.shouldRun || !resetAt || !project.automation.actionId) continue;
      await this.store.update((draft) => {
        const stored = draft.projects.find((item) => item.id === project.id);
        if (stored) {
          stored.automation.lastFiredResetAt = resetAt;
          stored.automation.armedResetAt = null;
        }
      });
      try {
        await this.runAction(project.id, project.automation.actionId, "reset");
        this.options.onAutomationRun(project.name);
      } catch (error) {
        const failed: RunRecord = {
          id: `automation-${Date.now()}-${project.id}`,
          projectId: project.id,
          projectName: project.name,
          agent: project.agent,
          actionId: project.automation.actionId,
          actionLabel: { en: "Automatic resume", "zh-TW": "自動繼續" },
          trigger: "reset",
          status: "failed",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          exitCode: null,
          outputTail: "",
          error: error instanceof Error ? error.message : String(error),
          pid: null
        };
        this.handleRunUpdate(failed);
      }
    }
  }

  private handleRunUpdate(record: RunRecord): void {
    const index = this.runs.findIndex((item) => item.id === record.id);
    if (index >= 0) this.runs[index] = record;
    else this.runs.unshift(record);
    this.runs = this.runs.slice(0, 100);
    if (this.persistRunsTimer) clearTimeout(this.persistRunsTimer);
    this.persistRunsTimer = setTimeout(() => {
      void this.store.update((draft) => {
        draft.runs = structuredClone(this.runs);
      });
    }, 500);
    this.emitState();
  }

  private restartTimers(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    if (this.options.e2e) return;
    const pollSeconds = Math.max(90, this.store.get().settings.pollIntervalSeconds);
    this.pollTimer = setInterval(() => void this.refreshQuotas(), pollSeconds * 1_000);
    this.schedulerTimer = setInterval(() => void this.evaluateAutomations(), 15_000);
  }

  private emitState(): void {
    this.emit("state");
  }
}

function validateProject(project: ProjectConfig): void {
  if (!project.id || !project.name.trim()) throw coded("PROJECT_NAME_REQUIRED", "Project name is required.");
  if (!project.cwd.trim()) throw coded("PROJECT_DIRECTORY_REQUIRED", "Project directory is required.");
  if (project.resumeTarget.trim() && !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/.test(project.resumeTarget.trim())) {
    throw coded(
      "RESUME_TARGET_INVALID",
      "Session and conversation IDs may contain only letters, numbers, dots, underscores, colons, and hyphens."
    );
  }
  if (!Array.isArray(project.actions) || project.actions.length === 0) {
    throw coded("PROJECT_ACTION_REQUIRED", "Add at least one action.");
  }
  for (const action of project.actions) {
    if (!action.id || !action.label.en.trim() || !action.label["zh-TW"].trim()) {
      throw coded("ACTION_LABEL_REQUIRED", "Every action needs English and Chinese labels.");
    }
    if (!action.prompt.trim()) throw coded("ACTION_PROMPT_REQUIRED", "Every action needs a prompt.");
  }
  if (
    project.automation.enabled &&
    (!project.automation.quotaWindowId || !project.automation.actionId)
  ) {
    throw coded("AUTOMATION_TARGET_REQUIRED", "Choose a quota window and action for automation.");
  }
}

function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
