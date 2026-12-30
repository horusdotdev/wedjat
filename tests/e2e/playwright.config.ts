import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.e2e.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  outputDir: join(tmpdir(), "wedjat-playwright-" + process.pid),
  preserveOutput: "never",
  use: {
    browserName: "chromium",
    serviceWorkers: "block",
    trace: "off",
    video: "off",
    screenshot: "off",
    actionTimeout: 10_000,
  },
});
