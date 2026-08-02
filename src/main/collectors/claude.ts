import { promises as fs } from "node:fs";
import { clampPercent, emptyProvider } from "../../shared/defaults";
import type { ProviderSnapshot, QuotaWindow } from "../../shared/types";

interface ClaudeBridgePayload {
  capturedAt?: string;
  version?: string;
  rate_limits?: {
    five_hour?: { used_percentage?: number; resets_at?: number };
    seven_day?: { used_percentage?: number; resets_at?: number };
  };
}

export async function collectClaudeQuota(
  cachePath: string,
  bridgeInstalled: boolean,
  now = new Date()
): Promise<ProviderSnapshot> {
  try {
    const raw = await fs.readFile(cachePath, "utf8");
    return parseClaudeBridge(JSON.parse(raw) as ClaudeBridgePayload, now);
  } catch (error) {
    const base = emptyProvider("claude", now);
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return {
      ...base,
      status: bridgeInstalled ? "unavailable" : "needs-setup",
      source: "Claude Code status line",
      errorCode: bridgeInstalled
        ? missing
          ? "CLAUDE_WAITING_FOR_STATUS"
          : "CLAUDE_CACHE_INVALID"
        : "CLAUDE_BRIDGE_NOT_INSTALLED"
    };
  }
}

export function parseClaudeBridge(payload: ClaudeBridgePayload, now = new Date()): ProviderSnapshot {
  const capturedAtMs = Date.parse(payload.capturedAt ?? "");
  const capturedAt = Number.isFinite(capturedAtMs) ? new Date(capturedAtMs) : now;
  const stale = now.getTime() - capturedAt.getTime() > 15 * 60 * 1_000;
  const fiveHour = toWindow(
    "claude:five-hour",
    "5-hour",
    "5 小時",
    payload.rate_limits?.five_hour,
    stale
  );
  const weekly = toWindow(
    "claude:weekly",
    "Weekly",
    "每週",
    payload.rate_limits?.seven_day,
    stale
  );
  const hasData = fiveHour.usedPercent !== null || weekly.usedPercent !== null;
  const status = hasData ? (stale ? "cached" : "live") : "unavailable";
  return {
    provider: "claude",
    displayName: "Claude Code",
    status,
    checkedAt: now.toISOString(),
    lastLiveAt: hasData ? capturedAt.toISOString() : null,
    source: "Claude Code status line",
    plan: payload.version ? `CLI ${payload.version}` : null,
    windows: [fiveHour, weekly],
    errorCode: hasData ? undefined : "CLAUDE_RATE_LIMITS_NOT_YET_REPORTED"
  };
}

function toWindow(
  id: string,
  en: string,
  zhTW: string,
  value: { used_percentage?: number; resets_at?: number } | undefined,
  stale: boolean
): QuotaWindow {
  const used = clampPercent(value?.used_percentage);
  const resetSeconds = Number(value?.resets_at);
  return {
    id,
    provider: "claude",
    label: { en, "zh-TW": zhTW },
    remainingPercent: used === null ? null : 100 - used,
    usedPercent: used,
    resetsAt: Number.isFinite(resetSeconds) ? new Date(resetSeconds * 1_000).toISOString() : null,
    windowMinutes: id.endsWith("weekly") ? 10_080 : 300,
    status: used === null ? "unavailable" : stale ? "cached" : "live",
    source: "Claude Code status line"
  };
}
