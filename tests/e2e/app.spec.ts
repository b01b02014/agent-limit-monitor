import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

async function launch() {
  const userData = await mkdtemp(path.join(os.tmpdir(), "agent-limit-monitor-e2e-"));
  const packagedPath = process.env.AGENT_LIMIT_MONITOR_PACKAGED_PATH;
  return electron.launch({
    ...(packagedPath ? { executablePath: packagedPath, args: [] } : { args: ["."] }),
    cwd: process.cwd(),
    env: {
      ...process.env,
      AGENT_LIMIT_MONITOR_E2E: "1",
      AGENT_LIMIT_MONITOR_E2E_USER_DATA: userData
    }
  });
}

/** The app opens two renderer windows, so pick the one serving the wanted document. */
async function windowFor(app: ElectronApplication, document: "index" | "widget"): Promise<Page> {
  const matches = (page: Page) => {
    const url = page.url();
    return document === "widget" ? url.includes("widget.html") : !url.includes("widget.html");
  };
  const existing = app.windows().find(matches);
  if (existing) return existing;
  return app.waitForEvent("window", { predicate: matches });
}

test("renders quota cards, projects, and dark theme", async () => {
  const app = await launch();
  try {
    const page = await windowFor(app, "index");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.getByRole("heading", { name: "Usage limits" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Codex" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Claude Code" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Antigravity" })).toBeVisible();
    await page.screenshot({ path: "test-results/overview-light.png", fullPage: true });

    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Project controls" })).toBeVisible();
    await expect(page.getByText("Exam corpus", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Add project", exact: true }).click();
    await expect(page.getByRole("dialog").getByText("New project", { exact: true })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Dark" }).click();
    await expect(page.locator(".app-theme--dark")).toBeVisible();
    const pollInterval = page.getByRole("spinbutton", { name: "Quota polling interval (seconds)" });
    await pollInterval.fill("120");
    await pollInterval.press("Tab");
    await expect(pollInterval).toHaveValue("120");
    await page.screenshot({ path: "test-results/settings-dark.png", fullPage: true });

    await page.getByRole("button", { name: "中文" }).click();
    await page.getByRole("button", { name: "總覽", exact: true }).click();
    await expect(page.getByRole("heading", { name: "使用額度" })).toBeVisible();
    await page.screenshot({ path: "test-results/overview-zh-dark.png", fullPage: true });
  } finally {
    await app.close();
  }
});

test("desktop widget shows availability and quick actions", async () => {
  const app = await launch();
  try {
    const widget = await windowFor(app, "widget");
    await widget.waitForLoadState("domcontentloaded");
    const root = widget.locator(".widget");
    await expect(root).toBeVisible();

    // Every selected agent gets its own row with a 5-hour and a weekly bar.
    await expect(widget.getByText("Codex", { exact: true })).toBeVisible();
    await expect(widget.getByText("Claude Code", { exact: true })).toBeVisible();
    await expect(widget.getByText("Antigravity", { exact: true })).toBeVisible();
    await expect(widget.locator(".widget__quota")).toHaveCount(6);
    await expect(widget.locator(".widget__quota-label", { hasText: "5-hour" })).toHaveCount(2);
    await expect(widget.locator(".widget__quota-label", { hasText: "Weekly" })).toHaveCount(2);

    // The pinned project exposes its action buttons for a manual start.
    await expect(widget.getByRole("button", { name: "Continue", exact: true })).toBeVisible();
    await expect(widget.getByRole("button", { name: "Goal", exact: true })).toBeVisible();
    await expect(widget.getByRole("button", { name: "Loop", exact: true })).toBeVisible();
    await widget.screenshot({ path: "test-results/widget-light.png" });

    // Compact mode drops to one bar per agent.
    await widget.getByRole("button", { name: "Compact view" }).click();
    await expect(root).toHaveClass(/widget--compact/);
    await expect(widget.locator(".widget__quota")).toHaveCount(3);
    await widget.getByRole("button", { name: "Full view" }).click();
    await expect(widget.locator(".widget__quota")).toHaveCount(6);

    // Language follows the shared settings, so the widget localises too.
    const page = await windowFor(app, "index");
    await page.getByRole("button", { name: "中文" }).click();
    await expect(widget.getByRole("button", { name: "目標", exact: true })).toBeVisible();
    await widget.screenshot({ path: "test-results/widget-zh.png" });
  } finally {
    await app.close();
  }
});
