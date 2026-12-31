import { expect, setSystemTime, test } from "bun:test";
import { Hono } from "hono";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Authority } from "../../src/core";
import { mountParticipants } from "../../src/runtime/participant";

const options = { itemId: "editor", revision: 1, variantId: "parts" };

test("participant links validate the pinned artifact and expire independently", async () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-grant-"));
  const owner = new Authority(home, { id: "session", title: "Hidden task" });
  try {
    const coordinator = owner.issue({ author: "owner", roles: ["view", "publish", "coordinate"] });
    const still = owner.putAsset(coordinator, Buffer.from("still"), "image/png");
    const html = owner.putAsset(coordinator, Buffer.from("<button>Start</button>"), "text/html");
    const movie = owner.putAsset(coordinator, Buffer.from("movie"), "video/mp4");
    const parts = { id: "parts", title: "Parts first", artifacts: [still] };
    owner.execute(coordinator, {
      op: "publish",
      items: [
        {
          id: "intro",
          kind: "overview",
          title: "Overview",
          variants: [
            { ...parts, description: "Start with a hat." },
            {
              id: "live",
              title: "Try it",
              description: "Pick a character.",
              artifacts: [html],
              walkthrough: [{ target: "button" }],
            },
          ],
        },
        {
          id: "editor",
          kind: "concept",
          title: "Compare",
          variants: [
            parts,
            { id: "motion", title: "Movie", artifacts: [movie] },
            { id: "loading", title: "Wait", status: "pending", artifacts: [still] },
          ],
        },
      ],
    });
    const app = new Hono();
    const trials = mountParticipants(app, owner, coordinator);
    for (const invalid of [
      { itemId: "intro" },
      { itemId: "intro", variantId: "live" },
      { itemId: "other" },
      { variantId: "loading" },
      { variantId: "motion" },
      { variantId: "other" },
      { revision: 0 },
      { revision: 2 },
      { artifactIndex: -1 },
      { artifactIndex: 0.1 },
      { artifactIndex: 1 },
      { expiresAt: Date.now() - 1 },
      { expiresAt: Date.now() + 90000000 },
      { grant: "extra" },
    ])
      expect(() => trials.issue({ ...options, ...invalid })).toThrow();
    const other = trials.issue(options);
    const expiresAt = Date.now() + 60000;
    const token = trials.issue({ ...options, expiresAt });
    const get = (key: string) =>
      app.request("/api/participant", { headers: { authorization: "Bearer " + key } });
    expect(await (await get(token)).text()).toBe("still");
    setSystemTime(new Date(expiresAt));
    expect((await get(token)).status).toBe(403);
    const current = await get(other);
    expect(current.headers.get("Content-Type")).toBe("image/png");
    expect(current.headers.has("X-Theme")).toBe(false);
    expect(current.headers.has("X-Width")).toBe(false);
    expect(await current.text()).toBe("still");
  } finally {
    setSystemTime();
    owner.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("compiled participant routes serve a single revision without reviewer access", async () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-participant-"));
  const runner = resolve("dist/wedjat");
  const run = (source: string) => {
    const result = Bun.spawnSync([runner, "run"], {
      cwd: home,
      env: { HOME: home, WEDJAT_HOME: home, PATH: "" },
      stdin: Buffer.from(source),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10000,
    });
    if (!result.success) throw new Error(result.stderr.toString());
    return JSON.parse(result.stdout.toString() || "null");
  };
  const open = "const r = await wedjat.open('demo');";
  try {
    const html = "<button>Continue</button>";
    writeFileSync(join(home, "hidden-name.html"), html);
    writeFileSync(join(home, "sample.png"), "sample");
    const { url, reviewer, still, asset } = run(`
      const r=await wedjat.create({id:"demo",title:"Confidential"});
      const item={id:"editor",title:"Hidden title",kind:"proposal",
        scope:{width:390,height:844,theme:"dark"},
        variants:[{id:"parts",title:"Hidden option",artifacts:["sample.png","hidden-name.html"]}]};
      const {items}=await r.publish(item);
      const opts=${JSON.stringify(options)};
      const url=await r.participant({...opts,artifactIndex:1});
      await r.publish({...item,parent:1,variants:[{...item.variants[0],artifacts:["sample.png"]}]});
      return {url,reviewer:r.url,still:await r.participant(opts),asset:items[0].variants[0].artifacts[1].id};
    `);
    const { origin, pathname, hash } = new URL(url);
    expect(pathname).toBe("/try");
    expect(hash).toMatch(/^#token=[\w-]{43}$/);
    const token = hash.slice(7);
    const auth = { authorization: "Bearer " + token };
    const endpoint = origin + "/api/participant";
    expect((await fetch(url)).status).toBe(200);
    const exchange = (invite: string) =>
      fetch(origin + "/api/session", {
        method: "POST",
        headers: { "X-Wedjat": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ invite }),
      });
    expect((await exchange(token)).status).toBe(401);
    expect((await fetch(origin + "/api/assets/" + asset, { headers: auth })).status).toBe(401);
    const invite = new URL(reviewer).hash.slice(8);
    const session = await exchange(invite);
    expect(session.status).toBe(200);
    const cookie = session.headers.get("Set-Cookie")!.split(";")[0];
    const rejected: HeadersInit[] = [
      {},
      { cookie },
      { authorization: "Bearer " + invite },
      { authorization: "Bearer invalid" },
    ];
    for (const headers of rejected) {
      const denied = await fetch(endpoint, { headers });
      expect(denied.status).toBe(403);
      expect(await denied.text()).toBe("");
    }
    for (const method of ["GET", "HEAD"]) {
      const response = await fetch(endpoint, { method, headers: auth });
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
      expect(response.headers.get("Content-Security-Policy")).toContain("sandbox");
      expect(response.headers.has("Set-Cookie")).toBe(false);
      expect(response.headers.get("X-Width")).toBe("390");
      expect(response.headers.get("X-Height")).toBe("844");
      expect(response.headers.get("X-Theme")).toBe("dark");
      expect(await response.text()).toBe(method === "GET" ? html : "");
    }
    run(open + "await r.revoke(" + JSON.stringify(url) + ")");
    expect((await fetch(endpoint, { method: "HEAD", headers: auth })).status).toBe(403);
    const other = { authorization: "Bearer " + new URL(still).hash.slice(7) };
    expect(await (await fetch(endpoint, { headers: other })).text()).toBe("sample");
    const resumed = run(open + "await r.stop();return (await wedjat.resume('demo')).origin");
    expect((await fetch(resumed + "/api/participant", { headers: other })).status).toBe(403);
    expect((await fetch(resumed + "/api/assets/" + asset, { headers: { cookie } })).status).toBe(
      200,
    );
  } finally {
    if (existsSync(join(home, "reviews/demo/owner.json"))) run(open + "await r.stop()");
    rmSync(home, { recursive: true, force: true });
  }
}, 30000);
