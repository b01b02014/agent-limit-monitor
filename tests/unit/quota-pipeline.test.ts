import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeQuota } from "../../src/main/collectors/claude";
import { parseCodexRateLimits } from "../../src/main/collectors/codex";

/**
 * Shape taken from the statusLine contract documented by the Claude Code CLI:
 * rate_limits.five_hour / rate_limits.seven_day, each with used_percentage and a
 * resets_at expressed in Unix epoch seconds.
 */
const CLAUDE_STATUS_LINE_PAYLOAD = {
  session_id: "37b1b2f4-0000-4000-8000-1f0d6b2c9a11",
  transcript_path: "C:\\Users\\demo\\.claude\\projects\\demo\\session.jsonl",
  cwd: "C:\\Users\\demo\\projects\\demo",
  model: { id: "claude-opus-5", display_name: "Opus 5" },
  workspace: { current_dir: "C:\\Users\\demo\\projects\\demo", project_dir: "C:\\Users\\demo\\projects\\demo" },
  version: "2.1.195",
  output_style: { name: "default" },
  context_window: { used_percentage: 41.2, remaining_percentage: 58.8 },
  rate_limits: {
    five_hour: { used_percentage: 73.5, resets_at: 1_785_852_000 },
    seven_day: { used_percentage: 18.25, resets_at: 1_786_278_082 }
  }
};

/** Shape returned by `codex app-server` for account/rateLimits/read. */
const CODEX_WEEKLY_ONLY_RESULT = {
  rateLimits: {
    limitId: "codex",
    limitName: null,
    primary: { usedPercent: 100, windowDurationMins: 10_080, resetsAt: 1_786_278_082 },
    secondary: null,
    credits: { hasCredits: false, unlimited: false, balance: "0" },
    individualLimit: null,
    spendControlReached: false,
    planType: "plus",
    rateLimitReachedType: "rate_limit_reached"
  },
  rateLimitsByLimitId: {
    codex: {
      limitId: "codex",
      primary: { usedPercent: 100, windowDurationMins: 10_080, resetsAt: 1_786_278_082 },
      secondary: null,
      planType: "plus"
    }
  },
  rateLimitResetCredits: { availableCount: 0, credits: [] }
};

async function runBridge(payload: unknown): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "agent-limit-pipeline-"));
  const cachePath = path.join(directory, "claude-quota.json");
  const configPath = path.join(directory, "claude-bridge.json");
  await writeFile(configPath, JSON.stringify({ cachePath, originalCommand: null }), "utf8");
  const child = spawn(process.execPath, [path.resolve("resources/claude-statusline-bridge.cjs"), configPath], {
    stdio: "pipe"
  });
  child.stdin.end(JSON.stringify(payload));
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  expect(code).toBe(0);
  return cachePath;
}

