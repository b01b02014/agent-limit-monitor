import { promises as fs } from "node:fs";
import path from "node:path";
import {
  DEFAULT_AUTOMATION,
  DEFAULT_SETTINGS,
  DEFAULT_WIDGET_BOUNDS,
  defaultActions,
  defaultConfig
} from "../shared/defaults";
import type { AgentId, PersistedConfig, ProjectAction, ProjectConfig, WidgetBounds } from "../shared/types";

export class AppStore {
  readonly configPath: string;
  readonly claudeCachePath: string;
  readonly bridgeConfigPath: string;
  readonly bridgeScriptPath: string;

  private data: PersistedConfig = defaultConfig();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(readonly userDataPath: string) {
    this.configPath = path.join(userDataPath, "config.json");
    this.claudeCachePath = path.join(userDataPath, "claude-quota.json");
    this.bridgeConfigPath = path.join(userDataPath, "claude-bridge.json");
    this.bridgeScriptPath = path.join(userDataPath, "bridges", "claude-statusline-bridge.cjs");
  }

  async initialize(): Promise<void> {
    await fs.mkdir(this.userDataPath, { recursive: true });
    try {
      const raw = await fs.readFile(this.configPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<PersistedConfig>;
      this.data = normalizeConfig(parsed);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        const backupPath = `${this.configPath}.invalid-${Date.now()}`;
        await fs.copyFile(this.configPath, backupPath).catch(() => undefined);
      }
      this.data = defaultConfig();
      await this.flush();
    }
  }

  get(): PersistedConfig {
    return structuredClone(this.data);
  }

  async update(mutator: (draft: PersistedConfig) => void): Promise<PersistedConfig> {
    const draft = structuredClone(this.data);
    mutator(draft);
    this.data = normalizeConfig(draft);
    await this.flush();
    return this.get();
  }

  private async flush(): Promise<void> {
    const payload = `${JSON.stringify(this.data, null, 2)}\n`;
    const tempPath = `${this.configPath}.tmp`;
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.configPath), { recursive: true });
      await fs.writeFile(tempPath, payload, { encoding: "utf8", mode: 0o600 });
      await fs.rename(tempPath, this.configPath);
    });
    return this.writeQueue;
  }
}

const KNOWN_AGENTS: AgentId[] = ["codex", "claude", "antigravity"];

/**
 * Projects saved before 0.2.0 have no Goal button. Adding the preset here means the
 * action shows up after an update instead of only on newly created projects.
 */
function normalizeProject(project: ProjectConfig): ProjectConfig {
  const actions = Array.isArray(project.actions) ? project.actions : [];
  const withGoal = actions.some((action) => action.id === "goal")
    ? actions
    : insertGoal(actions, project.agent);
  return {
    ...project,
    actions: withGoal,
    automation: {
      ...DEFAULT_AUTOMATION,
      ...(project.automation ?? {}),
      armedResetAt: project.automation?.armedResetAt ?? null
    }
  };
}

function insertGoal(actions: ProjectAction[], agent: AgentId): ProjectAction[] {
  const goal = defaultActions(agent).find((action) => action.id === "goal");
  if (!goal || actions.length === 0) return actions;
  const index = actions.findIndex((action) => action.id === "loop");
  const next = [...actions];
  next.splice(index >= 0 ? index : next.length, 0, goal);
  return next;
}

function normalizeWidgetProviders(value: unknown): AgentId[] {
  if (!Array.isArray(value)) return [...DEFAULT_SETTINGS.widgetProviders];
  const selected = KNOWN_AGENTS.filter((agent) => value.includes(agent));
  return selected.length > 0 ? selected : [...DEFAULT_SETTINGS.widgetProviders];
}

function normalizeWidgetBounds(value: unknown): WidgetBounds {
  const record = value && typeof value === "object" ? (value as Partial<WidgetBounds>) : {};
  const numberOrNull = (input: unknown): number | null => {
    const numeric = Number(input);
    return Number.isFinite(numeric) ? Math.round(numeric) : null;
  };
  return {
    x: numberOrNull(record.x),
    y: numberOrNull(record.y),
    width: clamp(Number(record.width), 240, 640, DEFAULT_WIDGET_BOUNDS.width),
    height: clamp(Number(record.height), 130, 900, DEFAULT_WIDGET_BOUNDS.height)
  };
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.round(Math.max(min, Math.min(max, value)));
}

function normalizeConfig(input: Partial<PersistedConfig>): PersistedConfig {
  const fallback = defaultConfig();
  return {
    schemaVersion: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      ...(input.settings ?? {}),
      pollIntervalSeconds: Math.max(
        90,
        Math.min(3_600, Number(input.settings?.pollIntervalSeconds ?? DEFAULT_SETTINGS.pollIntervalSeconds))
      ),
      widgetOpacity: Math.max(
        0.35,
        Math.min(1, Number(input.settings?.widgetOpacity ?? DEFAULT_SETTINGS.widgetOpacity) || DEFAULT_SETTINGS.widgetOpacity)
      ),
      widgetProviders: normalizeWidgetProviders(input.settings?.widgetProviders),
      widgetBounds: normalizeWidgetBounds(input.settings?.widgetBounds)
    },
    projects: Array.isArray(input.projects) ? input.projects.map(normalizeProject) : [],
    runs: Array.isArray(input.runs) ? input.runs.slice(0, 100) : [],
    cachedProviders: input.cachedProviders ?? {},
    claudeBridge: {
      ...fallback.claudeBridge,
      ...(input.claudeBridge ?? {})
    }
  };
}
