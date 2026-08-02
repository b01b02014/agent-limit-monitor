import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ClaudeBridgeState } from "../shared/types";
import { resolveCommand } from "./cli";
import { AppStore } from "./store";

export class ClaudeBridgeManager {
  readonly settingsPath = path.join(os.homedir(), ".claude", "settings.json");

  constructor(
    private readonly store: AppStore,
    private readonly bundledScriptPath: string
  ) {}

  async getState(): Promise<ClaudeBridgeState> {
    const persisted = this.store.get().claudeBridge;
    const nodePath = await resolveCommand("node");
    let issue: string | null = null;
    if (!nodePath) issue = "NODE_NOT_FOUND";
    try {
      const settings = await this.readSettings();
      const command = getStatusLineCommand(settings.statusLine);
      if (persisted.installed && persisted.installedCommand && command !== persisted.installedCommand) {
        issue = "CLAUDE_SETTINGS_CHANGED";
      }
    } catch {
      issue = "CLAUDE_SETTINGS_INVALID";
    }
    return {
      installed: persisted.installed,
      settingsPath: this.settingsPath,
      cachePath: this.store.claudeCachePath,
      canInstall: Boolean(nodePath) && issue !== "CLAUDE_SETTINGS_INVALID",
      issue
    };
  }

  async install(): Promise<void> {
    const nodePath = await resolveCommand("node");
    if (!nodePath) throw coded("NODE_NOT_FOUND", "Node.js is required for the Claude status line bridge.");

    const settings = await this.readSettings();
    const persisted = this.store.get().claudeBridge;
    const currentStatusLine = settings.statusLine ?? null;
    const currentCommand = getStatusLineCommand(currentStatusLine);
    const originalStatusLine =
      persisted.installed && currentCommand === persisted.installedCommand
        ? persisted.originalStatusLine
        : currentStatusLine;
    const originalCommand = getStatusLineCommand(originalStatusLine);

    await fs.mkdir(path.dirname(this.store.bridgeScriptPath), { recursive: true });
    await fs.copyFile(this.bundledScriptPath, this.store.bridgeScriptPath);
    await writeJsonAtomic(this.store.bridgeConfigPath, {
      cachePath: this.store.claudeCachePath,
      originalCommand
    });

    const command = `${quoteShellPath(nodePath)} ${quoteShellPath(this.store.bridgeScriptPath)} ${quoteShellPath(
      this.store.bridgeConfigPath
    )}`;
    const nextSettings = {
      ...settings,
      statusLine: {
        type: "command",
        command,
        refreshInterval: 30,
        padding: 0
      }
    };
    await fs.mkdir(path.dirname(this.settingsPath), { recursive: true });
    await fs.copyFile(this.settingsPath, `${this.settingsPath}.agent-limit-monitor.backup`).catch(() => undefined);
    await writeJsonAtomic(this.settingsPath, nextSettings);
    await this.store.update((draft) => {
      draft.claudeBridge = {
        installed: true,
        installedCommand: command,
        originalStatusLine,
        installedAt: new Date().toISOString()
      };
    });
  }

  async uninstall(): Promise<void> {
    const persisted = this.store.get().claudeBridge;
    const settings = await this.readSettings();
    const currentCommand = getStatusLineCommand(settings.statusLine);
    if (
      persisted.installedCommand &&
      currentCommand &&
      currentCommand !== persisted.installedCommand
    ) {
      throw coded(
        "CLAUDE_SETTINGS_CHANGED",
        "Claude settings changed after the bridge was installed. The app will not overwrite them."
      );
    }

    const nextSettings = { ...settings };
    if (persisted.originalStatusLine === null || persisted.originalStatusLine === undefined) {
      delete nextSettings.statusLine;
    } else {
      nextSettings.statusLine = persisted.originalStatusLine;
    }
    await writeJsonAtomic(this.settingsPath, nextSettings);
    await Promise.all([
      fs.rm(this.store.bridgeConfigPath, { force: true }),
      fs.rm(this.store.bridgeScriptPath, { force: true }),
      fs.rm(this.store.claudeCachePath, { force: true })
    ]);
    await this.store.update((draft) => {
      draft.claudeBridge = {
        installed: false,
        installedCommand: null,
        originalStatusLine: null,
        installedAt: null
      };
    });
  }

  private async readSettings(): Promise<Record<string, unknown>> {
    try {
      const raw = await fs.readFile(this.settingsPath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Claude settings must be a JSON object.");
      }
      return parsed as Record<string, unknown>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }
}

function getStatusLineCommand(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const command = (value as Record<string, unknown>).command;
  return typeof command === "string" && command.trim() ? command : null;
}

function quoteShellPath(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`;
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  const tempPath = `${filePath}.tmp`;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await fs.rename(tempPath, filePath);
}

function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
