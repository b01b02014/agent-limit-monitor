import { execFile } from "node:child_process";
import * as http from "node:http";
import * as https from "node:https";
import { promisify } from "node:util";
import { clampPercent, emptyProvider } from "../../shared/defaults";
import type { ProviderSnapshot, QuotaWindow } from "../../shared/types";

const execFileAsync = promisify(execFile);
const API_PATH = "/exa.language_server_pb.LanguageServerService/GetUserStatus";

interface LanguageServerCandidate {
  pid: number;
  port: number;
  csrfToken: string;
}

export async function collectAntigravityQuota(now = new Date()): Promise<ProviderSnapshot> {
  const candidates = await discoverCandidates();
  if (candidates.length === 0) {
    return {
      ...emptyProvider("antigravity", now),
      status: "unavailable",
      source: "Antigravity local language server",
      errorCode: "ANTIGRAVITY_IDE_NOT_RUNNING",
      experimental: true
    };
  }

  let lastError = "No local endpoint responded.";
  for (const candidate of candidates) {
    for (const protocol of ["https", "http"] as const) {
      try {
        const response = await requestUserStatus(candidate, protocol);
        if (response.statusCode === 401 || response.statusCode === 403) {
          lastError = "The local Antigravity CSRF token was rejected.";
          continue;
        }
        if (response.statusCode !== 200) {
          lastError = `Local Antigravity endpoint returned HTTP ${response.statusCode}.`;
          continue;
        }
        return parseAntigravityStatus(response.body, now);
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }
  }

  return {
    ...emptyProvider("antigravity", now),
    status: "error",
    source: "Antigravity local language server",
    errorCode: "ANTIGRAVITY_CONNECTION_FAILED",
    errorDetail: lastError,
    experimental: true
  };
}

export function parseAntigravityStatus(raw: unknown, now = new Date()): ProviderSnapshot {
  const root = asRecord(raw);
  const userStatus = asRecord(root.userStatus);
  const modelData = asRecord(userStatus.cascadeModelConfigData);
  const configs = Array.isArray(modelData.clientModelConfigs) ? modelData.clientModelConfigs : [];
  const parsed = configs
    .map((item) => parseModel(item))
    .filter((item): item is ModelQuota => item !== null);
  const windows = [
    poolWindow(
      "antigravity:gemini",
      "Gemini pool",
      "Gemini 額度池",
      parsed.filter((item) => item.pool === "gemini")
    ),
    poolWindow(
      "antigravity:non-google",
      "Claude + GPT pool",
      "Claude + GPT 額度池",
      parsed.filter((item) => item.pool === "non-google")
    )
  ];
  const hasData = windows.some((item) => item.remainingPercent !== null);
  const userTier = asRecord(userStatus.userTier);
  const planStatus = asRecord(userStatus.planStatus);
  const planInfo = asRecord(planStatus.planInfo);
  const plan = firstString(userTier.name, planInfo.planName, planInfo.teamsTier);
  const timestamp = now.toISOString();
  return {
    provider: "antigravity",
    displayName: "Antigravity",
    status: hasData ? "live" : "unsupported",
    checkedAt: timestamp,
    lastLiveAt: hasData ? timestamp : null,
    source: "Antigravity local language server",
    plan,
    windows,
    errorCode: hasData ? undefined : "ANTIGRAVITY_QUOTA_NOT_REPORTED",
    experimental: true
  };
}

interface ModelQuota {
  pool: "gemini" | "non-google";
  label: string;
  remainingPercent: number;
  resetAt: string | null;
}

function parseModel(value: unknown): ModelQuota | null {
  const item = asRecord(value);
  const quota = asRecord(item.quotaInfo);
  const modelOrAlias = asRecord(item.modelOrAlias);
  const identity = `${String(item.label ?? "")} ${String(modelOrAlias.model ?? "")}`.toLowerCase();
  const remainingFraction = Number(quota.remainingFraction);
  if (!Number.isFinite(remainingFraction)) return null;
  const remainingPercent = clampPercent(remainingFraction * 100);
  if (remainingPercent === null) return null;
  const pool = /claude|gpt|openai/.test(identity) ? "non-google" : /gemini|flash|pro/.test(identity) ? "gemini" : null;
  if (!pool) return null;
  const resetMs = Date.parse(String(quota.resetTime ?? ""));
  return {
    pool,
    label: String(item.label ?? modelOrAlias.model ?? "Unknown model"),
    remainingPercent,
    resetAt: Number.isFinite(resetMs) ? new Date(resetMs).toISOString() : null
  };
}

function poolWindow(
  id: string,
  en: string,
  zhTW: string,
  models: ModelQuota[]
): QuotaWindow {
  const representative = [...models].sort((a, b) => a.remainingPercent - b.remainingPercent)[0];
  const modelNames = [...new Set(models.map((item) => item.label))];
  return {
    id,
    provider: "antigravity",
    label: { en, "zh-TW": zhTW },
    remainingPercent: representative?.remainingPercent ?? null,
    usedPercent: representative ? 100 - representative.remainingPercent : null,
    resetsAt: representative?.resetAt ?? null,
    windowMinutes: null,
    status: representative ? "live" : "unsupported",
    source: "Antigravity local language server",
    details: modelNames.length ? modelNames.join(", ") : undefined
  };
}

async function discoverCandidates(): Promise<LanguageServerCandidate[]> {
  if (process.platform === "win32") return discoverWindows();
  return discoverUnix();
}

async function discoverWindows(): Promise<LanguageServerCandidate[]> {
  const script = [
    "$p = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |",
    "Where-Object { $_.CommandLine -match '--csrf_token' -and $_.CommandLine -match 'antigravity' } |",
    "Select-Object ProcessId,CommandLine;",
    "if ($p) { @($p) | ConvertTo-Json -Compress } else { '[]' }"
  ].join(" ");
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
      { timeout: 8_000, windowsHide: true, maxBuffer: 512 * 1024 }
    );
    const parsed = JSON.parse(stdout.trim() || "[]") as unknown;
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows.map(parseProcessRow).filter((item): item is LanguageServerCandidate => item !== null);
  } catch {
    return [];
  }
}