describe("Claude 5-hour and weekly detection", () => {
  it("carries both windows from a real status line payload through to the snapshot", async () => {
    const cachePath = await runBridge(CLAUDE_STATUS_LINE_PAYLOAD);
    try {
      // The bridge stamps capturedAt with the real clock, so freshness is judged against it.
      const snapshot = await collectClaudeQuota(cachePath, true);
      expect(snapshot.status).toBe("live");
      expect(snapshot.plan).toBe("CLI 2.1.195");

      const fiveHour = snapshot.windows.find((item) => item.id === "claude:five-hour");
      expect(fiveHour?.windowMinutes).toBe(300);
      expect(fiveHour?.usedPercent).toBeCloseTo(73.5, 5);
      expect(fiveHour?.remainingPercent).toBeCloseTo(26.5, 5);
      expect(fiveHour?.resetsAt).toBe(new Date(1_785_852_000 * 1_000).toISOString());

      const weekly = snapshot.windows.find((item) => item.id === "claude:weekly");
      expect(weekly?.windowMinutes).toBe(10_080);
      expect(weekly?.usedPercent).toBeCloseTo(18.25, 5);
      expect(weekly?.remainingPercent).toBeCloseTo(81.75, 5);
      expect(weekly?.resetsAt).toBe(new Date(1_786_278_082 * 1_000).toISOString());
    } finally {
      await rm(path.dirname(cachePath), { recursive: true, force: true });
    }
  });

  it("keeps the weekly window when only that one is reported", async () => {
    const cachePath = await runBridge({
      version: "2.1.195",
      rate_limits: { seven_day: { used_percentage: 12, resets_at: 1_786_278_082 } }
    });
    try {
      const snapshot = await collectClaudeQuota(cachePath, true);
      expect(snapshot.status).toBe("live");
      expect(snapshot.windows.find((item) => item.id === "claude:five-hour")?.remainingPercent).toBeNull();
      expect(snapshot.windows.find((item) => item.id === "claude:weekly")?.remainingPercent).toBe(88);
    } finally {
      await rm(path.dirname(cachePath), { recursive: true, force: true });
    }
  });

  it("marks the snapshot cached once the status line stops refreshing", async () => {
    const cachePath = await runBridge(CLAUDE_STATUS_LINE_PAYLOAD);
    try {
      const later = new Date(Date.now() + 20 * 60 * 1_000);
      const snapshot = await collectClaudeQuota(cachePath, true, later);
      expect(snapshot.status).toBe("cached");
      expect(snapshot.windows.every((item) => item.status === "cached")).toBe(true);
    } finally {
      await rm(path.dirname(cachePath), { recursive: true, force: true });
    }
  });

  it("asks for setup when the bridge has never been installed", async () => {
    const snapshot = await collectClaudeQuota(path.join(os.tmpdir(), "definitely-missing.json"), false);
    expect(snapshot.status).toBe("needs-setup");
    expect(snapshot.errorCode).toBe("CLAUDE_BRIDGE_NOT_INSTALLED");
  });

  it("waits rather than erroring when the bridge is installed but idle", async () => {
    const snapshot = await collectClaudeQuota(path.join(os.tmpdir(), "definitely-missing.json"), true);
    expect(snapshot.status).toBe("unavailable");
    expect(snapshot.errorCode).toBe("CLAUDE_WAITING_FOR_STATUS");
  });
});

describe("Codex 5-hour and weekly detection", () => {
  it("reads a live weekly-only response without inventing a 5-hour window", () => {
    const snapshot = parseCodexRateLimits(CODEX_WEEKLY_ONLY_RESULT, new Date("2026-08-04T12:00:00.000Z"));
    expect(snapshot.status).toBe("live");
    expect(snapshot.plan).toBe("plus");

    const fiveHour = snapshot.windows.find((item) => item.id === "codex:five-hour");
    expect(fiveHour?.remainingPercent).toBeNull();
    expect(fiveHour?.status).toBe("unsupported");

    const weekly = snapshot.windows.find((item) => item.id === "codex:weekly");
    expect(weekly?.remainingPercent).toBe(0);
    expect(weekly?.windowMinutes).toBe(10_080);
    expect(weekly?.resetsAt).toBe(new Date(1_786_278_082 * 1_000).toISOString());
  });

  it("sorts both windows correctly when Codex reports 5-hour as the secondary", () => {
    const snapshot = parseCodexRateLimits(
      {
        rateLimits: {
          planType: "pro",
          primary: { usedPercent: 30, windowDurationMins: 10_080, resetsAt: 1_786_278_082 },
          secondary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1_785_852_000 }
        }
      },
      new Date("2026-08-04T12:00:00.000Z")
    );
    expect(snapshot.windows.find((item) => item.id === "codex:five-hour")?.remainingPercent).toBe(88);
    expect(snapshot.windows.find((item) => item.id === "codex:weekly")?.remainingPercent).toBe(70);
  });

  it("reports unsupported when the account has no rate limits at all", () => {
    const snapshot = parseCodexRateLimits({}, new Date("2026-08-04T12:00:00.000Z"));
    expect(snapshot.status).toBe("unsupported");
    expect(snapshot.errorCode).toBe("CODEX_RATE_LIMITS_UNAVAILABLE");
  });
});
