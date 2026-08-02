import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  workers: 1,
  retries: 0,
  use: {
    screenshot: "only-on-failure",
    trace: "retain-on-failure"
  },
  reporter: [["list"]]
});
