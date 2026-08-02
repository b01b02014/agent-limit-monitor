import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { spawnResolved } from "../../src/main/cli";

describe("local integration safety", () => {
  it.runIf(process.platform === "win32")("launches an npm-style cmd shim and preserves stdin", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "agent-limit-shim-"));
    const shim = path.join(directory, "fixture shim.cmd");
    await writeFile(shim, "@echo off\r\nset /p PAYLOAD=\r\necho %~1:%PAYLOAD%\r\n", "utf8");
    try {
      const child = spawnResolved(shim, ["safe-value"]);
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
      child.stdin.end("stdin-value\n");
      const code = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
      expect(code).toBe(0);
      expect(output.trim()).toBe("safe-value:stdin-value");
      expect(() => spawnResolved(shim, ['unsafe"value'])).toThrow(/unsupported character/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("stores only filtered Claude quota fields", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "agent-limit-claude-"));
    const cachePath = path.join(directory, "cache.json");
    const configPath = path.join(directory, "bridge.json");
    await writeFile(configPath, JSON.stringify({ cachePath, originalCommand: null }), "utf8");
    try {
      const child = spawn(process.execPath, [path.resolve("resources/claude-statusline-bridge.cjs"), configPath], {
        stdio: "pipe"
      });
      child.stdin.end(JSON.stringify({
        version: "2.1.195",
        session_id: "must-not-persist",
        cwd: "C:\\private-project",
        rate_limits: {
          five_hour: { used_percentage: 40, resets_at: 1_800_000_000 },
          seven_day: { used_percentage: 20, resets_at: 1_800_600_000 }
        }
      }));
      const code = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
      });
      expect(code).toBe(0);
      const cached = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
      expect(cached).not.toHaveProperty("session_id");
      expect(cached).not.toHaveProperty("cwd");
      expect(cached).toHaveProperty("rate_limits.five_hour.used_percentage", 40);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
