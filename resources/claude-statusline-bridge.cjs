"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const configPath = process.argv[2];
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (input.length < 2_000_000) input += chunk;
});
process.stdin.on("end", () => main().catch(() => process.stdout.write("Claude")));

async function main() {
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const data = JSON.parse(input || "{}");
  const filtered = {
    capturedAt: new Date().toISOString(),
    version: typeof data.version === "string" ? data.version : null,
    rate_limits: filterRateLimits(data.rate_limits)
  };
  writeAtomic(config.cachePath, filtered);

  if (typeof config.originalCommand === "string" && config.originalCommand.trim()) {
    await runOriginal(config.originalCommand, input);
    return;
  }
  process.stdout.write(formatDefault(filtered.rate_limits));
}

function filterRateLimits(value) {
  const safe = value && typeof value === "object" ? value : {};
  return {
    five_hour: filterWindow(safe.five_hour),
    seven_day: filterWindow(safe.seven_day)
  };
}

function filterWindow(value) {
  if (!value || typeof value !== "object") return null;
  const used = Number(value.used_percentage);
  const reset = Number(value.resets_at);
  return {
    used_percentage: Number.isFinite(used) ? Math.min(100, Math.max(0, used)) : null,
    resets_at: Number.isFinite(reset) ? reset : null
  };
}

function writeAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, filePath);
}

function formatDefault(rateLimits) {
  const values = [
    formatWindow("5h", rateLimits.five_hour),
    formatWindow("7d", rateLimits.seven_day)
  ].filter(Boolean);
  return values.length ? `Claude | ${values.join(" | ")}` : "Claude | waiting for usage data";
}

function formatWindow(label, value) {
  if (!value || !Number.isFinite(value.used_percentage)) return null;
  return `${label} ${Math.round(100 - value.used_percentage)}% left`;
}

function runOriginal(command, payload) {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      output = `${output}${chunk}`.slice(-65_536);
    });
    const timer = setTimeout(() => child.kill(), 4_000);
    child.on("error", () => {
      clearTimeout(timer);
      process.stdout.write(formatDefault(filterRateLimits(JSON.parse(payload || "{}").rate_limits)));
      resolve();
    });
    child.on("close", () => {
      clearTimeout(timer);
      process.stdout.write(output.trim() || formatDefault(filterRateLimits(JSON.parse(payload || "{}").rate_limits)));
      resolve();
    });
    child.stdin.end(payload);
  });
}
