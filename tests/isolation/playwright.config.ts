import { join } from "node:path";
import { tmpdir } from "node:os";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: process.env.WEDJAT_COMPILED === "1" ? "compiled.e2e.ts" : "preview.spec.ts",
  outputDir: join(tmpdir(), "wedjat-isolation-" + process.pid),
  preserveOutput: "never",
  use: { trace: "off", screenshot: "off", video: "off" },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
