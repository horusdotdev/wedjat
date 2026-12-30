import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Discovery } from "../../src/runtime/storage";

test("idle shutdown releases the port and crash recovery tolerates a stale discovery record", async () => {
  const executable = resolve("dist/wedjat");
  const home = mkdtempSync(join(tmpdir(), "wedjat-recovery-"));
  const file = join(home, "reviews", "recovery", "owner.json");
  const env = { HOME: home, WEDJAT_HOME: home, PATH: "", WEDJAT_IDLE_MS: "50" };
  function run(source: string) {
    const result = Bun.spawnSync([executable, "run"], {
      cwd: home,
      env,
      stdin: Buffer.from(source),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10000,
    });
    if (!result.success) throw new Error("Recovery script failed");
    return JSON.parse(result.stdout.toString());
  }
  try {
    const origin = run(
      'const r=await wedjat.create({id:"recovery",title:"Recovery"});return r.origin',
    );
    for (let i = 0; i < 200 && existsSync(file); i++) await Bun.sleep(25);
    expect(existsSync(file)).toBe(false);

    // Keep an unrelated server on the previous port until both restarts finish.
    const occupied = Bun.serve({
      hostname: "127.0.0.1",
      port: Number(new URL(origin).port),
      fetch: () => new Response(null, { status: 404 }),
    });
    try {
      const first = Bun.spawn([executable, "serve", "recovery"], {
        cwd: home,
        env: { ...env, WEDJAT_IDLE_MS: "0" },
        stdout: "ignore",
        stderr: "ignore",
      });
      let old: Discovery | undefined;
      try {
        for (let i = 0; i < 200 && !existsSync(file) && first.exitCode === null; i++)
          await Bun.sleep(25);
        expect(existsSync(file)).toBe(true);
        old = JSON.parse(readFileSync(file, "utf8")) as Discovery;
        expect(old.pid).toBe(first.pid);
        const unauthorized = await fetch("http://localhost/control", {
          unix: old.socket,
          method: "POST",
          body: JSON.stringify({ op: "stop" }),
        });
        expect(unauthorized.status).toBe(403);
      } finally {
        first.kill("SIGKILL");
        await first.exited;
      }
      try {
        expect(existsSync(file)).toBe(true);
        const resumed = run(
          'const r=await wedjat.resume("recovery");const title=(await r.inspect()).review.title;await r.stop();return {origin:r.origin,title}',
        );
        expect(resumed.title).toBe("Recovery");
        expect(resumed.origin).not.toBe(origin);
        expect(existsSync(file)).toBe(false);
      } finally {
        if (old) {
          rmSync(old.socket, { force: true });
          rmdirSync(dirname(old.socket));
        }
      }
    } finally {
      await occupied.stop(true);
    }
  } finally {
    if (existsSync(file)) {
      try {
        run('const r=await wedjat.open("recovery");await r.stop();return true');
      } catch {
        /* No live owner. */
      }
    }
    rmSync(home, { recursive: true, force: true });
  }
}, 30000);
