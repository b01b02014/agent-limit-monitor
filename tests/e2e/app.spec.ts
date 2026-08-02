import { test, expect, _electron as electron } from "@playwright/test";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("renders quota cards, projects, and dark theme", async () => {
  const userData = await mkdtemp(path.join(os.tmpdir(), "agent-limit-monitor-e2e-"));
  const packagedPath = process.env.AGENT_LIMIT_MONITOR_PACKAGED_PATH;
  const app = await electron.launch({
    ...(packagedPath ? { executablePath: packagedPath, args: [] } : { args: ["."] }),
    cwd: process.cwd(),
    env: {
      ...process.env,
      AGENT_LIMIT_MONITOR_E2E: "1",
      AGENT_LIMIT_MONITOR_E2E_USER_DATA: userData
    }
  });
  try {
    const page = await app.firstWindow();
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
