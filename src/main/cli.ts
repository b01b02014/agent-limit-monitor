import { spawn, type ChildProcessWithoutNullStreams, type SpawnOptionsWithoutStdio } from "node:child_process";
import { access } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AgentId, CliStatus } from "../shared/types";

const COMMAND_NAMES: Record<AgentId, string> = {
  codex: "codex",
  claude: "claude",
  antigravity: "agy"
};

export async function detectAllClis(): Promise<Record<AgentId, CliStatus>> {
  const entries = await Promise.all(
    (Object.keys(COMMAND_NAMES) as AgentId[]).map(async (id) => [id, await detectCli(id)] as const)
  );
  return Object.fromEntries(entries) as Record<AgentId, CliStatus>;
}

export async function detectCli(id: AgentId): Promise<CliStatus> {
  const executable = await resolveCommand(COMMAND_NAMES[id], id);
  if (!executable) return { id, found: false, executable: null, version: null };
  const output = await captureCommand(executable, ["--version"], 8_000).catch(() => "");
  const version = stripAnsi(output).split(/\r?\n/).find(Boolean)?.trim() ?? null;
  return { id, found: true, executable, version };
}

export async function resolveCommand(command: string, id?: AgentId): Promise<string | null> {
  const candidates = knownCandidates(command, id);
  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }

  const pathCandidates = (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean)
    .flatMap((directory) => {
      if (process.platform !== "win32") return [path.join(directory, command)];
      return [".exe", ".cmd", ".bat", ".ps1", ""].map((extension) =>
        path.join(directory, `${command}${extension}`)
      );
    });
  for (const candidate of pathCandidates) {
    if (await exists(candidate)) return candidate;
  }
  return null;
}

function knownCandidates(command: string, id?: AgentId): string[] {
  const home = os.homedir();
  if (process.platform === "win32") {
    const roaming = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
    const local = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    const candidates = [
      path.join(roaming, "npm", `${command}.cmd`),
      path.join(roaming, "npm", `${command}.ps1`),
      path.join(home, ".local", "bin", `${command}.exe`),
      path.join(home, ".local", "bin", command),
      path.join(local, "Programs", command, `${command}.exe`)
    ];
    if (id === "antigravity") {
      candidates.unshift(path.join(home, ".gemini", "antigravity-cli", "bin", "agy.exe"));
    }
    return candidates;
  }
  return [
    path.join(home, ".local", "bin", command),
    path.join(home, ".gemini", "antigravity-cli", "bin", command),
    `/usr/local/bin/${command}`,
    `/opt/homebrew/bin/${command}`,
    `/usr/bin/${command}`
  ];
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function spawnResolved(
  executable: string,
  args: string[],
  options: SpawnOptionsWithoutStdio = {}
): ChildProcessWithoutNullStreams {
  const extension = path.extname(executable).toLowerCase();
  if (process.platform === "win32" && (extension === ".cmd" || extension === ".bat")) {
    const commandLine = [executable, ...args].map(quoteCmdArgument).join(" ");
    return spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/v:off", "/c", `"${commandLine}"`], {
      ...options,
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: "pipe"
    });
  }
  if (process.platform === "win32" && extension === ".ps1") {
    return spawn(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", executable, ...args],
      { ...options, windowsHide: true, stdio: "pipe" }
    );
  }
  return spawn(executable, args, { ...options, windowsHide: true, stdio: "pipe" });
}

function quoteCmdArgument(value: string): string {
  if (/[\r\n"]/.test(value)) {
    throw new Error("A Windows command argument contains an unsupported character.");
  }
  const escaped = value.replace(/%/g, "%%");
  return `"${escaped}"`;
}

async function captureCommand(executable: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawnResolved(executable, args, { env: process.env });
    let output = "";
    const append = (chunk: Buffer) => {
      output = `${output}${chunk.toString("utf8")}`.slice(-8_000);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Command timed out"));
    }, timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", () => {
      clearTimeout(timer);
      resolve(output);
    });
    child.stdin.end();
  });
}

export function stripAnsi(value: string): string {
  return value
    .replace(/[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d\/#&.:=?%@~_]+)*)?\u0007)|(?:(?:\d{1,4}(?:[;:]\d{0,4})*)?[\dA-PR-TZcf-nq-uy=><~]))/g, "")
    .replace(/\r/g, "");
}