async function discoverUnix(): Promise<LanguageServerCandidate[]> {
  try {
    const { stdout } = await execFileAsync("ps", ["-A", "-ww", "-o", "pid=,args="], {
      timeout: 8_000,
      maxBuffer: 512 * 1024
    });
    return stdout
      .split(/\r?\n/)
      .filter((line) => line.includes("--csrf_token") && /antigravity|language_server/i.test(line))
      .map((line) => {
        const pid = Number(line.trim().match(/^(\d+)/)?.[1]);
        return parseProcessCommand(pid, line);
      })
      .filter((item): item is LanguageServerCandidate => item !== null);
  } catch {
    return [];
  }
}

function parseProcessRow(value: unknown): LanguageServerCandidate | null {
  const row = asRecord(value);
  return parseProcessCommand(Number(row.ProcessId), String(row.CommandLine ?? ""));
}

function parseProcessCommand(pid: number, commandLine: string): LanguageServerCandidate | null {
  const port = Number(commandLine.match(/--extension_server_port[=\s]+(\d+)/)?.[1]);
  const csrfToken = commandLine.match(/--csrf_token[=\s]+["']?([a-zA-Z0-9._-]+)/)?.[1];
  if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(port) || port <= 0 || !csrfToken) return null;
  return { pid, port, csrfToken };
}

function requestUserStatus(
  candidate: LanguageServerCandidate,
  protocol: "http" | "https"
): Promise<{ statusCode: number; body: unknown }> {
  const payload = JSON.stringify({
    metadata: { ideName: "antigravity", extensionName: "antigravity", locale: "en" }
  });
  return new Promise((resolve, reject) => {
    const transport = protocol === "https" ? https : http;
    const request = transport.request(
      {
        hostname: "127.0.0.1",
        port: candidate.port,
        path: API_PATH,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
          "Connect-Protocol-Version": "1",
          "X-Codeium-Csrf-Token": candidate.csrfToken
        },
        timeout: 8_000,
        agent: false,
        ...(protocol === "https" ? { rejectUnauthorized: false } : {})
      },
      (response) => {
        let body = "";
        response.on("data", (chunk) => {
          body = `${body}${chunk.toString("utf8")}`.slice(0, 2_000_000);
        });
        response.on("end", () => {
          try {
            resolve({ statusCode: response.statusCode ?? 0, body: body ? JSON.parse(body) : {} });
          } catch {
            reject(new Error("Antigravity returned invalid JSON."));
          }
        });
      }
    );
    request.on("error", reject);
    request.on("timeout", () => request.destroy(new Error("Antigravity local request timed out.")));
    request.end(payload);
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstString(...values: unknown[]): string | null {
  const match = values.find((value) => typeof value === "string" && value.trim());
  return typeof match === "string" ? match : null;
}
