import { createHTTPTransport } from "@nkzw/fate";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Reply, Write } from "../../src/fate/protocol";

async function reviewer(link: string) {
  const url = new URL(link);
  const invite = new URLSearchParams(url.hash.slice(1)).get("invite");
  url.hostname = "127.0.0.1";
  const response = await fetch(url.origin + "/api/session", {
    method: "POST",
    headers: { "X-Wedjat": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ invite }),
  });
  const session = await response.json();
  const client = createHTTPTransport<{
    mutations: { write: { input: Write; output: Reply<Write> } };
  }>({
    url: url.origin + "/api/fate",
    headers: {
      "X-Wedjat": "1",
      "X-Wedjat-Session": session.id,
      Cookie: response.headers.get("set-cookie")!.split(";")[0],
    },
  });
  return async (command: Write) => {
    const reply = await client.mutate!("write", command, new Set());
    if (!reply.ok) throw new Error(reply.error.message);
  };
}

const executable = resolve(process.env.WEDJAT_TEST_BINARY ?? "dist/wedjat");

test("watch rejects malformed or ambiguous arguments before attaching", () => {
  for (const args of [
    [],
    ["../invalid"],
    ["example", "--since"],
    ["example", "--since", "-1"],
    ["example", "--since", "9007199254740992"],
    ["example", "--since", "0", "--since", "1"],
    ["example", "--timeout", "2.5"],
    ["example", "--timeout", "0"],
    ["example", "--timeout", "2147483648"],
    ["example", "--unknown", "5"],
    ["example", "extra"],
  ]) {
    const result = Bun.spawnSync([executable, "watch", ...args], { timeout: 10000 });
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe("");
    expect(result.stderr.toString()).toMatch(/wedjat watch|Review ID/);
  }
}, 20000);

test("watch emits only the review ID and cursor and leaves processing to the caller", async () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-watch-"));
  const owner = join(home, "reviews/example/owner.json");
  const options = { cwd: home, env: { HOME: home, WEDJAT_HOME: home, PATH: "" }, timeout: 8000 };
  function run(script: string) {
    const result = Bun.spawnSync([executable, "run"], { ...options, stdin: Buffer.from(script) });
    if (!result.success) throw new Error(result.stderr.toString());
    return JSON.parse(result.stdout.toString() || "null");
  }
  function watch(...args: string[]) {
    const child = Bun.spawn([executable, "watch", "example", ...args], {
      ...options,
      stdout: "pipe",
      stderr: "pipe",
    });
    const result = Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { child, result };
  }
  const attach = 'const r=await wedjat.attach("example");';
  const read = () => run(attach + "return r.feedback.read()");
  const stop = () => run(attach + "await r.stop()");
  const event = (cursor: number): [number, string, string] => [
    0,
    JSON.stringify({ event: "feedback", reviewId: "example", cursor }) + "\n",
    "",
  ];
  try {
    writeFileSync(join(home, "demo.html"), "<button>Test</button>");
    const write = await reviewer(
      run(`
      const r=await wedjat.create({id:"example",title:"private-title"})
      await r.publish({id:'hero', title:'private-item', kind:'proposal',
        variants:[{id:'one', title:'One', artifacts:['demo.html']}]})
      return r.invite({author:"private-author",access:"decide"})`),
    );
    const target = { itemId: "hero", revision: 1 };
    const draft = { ...target, version: 0, note: "private-note", decision: "approve" as const };
    const submit = (version: number) =>
      write({ op: "submit", retryKey: "private-" + version, entries: [{ ...target, version }] });

    const waiting = watch();
    await write({ op: "saveDraft", draft });
    await Bun.sleep(400);
    expect(waiting.child.exitCode).toBeNull();
    await submit(1);
    const first = read();
    expect(await waiting.result).toEqual(event(first.cursor));
    expect(await watch().result).toEqual(event(first.cursor));
    expect(read().submissions[0].acknowledgedBy).toEqual([]);
    expect(await watch("--since", String(first.cursor), "--timeout", "100").result).toEqual([
      2,
      "",
      "",
    ]);

    run(attach + "await r.feedback.ack((await r.feedback.read()).submissions[0].id)");
    expect(await watch("--timeout", "100").result).toEqual([2, "", ""]);
    const next = watch("--timeout", "5000", "--since", "0");
    await Bun.sleep(350);
    await write({ op: "saveDraft", draft: { ...draft, version: 1, note: "private-update" } });
    await submit(2);
    expect(await next.result).toEqual(event(read().cursor));
    expect(read().submissions[1].acknowledgedBy).toEqual([]);

    run(
      attach +
        `await r.publish({id:'extra', title:'Extra', kind:'proposal',
      variants:[{id:'one', title:'One', artifacts:['demo.html']}]})`,
    );
    const page = read();
    expect(page.cursor).toBeGreaterThan(page.submissions[1].cursor);
    expect(await watch().result).toEqual(event(page.cursor));

    const since = String(read().cursor);
    const cancelled = watch("--since", since);
    const interrupted = watch("--since", since);
    await Bun.sleep(350);
    cancelled.child.kill("SIGTERM");
    const [exit, out, err] = await cancelled.result;
    expect(exit).not.toBe(0);
    expect([out, err]).toEqual(["", ""]);
    expect(read().cursor).toBe(Number(since));
    stop();
    for (const [code, stdout, stderr] of [await interrupted.result, await watch().result]) {
      expect(code).toBe(1);
      expect(stdout).toBe("");
      expect(stderr).toMatch(/owner/i);
      expect(stderr).not.toMatch(/private|invite|localhost/);
      expect(existsSync(owner)).toBe(false);
    }
  } finally {
    if (existsSync(owner)) stop();
    rmSync(home, { recursive: true, force: true });
  }
}, 20000);
