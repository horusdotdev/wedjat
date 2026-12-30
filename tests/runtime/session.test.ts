import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Details } from "../../src/runtime/storage";

const executable = resolve("dist/wedjat");
const home = mkdtempSync(join(tmpdir(), "wedjat-sessions-"));
const env = { HOME: home, WEDJAT_HOME: home, PATH: "" };
const create = (id: string) => "return wedjat.create({title:'Example', id:'" + id + "'})";
const open = (id: string) => "const r=await wedjat.open('" + id + "');";
const owner = (id: string) => join(home, "reviews", id, "owner.json");
async function run<T = unknown>(input: string, file = false): Promise<T> {
  const cmd = [executable, "run"];
  if (file) {
    const path = join(home, "publish.js");
    writeFileSync(path, input);
    cmd.push(path);
  }
  const proc = Bun.spawn(cmd, {
    cwd: home,
    env,
    stdin: Buffer.from(file ? "" : input),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code) throw new Error(err);
  return JSON.parse(out || "null");
}
async function exchange(url: string, cookie?: string) {
  const u = new URL(url);
  const invite = new URLSearchParams(u.hash.slice(1)).get("invite");
  const response = await fetch(u.origin + "/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Wedjat": "1", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(cookie ? {} : { invite }),
  });
  return response;
}
async function authenticate(url: string, cookie?: string) {
  return (await exchange(url, cookie)).status;
}

test("standalone scripts share one owner per ID and preserve grants and evidence on restart", async () => {
  try {
    const [a, b] = await Promise.all([run<Details>(create("one")), run<Details>(create("two"))]);
    expect(a.origin).not.toBe(b.origin);
    const first = await exchange(a.url);
    expect(first.status).toBe(200);
    const cookie = first.headers.get("set-cookie")!.split(";")[0];
    expect(Boolean(cookie)).toBe(true);
    expect(await authenticate(b.origin + new URL(a.url).hash)).toBe(401);
    const page = await fetch(a.origin);
    expect(page.status).toBe(200);
    const src = (await page.text()).match(/src="([^"]+\.js)"/)?.[1];
    expect(src).toBeDefined();
    expect((await fetch(new URL(src!, a.origin))).status).toBe(200);
    for (const path of [
      "/control",
      "/owner.json",
      "/grants.json",
      "/review.sqlite",
      "/wedjat.d.ts",
    ]) {
      expect((await fetch(a.origin + path)).status).toBe(404);
    }
    await expect(run(create("one"))).rejects.toThrow(/in use/);
    await expect(run(open("../other"))).rejects.toThrow(/Review ID/);
    const competing = Bun.spawn([executable, "serve", "one"], {
      env,
      cwd: home,
      stdout: "ignore",
      stderr: "ignore",
    });
    expect(await competing.exited).not.toBe(0);
    writeFileSync(join(home, "file.html"), "<button>Hi</button>");
    const published = await run(
      open("one") +
        `
      const p=await r.publish({id:'hero',title:'Hero',kind:'proposal',variants:[{id:'one',title:'One',artifacts:['file.html']}]})
      return p.items[0].variants[0].artifacts[0].mime`,
      true,
    );
    expect(published).toBe("text/html");
    const dir = join(home, "demo");
    mkdirSync(dir);
    writeFileSync(join(dir, "index.html"), '<button>Try</button><script src="run.js"></script>');
    writeFileSync(join(dir, "run.js"), "document.body.title='DEMO_READY'");
    const bundle = await run<{ id: string; mime: string }>(
      open("one") +
        `
      const p=await r.publish({id:'demo',title:'Demo',kind:'concept',variants:[{id:'one',title:'One',artifacts:['demo']}]})
      return p.items[0].variants[0].artifacts[0]`,
    );
    expect(bundle.mime).toBe("text/html");
    const packaged = readFileSync(join(home, "reviews", "one", "assets", bundle.id), "utf8");
    expect(packaged).toContain(readFileSync(join(dir, "run.js")).toString("base64"));
    expect(packaged).not.toContain('src="run.js"');
    writeFileSync(join(dir, "index.html"), '<script src="../publish.js"></script>');
    await expect(
      run(
        open("one") +
          `await r.publish({id:'bad',title:'Bad',kind:'concept',variants:[{id:'one',title:'One',artifacts:['demo']}]})`,
      ),
    ).rejects.toThrow(/outside prototype/);
    expect(await run(open("two") + "return (await r.inspect()).items.length")).toBe(0);
    const url = await run<string>(
      open("one") + "return r.invite({author:'friend', access:'view'})",
    );
    expect(await authenticate(url)).toBe(200);
    await run(open("one") + "await r.revoke(" + JSON.stringify(url) + "); await r.stop()");
    expect(existsSync(owner("one"))).toBe(false);
    const results = await Promise.all(
      Array.from({ length: 3 }, () => run<string>(open("one") + "return r.origin")),
    );
    expect(new Set(results).size).toBe(1);
    expect(await authenticate(results[0] + new URL(url).hash)).toBe(401);
    expect(await authenticate(results[0] + new URL(a.url).hash)).toBe(200);
    expect(await authenticate(results[0], cookie)).toBe(200);
    const rotated = await run<string>(
      open("one") + 'await r.revoke(r.url); return (await wedjat.open("one")).url',
    );
    expect(await authenticate(rotated)).toBe(200);
    expect(await authenticate(results[0], cookie)).toBe(401);
    expect(await authenticate(new URL(rotated).origin + new URL(a.url).hash)).toBe(401);
    expect(await run(open("one") + 'return (await r.history("hero")).length')).toBe(1);
    expect(
      await run(open("one") + "return (await r.feedback.wait({timeout:25})).submissions"),
    ).toEqual([]);
    expect(readFileSync(join(home, "reviews", "one", "owner.log"), "utf8")).not.toContain(
      "invite=",
    );
  } finally {
    await Promise.all(
      ["one", "two"].map(async (id) => {
        if (existsSync(owner(id))) await run(open(id) + "await r.stop()");
      }),
    );
    rmSync(home, { recursive: true, force: true });
  }
}, 30000);
