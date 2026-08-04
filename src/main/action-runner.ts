import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import type { AgentId, ProjectAction, ProjectConfig, RunRecord } from "../shared/types";
import { resolveCommand, spawnResolved, stripAnsi } from "./cli";

type UpdateListener = (record: RunRecord) => void;

export class ActionRunner {
  private active = new Map<string, { child: ChildProcessWithoutNullStreams; record: RunRecord }>();

  constructor(private readonly onUpdate: UpdateListener) {}

  get activeCount(): number {
    return this.active.size;
  }

  async run(
    project: ProjectConfig,
    action: ProjectAction,
    trigger: "manual" | "reset"
  ): Promise<RunRecord> {
    const duplicate = [...this.active.values()].find((item) => item.record.projectId === project.id);
    if (duplicate) throw coded("PROJECT_ALREADY_RUNNING", "This project already has an active agent run.");
    const executable = await resolveCommand(commandName(project.agent), project.agent);
    if (!executable) throw coded("AGENT_CLI_NOT_FOUND", `${project.agent} CLI was not found.`);

    const prompt = resolvePrompt(project, action);
    const runId = randomUUID();
    const record: RunRecord = {
      id: runId,
      projectId: project.id,
      projectName: project.name,
      agent: project.agent,
      actionId: action.id,
      actionLabel: action.label,
      trigger,
      status: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      exitCode: null,
      outputTail: "",
      error: null,
      pid: null
    };

    const launch = buildLaunch(project, prompt);
    const child = spawnResolved(executable, launch.args, {
      cwd: project.cwd,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }
    });
    record.pid = child.pid ?? null;
    this.active.set(runId, { child, record });
    this.onUpdate(structuredClone(record));

    const append = (chunk: Buffer) => {
      const text = formatAgentChunk(project.agent, chunk.toString("utf8"));
      record.outputTail = `${record.outputTail}${text}`.slice(-40_000);
      this.onUpdate(structuredClone(record));
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", (error) => {
      record.error = error.message;
    });
    child.once("close", (code, signal) => {
      record.exitCode = code;
      record.finishedAt = new Date().toISOString();
      record.status = record.status === "stopped" ? "stopped" : code === 0 ? "succeeded" : "failed";
      if (signal && !record.error) record.error = `Process ended with signal ${signal}.`;
      this.active.delete(runId);
      this.onUpdate(structuredClone(record));
    });

    if (launch.stdinPrompt) child.stdin.end(`${prompt}\n`);
    else child.stdin.end();
    return structuredClone(record);
  }

  async stop(runId: string): Promise<void> {
    const active = this.active.get(runId);
    if (!active) return;
    active.record.status = "stopped";
    this.onUpdate(structuredClone(active.record));
    const pid = active.child.pid;
    if (process.platform === "win32" && pid) {
      await new Promise<void>((resolve) => {
        const killer = spawn("taskkill.exe", ["/pid", String(pid), "/t", "/f"], {
          windowsHide: true,
          stdio: "ignore"
        });
        killer.once("close", () => resolve());
        killer.once("error", () => resolve());
      });
    } else {
      active.child.kill("SIGTERM");
    }
  }
}

function commandName(agent: AgentId): string {
  if (agent === "antigravity") return "agy";
  return agent;
}

/** Resolves the prompt an action actually sends, honouring the repeat-last mode. */
export function resolvePrompt(project: ProjectConfig, action: ProjectAction): string {
  return action.mode === "repeat-last" ? project.lastPrompt || action.prompt : action.prompt;
}

export function buildLaunch(project: ProjectConfig, prompt: string): { args: string[]; stdinPrompt: boolean } {
  if (project.agent === "codex") {
    const target = project.resumeTarget.trim();
    return {
      args: ["exec", "resume", "--json", ...(target ? [target] : ["--last"]), "-"],
      stdinPrompt: true
    };
  }
  if (project.agent === "claude") {
    const target = project.resumeTarget.trim();
    return {
      args: [
        "-p",
        ...(target ? ["--resume", target] : ["--continue"]),
        "--output-format",
        "stream-json",
        "--verbose"
      ],
      stdinPrompt: true
    };
  }
  const target = project.resumeTarget.trim();
  return {
    args: [
      "-p",
      ...(target ? ["--conversation", target] : ["-c"]),
      "--output-format",
      "stream-json",
      prompt
    ],
    stdinPrompt: false
  };
}

function formatAgentChunk(agent: AgentId, value: string): string {
  const clean = stripAnsi(value);
  const lines = clean.split(/\n/);
  const formatted = lines.map((line) => formatJsonLine(agent, line)).filter((line) => line !== null);
  return formatted.join("\n");
}

function formatJsonLine(agent: AgentId, line: string): string | null {
  if (!line.trim()) return "";
  try {
    const value = JSON.parse(line) as Record<string, unknown>;
    if (agent === "codex") {
      const item = asRecord(value.item);
      const text = typeof item.text === "string" ? item.text : null;
      if (text) return `${text}\n`;
    }
    const message = asRecord(value.message);
    const content = Array.isArray(message.content) ? message.content : [];
    const text = content
      .map((entry) => asRecord(entry).text)
      .filter((entry): entry is string => typeof entry === "string")
      .join("");
    if (text) return `${text}\n`;
    if (typeof value.result === "string") return `${value.result}\n`;
    if (typeof value.error === "string") return `[error] ${value.error}\n`;
    return null;
  } catch {
    return `${line}\n`;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function coded(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}
