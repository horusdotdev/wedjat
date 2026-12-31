import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("code mode types expose inline annotations and walkthrough clicks and gestures with coordinate pairs", () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-types-"));
  try {
    const types = Bun.spawnSync([resolve("dist/wedjat"), "types"], { cwd: home });
    expect(types.success).toBe(true);
    writeFileSync(join(home, "wedjat.d.ts"), types.stdout);
    writeFileSync(
      join(home, "demo.ts"),
      `import type { Annotation, LocalVariant, Submission } from "./wedjat";
      function inlineNotes(receipt: Submission): Annotation[] {
        const entry = receipt.entries[0];
        return entry.changed.includes("annotations") ? entry.annotations ?? [] : [];
      }
      const steps: LocalVariant["walkthrough"] = [
        { target: "#open" },
        { target: "#slider", delayMs: 900, gesture: { from: [0, 0.5], to: [1, 0.5] } },
        { target: "#hold", gesture: { from: [0, 0], to: [0, 0], durationMs: 1200 } },
        // @ts-expect-error Each endpoint must be a pair.
        { target: "#slider", gesture: { from: [0], to: [1, 1] } },
      ];`,
    );
    const check = Bun.spawnSync(
      [resolve("node_modules/.bin/tsc"), "--noEmit", "--strict", "--skipLibCheck", "demo.ts"],
      { cwd: home },
    );
    if (!check.success) throw new Error(check.stdout.toString() + check.stderr.toString());
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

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
