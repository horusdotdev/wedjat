import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("reviewer links use the selected route and issue only explicit grants", async () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-links-"));
  const dir = join(home, "reviews", "links");
  const runner = resolve("dist/wedjat");
  const helper = resolve("skills/wedjat/scripts/reviewer-link.js");
  const defaults = {
    HOME: home,
    WEDJAT_HOME: home,
    PATH: "",
    REVIEW_ID: "links",
    REVIEWER_AUTHOR: "reader",
    REVIEWER_ACCESS: "feedback",
  };
  function run(env: NodeJS.ProcessEnv, source?: string) {
    return Bun.spawnSync([runner, "run", ...(source ? [] : [helper])], {
      cwd: home,
      env: { ...defaults, ...env },
      stdin: Buffer.from(source ?? ""),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 10000,
    });
  }

  try {
    const created = run({}, 'return (await wedjat.create({id:"links",title:"Links"})).origin');
    expect(created.success).toBe(true);
    const local = JSON.parse(created.stdout.toString());
    const t3 = "http://localhost:" + new URL(local).port;
    const thread = { T3CODE_THREAD_ID: "fixture" };
    const db = new Database(join(dir, "review.sqlite"), { readonly: true });
    try {
      const count = db.query("SELECT COUNT(*) FROM grants");
      const initial = count.get();
      for (const invalid of [
        {},
        { T3CODE_THREAD_ID: " " },
        { ...thread, REVIEW_ID: "" },
        { ...thread, REVIEWER_AUTHOR: " " },
        { ...thread, REVIEWER_ACCESS: undefined },
        { ...thread, REVIEWER_ACCESS: "" },
        { ...thread, REVIEWER_ACCESS: "admin" },
        ...[
          "",
          "http://private.test",
          "https://user@private.test",
          "https://private.test/path/..",
          "https://private..test",
          "https://private.test?query",
          "https://private.test/#invite=secret",
          "https://private.test:99999",
        ].map((REVIEWER_ORIGIN) => ({ ...thread, REVIEWER_ORIGIN })),
      ]) {
        const result = run(invalid);
        expect(result.success).toBe(false);
        expect(result.stdout.length).toBe(0);
        expect(result.stderr.toString().includes("secret")).toBe(false);
      }
      expect(count.get()).toEqual(initial);

      const cases = [
        [thread, t3, "view", ["view"]],
        [{ REVIEWER_ORIGIN: "t3" }, t3, "feedback", ["view", "feedback"]],
        [{ ...thread, REVIEWER_ORIGIN: "local" }, local, "decide", ["view", "feedback", "decide"]],
        [
          { ...thread, REVIEWER_ORIGIN: "https://private.test:8443/" },
          "https://private.test:8443",
          "feedback",
          ["view", "feedback"],
        ],
      ] as const;
      for (const [index, [route, origin, access, roles]] of cases.entries()) {
        const author = "reader-" + index;
        const result = run({ ...route, REVIEWER_AUTHOR: author, REVIEWER_ACCESS: access });
        expect(result.success).toBe(true);
        expect(result.stderr.length).toBe(0);
        const link = JSON.parse(result.stdout.toString());
        expect(typeof link === "string" && link.startsWith(origin + "/#invite=")).toBe(true);
        // Exchange on the real listener, never sending a token to the example forward.
        const invite = new URLSearchParams(new URL(link).hash.slice(1)).get("invite");
        const response = await fetch((origin === t3 ? t3 : local) + "/api/session", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Wedjat": "1" },
          body: JSON.stringify({ invite }),
        });
        expect(response.status).toBe(200);
        const grant = db
          .query<{ principal: string }, [string]>("SELECT principal FROM grants WHERE digest=?")
          .get(Bun.SHA256.hash(invite!, "hex"));
        expect(JSON.parse(grant!.principal)).toMatchObject({ author, roles });
      }
    } finally {
      db.close();
    }
  } finally {
    if (existsSync(join(dir, "owner.json"))) run({}, 'await (await wedjat.open("links")).stop()');
    rmSync(home, { recursive: true, force: true });
  }
}, 30000);
