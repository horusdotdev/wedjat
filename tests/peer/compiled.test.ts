import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("compiled peer executable resumes the persisted pair without a runtime or source tree", () => {
  const root = mkdtempSync(join(tmpdir(), "wedjat-peer-bin-"));
  const binary = join(root, "probe");
  try {
    const build = Bun.spawnSync(
      [
        process.execPath,
        "build",
        "--compile",
        join(import.meta.dir, "persistent.ts"),
        "--outfile",
        binary,
      ],
      { timeout: 30000 },
    );
    expect(build.success).toBe(true);
    chmodSync(binary, 0o500);
    for (const generation of [1, 2]) {
      const result = Bun.spawnSync([binary, root], {
        cwd: root,
        env: { PATH: "", HOME: root },
        timeout: 15000,
      });
      expect(result.success).toBe(true);
      expect(result.stdout.toString().trim()).toBe(
        "verified RPC, upload, download, generation " + generation,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 65000);
