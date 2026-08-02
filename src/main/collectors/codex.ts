import type { ChildProcessWithoutNullStreams } from "node:child_process";
import readline from "node:readline";
import { clampPercent, emptyProvider } from "../../shared/defaults";
import type { ProviderSnapshot, QuotaWindow, RpcErrorShape } from "../../shared/types";
import { resolveCommand, spawnResolved } from "../cli";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class CodexCollector {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private starting: Promise<void> | null = null;
  private stderrTail = "";

  async collect(): Promise<ProviderSnapshot> {
    await this.ensureStarted();
    const result = await this.request("account/rateLimits/read", undefined, 15_000);
    return parseCodexRateLimits(result);
  }

  dispose(): void {
    this.child?.kill();
    this.child = null;
    this.rejectAll(new Error("Codex app-server stopped"));
  }

  private async ensureStarted(): Promise<void> {
    if (this.child && !this.child.killed) return;
    if (this.starting) return this.starting;
    this.starting = this.start();
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async start(): Promise<void> {
    const executable = await resolveCommand("codex", "codex");
    if (!executable) throw withCode("CODEX_CLI_NOT_FOUND", "Codex CLI was not found.");

    const child = spawnResolved(executable, ["app-server", "--listen", "stdio://"], {
      env: { ...process.env, NO_COLOR: "1" }
    });
    this.child = child;
    this.stderrTail = "";
    const lines = readline.createInterface({ input: child.stdout });
    lines.on("line", (line) => this.handleLine(line));
    child.stderr.on("data", (chunk: Buffer) => {
      this.stderrTail = `${this.stderrTail}${chunk.toString("utf8")}`.slice(-2_000);
    });
    child.once("error", (error) => this.handleExit(error));
    child.once("exit", (code) =>
      this.handleExit(new Error(`Codex app-server exited with code ${String(code)}. ${this.stderrTail}`.trim()))
    );

    await this.request(
      "initialize",
      {
        clientInfo: {
          name: "agent_limit_monitor",
          title: "Agent Limit Monitor",
          version: "0.1.0"
        },
        capabilities: {
          optOutNotificationMethods: ["remoteControl/status/changed"]
        }
      },
      15_000
    );
    this.send({ method: "initialized", params: {} });
  }

  private request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(withCode("CODEX_RPC_TIMEOUT", `${method} timed out.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send(params === undefined ? { method, id } : { method, id, params });
    });
  }

  private send(message: unknown): void {
    if (!this.child?.stdin.writable) throw withCode("CODEX_RPC_CLOSED", "Codex app-server is not running.");
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private handleLine(line: string): void {
    let message: { id?: number; result?: unknown; error?: RpcErrorShape };
    try {
      message = JSON.parse(line) as typeof message;
    } catch {
      return;
    }
    if (typeof message.id !== "number") return;
    const request = this.pending.get(message.id);
    if (!request) return;
    this.pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) {
      request.reject(withCode("CODEX_RPC_ERROR", message.error.message));
    } else {
      request.resolve(message.result);
    }
  }

  private handleExit(error: Error): void {
    this.child = null;
    this.rejectAll(error);
  }

  private rejectAll(error: Error): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
  }
}

export function parseCodexRateLimits(raw: unknown, now = new Date()): ProviderSnapshot {
  const base = emptyProvider("codex", now);
  const result = asRecord(raw);
  const direct = asRecord(result.rateLimits);
  const byId = asRecord(result.rateLimitsByLimitId);
  const codexEntry = asRecord(byId.codex);
  const limits = Object.keys(codexEntry).length > 0 ? codexEntry : direct;
  if (Object.keys(limits).length === 0) {
    return {
      ...base,
      status: "unsupported",
      source: "Codex app-server",
      errorCode: "CODEX_RATE_LIMITS_UNAVAILABLE"
    };
  }

  const primary = parseWindow(asRecord(limits.primary));
  const secondary = parseWindow(asRecord(limits.secondary));
  const available = [primary, secondary].filter((item): item is ParsedWindow => item !== null);
  const fiveHour = available
    .filter((item) => item.windowMinutes <= 1_440)
    .sort((a, b) => Math.abs(a.windowMinutes - 300) - Math.abs(b.windowMinutes - 300))[0] ?? null;
  const weekly = available
    .filter((item) => item.windowMinutes > 1_440)
    .sort((a, b) => Math.abs(a.windowMinutes - 10_080) - Math.abs(b.windowMinutes - 10_080))[0] ?? null;
  const plan = stringOrNull(limits.planType) ?? stringOrNull(result.planType);
  const windows = [
    toQuotaWindow("codex:five-hour", "5-hour", "5 小時", fiveHour, now),
    toQuotaWindow("codex:weekly", "Weekly", "每週", weekly, now)
  ];
  const liveAt = now.toISOString();
  return {
    provider: "codex",
    displayName: "Codex",
    status: "live",
    checkedAt: liveAt,
    lastLiveAt: liveAt,
    source: "Codex app-server",
    plan,
    windows
  };
}

interface ParsedWindow {
  usedPercent: number;
  remainingPercent: number;
  resetsAt: string | null;
  windowMinutes: number;
}

function parseWindow(value: Record<string, unknown>): ParsedWindow | null {
  const used = clampPercent(value.usedPercent);
  const minutes = Number(value.windowDurationMins);
  if (used === null || !Number.isFinite(minutes) || minutes <= 0) return null;
  const resetSeconds = Number(value.resetsAt);
  return {
    usedPercent: used,
    remainingPercent: 100 - used,
    resetsAt: Number.isFinite(resetSeconds) ? new Date(resetSeconds * 1_000).toISOString() : null,
    windowMinutes: minutes
  };
}

function toQuotaWindow(
  id: string,
  en: string,
  zhTW: string,
  parsed: ParsedWindow | null,
  _now: Date
): QuotaWindow {
  return {
    id,
    provider: "codex",
    label: { en, "zh-TW": zhTW },
    remainingPercent: parsed?.remainingPercent ?? null,
    usedPercent: parsed?.usedPercent ?? null,
    resetsAt: parsed?.resetsAt ?? null,
    windowMinutes: parsed?.windowMinutes ?? null,
    status: parsed ? "live" : "unsupported",
    source: "Codex app-server"
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function withCode(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
