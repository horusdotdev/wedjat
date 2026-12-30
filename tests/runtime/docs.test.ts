import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("the compiled runner serves only named guides without a checkout or skill installation", () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-guides-"));
  function docs(...args: string[]) {
    return Bun.spawnSync([resolve("dist/wedjat"), "docs", ...args], {
      cwd: home,
      env: { HOME: home, PATH: "" },
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10000,
    });
  }
  try {
    const index = docs();
    expect(index.success).toBe(true);
    expect(index.stdout.toString()).toContain("wedjat run");
    for (const topic of [
      "setup",
      "product-concepts",
      "usability-review",
      "first-use-testing",
      "project-personas",
      "operations",
      "producers",
    ]) {
      expect(index.stdout.toString()).toContain(topic);
      const result = docs(topic);
      expect(result.success).toBe(true);
      expect(result.stderr.toString()).toBe("");
      expect(result.stdout.toString()).toBe(readFileSync("docs/agents/" + topic + ".md", "utf8"));
    }
    for (const topic of ["unlisted", "../wedjat.d.ts", "constructor"]) {
      const result = docs(topic);
      expect(result.success).toBe(false);
      expect(result.stdout.toString()).toBe("");
      expect(result.stderr.toString()).toContain("Unknown documentation topic");
    }
    expect(readdirSync(home)).toEqual([]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}, 30000);
