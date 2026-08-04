import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AppStore } from "../../src/main/store";
import { DEFAULT_SETTINGS } from "../../src/shared/defaults";

const directories: string[] = [];

async function storeWith(config: unknown): Promise<AppStore> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "agent-limit-store-"));
  directories.push(directory);
  if (config !== undefined) {
    await writeFile(path.join(directory, "config.json"), JSON.stringify(config), "utf8");
  }
  const store = new AppStore(directory);
  await store.initialize();
  return store;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** Exactly what 0.1.0 wrote: no widget settings, and a project without a Goal action. */
const LEGACY_CONFIG = {
  schemaVersion: 1,
  settings: {
    locale: "zh-TW",
    theme: "dark",
    pollIntervalSeconds: 120,
    keepInTray: true,
    launchAtLogin: false,
    preventSleepWhileRunning: true,
    notifyOnReset: true
  },
  projects: [
    {
      id: "legacy",
      name: "Legacy project",
      agent: "claude",
      cwd: "C:\\work\\legacy",
      resumeTarget: "",
      actions: [
        { id: "continue", label: { en: "Continue", "zh-TW": "繼續" }, prompt: "go on", mode: "prompt", confirmBeforeRun: false },
        { id: "resend", label: { en: "Resend", "zh-TW": "重送" }, prompt: "retry", mode: "repeat-last", confirmBeforeRun: false },
        { id: "loop", label: { en: "Loop", "zh-TW": "循環" }, prompt: "/loop", mode: "prompt", confirmBeforeRun: true }
      ],
      automation: { enabled: false, quotaWindowId: null, actionId: null, delaySeconds: 30, graceSeconds: 900, onlyIfRemainingAtOrBelow: null, lastFiredResetAt: null },
      lastPrompt: null,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: "2026-08-01T00:00:00.000Z"
    }
  ],
  runs: [],
  cachedProviders: {},
  claudeBridge: { installed: true, installedCommand: "node bridge.cjs", originalStatusLine: null, installedAt: "2026-08-01T00:00:00.000Z" }
};

describe("config upgrade from 0.1.0", () => {
  it("keeps the settings the user already chose", async () => {
    const store = await storeWith(LEGACY_CONFIG);
    expect(store.get().settings.locale).toBe("zh-TW");
    expect(store.get().settings.theme).toBe("dark");
    expect(store.get().settings.pollIntervalSeconds).toBe(120);
  });

  it("fills in the widget settings that did not exist yet", async () => {
    const settings = (await storeWith(LEGACY_CONFIG)).get().settings;
    expect(settings.widgetEnabled).toBe(DEFAULT_SETTINGS.widgetEnabled);
    expect(settings.widgetOnly).toBe(DEFAULT_SETTINGS.widgetOnly);
    expect(settings.widgetAlwaysOnTop).toBe(DEFAULT_SETTINGS.widgetAlwaysOnTop);
    expect(settings.widgetProviders).toEqual(["codex", "claude", "antigravity"]);
    expect(settings.widgetBounds).toEqual(DEFAULT_SETTINGS.widgetBounds);
  });

  it("adds the Goal action to a project that predates it", async () => {
    const project = (await storeWith(LEGACY_CONFIG)).get().projects[0];
    expect(project?.actions.map((action) => action.id)).toEqual(["continue", "resend", "goal", "loop"]);
    expect(project?.actions.find((action) => action.id === "continue")?.prompt).toBe("go on");
  });

  it("does not add a second Goal action on the next load", async () => {
    const once = await storeWith(LEGACY_CONFIG);
    const upgraded = JSON.parse(await readFile(once.configPath, "utf8")) as unknown;
    const twice = await storeWith(upgraded);
    expect(twice.get().projects[0]?.actions.filter((action) => action.id === "goal")).toHaveLength(1);
  });

  it("restores automation fields that were never written", async () => {
    const automation = (await storeWith(LEGACY_CONFIG)).get().projects[0]?.automation;
    expect(automation?.armedResetAt).toBeNull();
    expect(automation?.graceSeconds).toBe(900);
  });
});

describe("settings sanitising", () => {
  it("clamps a nonsense opacity back into range", async () => {
    const store = await storeWith({ ...LEGACY_CONFIG, settings: { ...LEGACY_CONFIG.settings, widgetOpacity: 9 } });
    expect(store.get().settings.widgetOpacity).toBe(1);
  });

  it("falls back to every agent when the widget selection is empty or bogus", async () => {
    const empty = await storeWith({ ...LEGACY_CONFIG, settings: { ...LEGACY_CONFIG.settings, widgetProviders: [] } });
    expect(empty.get().settings.widgetProviders).toEqual(["codex", "claude", "antigravity"]);
    const bogus = await storeWith({ ...LEGACY_CONFIG, settings: { ...LEGACY_CONFIG.settings, widgetProviders: ["nope"] } });
    expect(bogus.get().settings.widgetProviders).toEqual(["codex", "claude", "antigravity"]);
  });

  it("drops unknown agents but keeps the valid ones", async () => {
    const store = await storeWith({
      ...LEGACY_CONFIG,
      settings: { ...LEGACY_CONFIG.settings, widgetProviders: ["claude", "nope"] }
    });
    expect(store.get().settings.widgetProviders).toEqual(["claude"]);
  });

  it("keeps a remembered widget position and clamps an absurd size", async () => {
    const store = await storeWith({
      ...LEGACY_CONFIG,
      settings: { ...LEGACY_CONFIG.settings, widgetBounds: { x: 120, y: 64, width: 99_999, height: 2 } }
    });
    expect(store.get().settings.widgetBounds).toEqual({ x: 120, y: 64, width: 640, height: 130 });
  });

  it("starts from defaults when there is no config file at all", async () => {
    const store = await storeWith(undefined);
    expect(store.get().settings).toEqual(DEFAULT_SETTINGS);
    expect(store.get().projects).toEqual([]);
  });
});
