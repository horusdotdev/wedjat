import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("binary-only demo and handoff need no project, skills, runtime or PATH", async () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-binary-"));
  const runner = resolve("dist/wedjat");
  let id = "";
  function invoke(command: string, input = "") {
    const result = Bun.spawnSync([runner, command], {
      env: {
        PATH: "",
        HOME: home,
        WEDJAT_HOME: "state",
        REVIEW_ID: id,
        REVIEWER_AUTHOR: "test",
        REVIEWER_ACCESS: "view",
        REVIEWER_ORIGIN: "local",
        WEDJAT_WATCH_ACTION: "status",
      },
      cwd: home,
      stdin: Buffer.from(input),
      timeout: 10000,
    });
    if (!result.success) throw new Error(result.stderr.toString());
    return JSON.parse(result.stdout.toString());
  }
  const attach = "const review = await wedjat.attach(process.env.REVIEW_ID);";
  try {
    id = invoke("demo").id;
    expect(id.length).toBeGreaterThan(0);
    const link = new URL(invoke("link"));
    expect(link.hash.startsWith("#invite=")).toBe(true);
    expect((await fetch(link.origin)).ok).toBe(true);
    expect(invoke("notify")).toEqual({ active: false });
    expect(invoke("run", attach + "return (await review.inspect()).items.length")).toBe(3);
  } finally {
    if (id) invoke("run", attach + "await review.stop(); return true");
    rmSync(home, { recursive: true, force: true });
  }
}, 30000);
