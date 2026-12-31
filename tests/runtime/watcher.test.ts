import { createHTTPTransport } from "@nkzw/fate";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

async function until(done: () => boolean) {
  for (let i = 0; i < 160; i++) {
    if (done()) return;
    await Bun.sleep(50);
  }
  throw new Error("Timed out waiting for the watcher");
}

test("T3 watch wakes on submissions, retries safely, deduplicates and never restarts the owner", async () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-watch-"));
  const file = (name: string) => join(home, name);
  const dir = file("reviews/example");
  const owner = join(dir, "owner.json");
  const state = join(dir, "t3-watch.sqlite");
  const runner = resolve("dist/wedjat");
  const link = resolve("skills/wedjat/scripts/reviewer-link.js");
  const watcher = resolve("skills/wedjat/scripts/watch-feedback.js");
  const thread = "thread:delegated-task:command%3Afixture";
  const env = {
    HOME: home,
    WEDJAT_HOME: home,
    PATH: "",
    REVIEW_ID: "example",
    REVIEWER_AUTHOR: "private-name",
    REVIEWER_ACCESS: "decide",
    T3CODE_THREAD_ID: thread,
    T3CODE_CLI_PATH: file("t3"),
    GH_TOKEN: "private-token",
  };
  writeFileSync(
    file("t3"),
    `#!/bin/sh
set -eu
[ "$1" = thread ] && [ "$3" = "${thread}" ] || exit 1
[ -z "\${GH_TOKEN:-}" ] && [ -z "\${REVIEWER_AUTHOR:-}" ] || exit 1
if [ "$2" = show ]; then
  [ "$4 $5 $6" = "--messages 0 --json" ] || exit 1
  pending=0; settled=false; active=null
  if [ -f "$HOME/question" ]; then pending=1; fi
  if [ -f "$HOME/settled" ]; then settled=true; fi
  if [ -f "$HOME/busy" ]; then active='"run"'; echo busy > "$HOME/deferred"; fi
  echo checked >> "$HOME/checks"
  printf '{"thread":{"threadId":"%s","pendingRequestCount":%s,"settled":%s,"activeRunId":%s}}' "$3" "$pending" "$settled" "$active"
  exit 0
fi
[ "$2" = send ] && [ "$#" = 4 ] || exit 1
if [ ! -f "$HOME/failed" ]; then
  echo private-cli-diagnostic >&2
  echo failed > "$HOME/failed"
  exit 1
fi
echo "$4" >> "$HOME/messages"
`,
    { mode: 0o700 },
  );
  function run(script: string, extra: NodeJS.ProcessEnv = {}) {
    const path = script === link || script === watcher;
    const result = Bun.spawnSync([runner, "run", ...(path ? [script] : [])], {
      env: { ...env, ...extra },
      cwd: home,
      timeout: 12000,
      stdin: Buffer.from(path ? "" : script),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (!result.success || result.stderr.length) throw new Error(result.stderr.toString());
    return JSON.parse(result.stdout.toString() || "null");
  }
  const watch = (action: string) => run(watcher, { WEDJAT_WATCH_ACTION: action });
  const operatorStop = () =>
    run(watcher, { WEDJAT_WATCH_ACTION: "stop", T3CODE_THREAD_ID: undefined });
  const messages = () =>
    existsSync(file("messages")) ? readFileSync(file("messages"), "utf8").trim().split("\n") : [];
  try {
    writeFileSync(file("demo.html"), "<button>Test</button>");
    const assetId = run(`const r=await wedjat.create({id:"example",title:"private-title"})
      const {items}=await r.publish({id:'hero', title:'private-item', kind:'proposal',
        variants:[{id:'one', title:'One', artifacts:['demo.html']}]})
      return items[0].variants[0].artifacts[0].id`);
    run(link, { REVIEWER_ACCESS: "view" });
    expect(watch("status")).toEqual({ active: false });
    expect(existsSync(state)).toBe(false);

    for (const access of ["feedback", "decide"]) {
      const url = run(link, { REVIEWER_ACCESS: access, WEDJAT_WATCH_MODE: "command" });
      expect(new URL(url).hash.startsWith("#invite=")).toBe(true);
      expect(existsSync(state)).toBe(false);
    }

    const write = await reviewer(run(link));
    const initial = watch("status");
    expect(initial.active).toBe(true);
    expect(statSync(state).mode & 0o777).toBe(0o600);
    run(link, { WEDJAT_WATCH_MODE: "command" });
    expect(watch("status")).toEqual(initial);
    run(link, { REVIEWER_ORIGIN: "https://private.test" });
    expect(watch("start")).toEqual(initial);
    const redirect = () => run(watcher, { T3CODE_THREAD_ID: "other" });
    expect(redirect).toThrow(/bound to another/);
    expect(() => run(watcher, { WEDJAT_WATCH_ACTION: "stop", T3CODE_THREAD_ID: "other" })).toThrow(
      /bound to another/,
    );
    expect(watch("status")).toEqual(initial);

    const annotations = [
      {
        id: "pin",
        variantId: "one",
        assetId,
        x: 0.5,
        y: 0.5,
        width: 0,
        height: 0,
        text: "private-comment",
        offset: 0,
        screen: "private-screen",
      },
    ];
    const draft = { itemId: "hero", revision: 1, version: 0, note: "private-note", annotations };
    await write({ op: "saveDraft", draft });
    await Bun.sleep(1150);
    expect(existsSync(file("checks"))).toBe(false);
    const submit = (version: number) =>
      write({
        op: "submit",
        retryKey: "test-" + version,
        entries: [{ itemId: "hero", revision: 1, version }],
      });
    writeFileSync(file("question"), "");
    await submit(1);
    await until(() => existsSync(file("checks")));
    expect(existsSync(file("failed"))).toBe(false);
    rmSync(file("question"));
    await until(() => messages().length === 1);
    expect(existsSync(file("failed"))).toBe(true);
    expect(messages()).toEqual(["Wedjat · Feedback received for review example"]);
    expect(messages()[0]).not.toMatch(/private|invite|localhost/);
    expect(readFileSync(state, "utf8")).not.toMatch(/private|invite|delegated-task/);
    const read =
      'const r=await wedjat.attach("example");return (await r.feedback.read()).submissions.map(s=>[s.acknowledgedBy,s.entries[0].annotations])';
    expect(run(read)).toEqual([[[], annotations]]);

    expect(watch("stop")).toEqual({ active: false });
    expect(existsSync(owner)).toBe(true);
    expect(watch("start").active).toBe(true);
    await submit(1);
    await Bun.sleep(1200);
    expect(messages()).toHaveLength(1);
    writeFileSync(file("busy"), "");
    await write({ op: "saveDraft", draft: { ...draft, version: 1, note: "private-next" } });
    await submit(2);
    await until(() => existsSync(file("deferred")));
    expect(messages()).toHaveLength(1);
    rmSync(file("busy"));
    await until(() => messages().length === 2);
    expect(messages()[0]).toBe(messages()[1]);
    expect(run(read)).toEqual([
      [[], annotations],
      [[], annotations],
    ]);

    writeFileSync(file("settled"), "");
    await write({ op: "saveDraft", draft: { ...draft, version: 2, note: "private-later" } });
    await submit(3);
    await until(() => !watch("status").active);
    expect(messages()).toHaveLength(2);
    run(
      'const r=await wedjat.attach("example");await r.feedback.ack((await r.feedback.read()).submissions[2].id)',
    );
    rmSync(file("settled"));
    const short = run(watcher, { WEDJAT_WATCH_MS: "3500" });
    expect(short.active).toBe(true);
    await Bun.sleep(Math.max(0, short.expiresAt - Date.now() + 100));
    expect(watch("status").active).toBe(false);
    expect(messages()).toHaveLength(2);
    expect(redirect).toThrow(/bound to another/);

    watch("start");
    run('await (await wedjat.attach("example")).stop()');
    expect(watch("status").active).toBe(false);
    expect(() => watch("start")).toThrow(/owner is stopped/);
    await Bun.sleep(1100);
    expect(existsSync(owner)).toBe(false);
    run('await wedjat.resume("example")');
    expect(redirect).toThrow(/bound to another/);
    expect(operatorStop().active).toBe(false);
    expect(redirect().active).toBe(true);
  } finally {
    if (existsSync(state)) operatorStop();
    if (existsSync(owner)) run('await (await wedjat.attach("example")).stop()');
    rmSync(home, { recursive: true, force: true });
  }
}, 45000);
