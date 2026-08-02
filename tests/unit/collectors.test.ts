import { describe, expect, it } from "vitest";
import { parseAntigravityStatus } from "../../src/main/collectors/antigravity";
import { parseClaudeBridge } from "../../src/main/collectors/claude";
import { parseCodexRateLimits } from "../../src/main/collectors/codex";

const now = new Date("2026-08-02T12:00:00.000Z");

describe("quota parsers", () => {
  it("maps Codex primary and secondary windows", () => {
    const snapshot = parseCodexRateLimits(
      {
        rateLimits: {
          planType: "plus",
          primary: { usedPercent: 20, windowDurationMins: 300, resetsAt: 1_800_000_000 },
          secondary: { usedPercent: 75, windowDurationMins: 10_080, resetsAt: 1_800_600_000 }
        }
      },
      now
    );
    expect(snapshot.status).toBe("live");
    expect(snapshot.windows[0]?.remainingPercent).toBe(80);
    expect(snapshot.windows[1]?.remainingPercent).toBe(25);
  });

  it("does not mislabel a weekly-only Codex window as 5-hour", () => {
    const snapshot = parseCodexRateLimits(
      {
        rateLimits: {
          primary: { usedPercent: 44, windowDurationMins: 10_080, resetsAt: 1_800_600_000 },
          secondary: null
        }
      },
      now
    );
    expect(snapshot.windows[0]?.remainingPercent).toBeNull();
    expect(snapshot.windows[1]?.remainingPercent).toBe(56);
  });

  it("maps Claude status-line rate limits", () => {
    const snapshot = parseClaudeBridge(
      {
        capturedAt: now.toISOString(),
        version: "2.1.195",
        rate_limits: {
          five_hour: { used_percentage: 69, resets_at: 1_800_000_000 },
          seven_day: { used_percentage: 26, resets_at: 1_800_600_000 }
        }
      },
      now
    );
    expect(snapshot.status).toBe("live");
    expect(snapshot.windows.map((item) => item.remainingPercent)).toEqual([31, 74]);
  });

  it("separates Gemini from Claude and GPT quotas", () => {
    const snapshot = parseAntigravityStatus(
      {
        userStatus: {
          userTier: { name: "Google AI Pro" },
          cascadeModelConfigData: {
            clientModelConfigs: [
              { label: "Gemini 2.5 Pro", quotaInfo: { remainingFraction: 0.82, resetTime: "2026-08-02T15:00:00Z" } },
              { label: "Claude Sonnet", quotaInfo: { remainingFraction: 0.12, resetTime: "2026-08-02T13:00:00Z" } },
              { label: "GPT OSS", quotaInfo: { remainingFraction: 0.47, resetTime: "2026-08-02T13:00:00Z" } }
            ]
          }
        }
      },
      now
    );
    expect(snapshot.status).toBe("live");
    expect(snapshot.windows[0]?.remainingPercent).toBe(82);
    expect(snapshot.windows[1]?.remainingPercent).toBe(12);
  });
});
