import { promises as fs } from "node:fs";
import path from "node:path";
import { defaultConfig, DEFAULT_SETTINGS } from "../shared/defaults";
import type { PersistedConfig } from "../shared/types";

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
      )
    },
    projects: Array.isArray(input.projects)
      ? input.projects.map((project) => ({
          ...project,
          automation: {
            ...fallback.projects[0]?.automation,
            ...project.automation,
            armedResetAt: project.automation.armedResetAt ?? null
          }
        }))
      : [],
    runs: Array.isArray(input.runs) ? input.runs.slice(0, 100) : [],
    cachedProviders: input.cachedProviders ?? {},
    claudeBridge: {
      ...fallback.claudeBridge,
      ...(input.claudeBridge ?? {})
    }
  };
}
