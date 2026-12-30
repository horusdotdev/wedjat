import { Hono } from "hono";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Principal } from "../../src/contracts";
import { evidenceResponse } from "../../src/fate/assets";
import { mountBrowser } from "../../src/fate/server";
import { AuthorityError } from "../../src/core/validation";

function fixture(directory?: string) {
  const grants = new Map<string, Principal>([
    ["one", { author: "A", roles: ["view", "feedback"] }],
    ["two", { author: "B", roles: ["view"] }],
    ["local", { author: "Agent", roles: ["view", "publish"] }],
  ]);
  const execute = vi.fn(() => {
    throw new Error("Unreachable command");
  });
  const access = {
    review: { id: "example", title: "Review" },
    authenticate(key: string) {
      const actor = grants.get(key);
      if (!actor) throw new AuthorityError(401, "unauthorized", "Missing grant");
      return actor;
    },
    execute,
    cursor(key: string) {
      this.authenticate(key);
      return 1;
    },
    asset: vi.fn(() => {
      throw new Error("Missing asset");
    }),
  };
  const app = new Hono();
  const notify = mountBrowser(app, access, directory);
  return { app, access, grants, notify };
}

const headers = { "Content-Type": "application/json", "X-Wedjat": "1" };
function exchange(app: Hono, invite?: string, cookie = "") {
  return app.request("/api/session", {
    method: "POST",
    headers: { ...headers, cookie },
    body: JSON.stringify({ invite }),
  });
}
async function authorize(app: Hono, invite: string, prior = "") {
  const response = await exchange(app, invite, prior);
  expect(response.status).toBe(200);
  const { id } = await response.json();
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  return { ...headers, cookie, "X-Wedjat-Session": id };
}

describe("reviewer routes", () => {
  it("requires an intentional, same-origin exchange and refuses producer credentials", async () => {
    const { app } = fixture();
    expect((await exchange(app, "local")).status).toBe(403);
    expect((await exchange(app, "missing")).status).toBe(401);
    const invalid: Record<string, string>[] = [
      { "X-Wedjat": "" },
      { "Sec-Fetch-Site": "cross-site" },
      { "Content-Type": "text/plain" },
    ];
    for (const extra of invalid) {
      const result = await app.request("/api/session", {
        method: "POST",
        headers: { ...headers, ...extra },
        body: '{"invite":"one"}',
      });
      expect(result.status).toBe(403);
    }
    const result = await exchange(app, "one");
    const cookie = result.headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(result.headers.get("referrer-policy")).toBe("no-referrer");
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(Object.keys(await result.json()).sort()).toEqual(["cursor", "id"]);
  });

  it("resumes reloads, rejects stale tabs and isolates separate review directories", async () => {
    const { app } = fixture();
    const first = await authorize(app, "one");
    const reload = await exchange(app, undefined, first.cookie);
    expect((await reload.json()).id).toBe(first["X-Wedjat-Session"]);
    const second = await authorize(app, "two", first.cookie);
    expect((await app.request("/api/fate/live", { headers: first })).status).toBe(401);
    expect(
      (await app.request("/api/fate/live", { headers: { ...first, cookie: second.cookie } }))
        .status,
    ).toBe(401);
    const restarted = fixture();
    expect((await exchange(restarted.app, undefined, second.cookie)).status).toBe(401);
    expect((await exchange(restarted.app, "two", second.cookie)).status).toBe(200);
  });

  it("blocks agent commands even when called with the native protocol", async () => {
    const { app, access } = fixture();
    const auth = await authorize(app, "one");
    for (const op of ["publish", "feedback", "ack", "saveDraft", "submit", "snapshot", "history"]) {
      const operation = ["snapshot", "history"].includes(op)
        ? { kind: "mutation", name: "write", input: { op } }
        : { kind: "query", name: "read", args: { op } };
      const response = await app.request("/api/fate", {
        method: "POST",
        headers: auth,
        body: JSON.stringify({
          version: 4,
          operations: [{ id: "one", select: [], ...operation }],
        }),
      });
      expect((await response.json()).results[0].ok).toBe(false);
    }
    expect(access.execute).not.toHaveBeenCalled();
  });

  it("revokes an open stream without ending the other reviewer session", async () => {
    const { app, grants, notify, access } = fixture();
    const first = await authorize(app, "one");
    const second = await authorize(app, "two");
    const stream = await app.request("/api/fate/live", { headers: first });
    expect(stream.status).toBe(200);
    const reader = stream.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    grants.delete("one");
    notify();
    expect((await reader.read()).done).toBe(true);
    expect((await app.request("/api/assets/id", { headers: first })).status).toBe(401);
    expect(access.asset).not.toHaveBeenCalled();
    expect((await exchange(app, undefined, second.cookie)).status).toBe(200);
  });
});

describe("owner restart", () => {
  function temporaryReview() {
    const directory = mkdtempSync(join(tmpdir(), "wedjat-cache-"));
    const folder = join(directory, "browser-sessions");
    return {
      directory,
      folder,
      files: () => readdirSync(folder),
      cleanup: () => rmSync(directory, { recursive: true, force: true }),
    };
  }

  it("restores the same tab, replaces a switched author and honors live revocation", async ({
    onTestFinished,
  }) => {
    const { directory, folder, files, cleanup } = temporaryReview();
    onTestFinished(cleanup);
    const first = fixture(directory);
    const token = "test-reviewer-invitation";
    first.grants.set(token, { author: "A", roles: ["view"] });
    const auth = await authorize(first.app, token);
    expect(files()).toHaveLength(1);
    const path = join(folder, files()[0]);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    const stored = readFileSync(path, "utf8");
    expect(stored.includes(token)).toBe(false);
    expect(stored.includes(auth.cookie.split("=")[1])).toBe(false);
    const second = fixture(directory);
    second.grants.set(token, { author: "A", roles: ["view"] });
    const reload = await exchange(second.app, undefined, auth.cookie);
    expect((await reload.json()).id).toBe(auth["X-Wedjat-Session"]);
    const replaced = await authorize(second.app, "two", auth.cookie);
    expect(files()).toHaveLength(1);
    const third = fixture(directory);
    third.grants.set(token, { author: "A", roles: ["view"] });
    expect((await exchange(third.app, undefined, auth.cookie)).status).toBe(401);
    const stream = await third.app.request("/api/fate/live", { headers: replaced });
    expect(stream.status).toBe(200);
    const reader = stream.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    third.grants.delete("two");
    third.notify();
    expect((await reader.read()).done).toBe(true);
    expect(files()).toHaveLength(0);
  });

  it.each(["revoked", "modified", "expired offline", "expired online"])(
    "rejects and purges a %s session",
    async (reason) => {
      const { directory, folder, files, cleanup } = temporaryReview();
      vi.useFakeTimers();
      try {
        const owner = fixture(directory);
        owner.grants.set("one", { author: "A", roles: ["view"], expiresAt: Date.now() + 60000 });
        const auth = await authorize(owner.app, "one");
        const path = join(folder, files()[0]);
        if (reason === "modified") {
          const row = JSON.parse(readFileSync(path, "utf8"));
          row.expiresAt += 60000;
          writeFileSync(path, JSON.stringify(row));
        }
        if (reason === "expired offline") vi.setSystemTime(Date.now() + 61000);
        const resumed = fixture(directory);
        if (reason === "revoked") resumed.grants.delete("one");
        if (reason === "expired online") {
          expect((await exchange(resumed.app, undefined, auth.cookie)).status).toBe(200);
          vi.advanceTimersByTime(61000);
        }
        if (reason.startsWith("expired")) expect(files()).toHaveLength(0);
        expect((await resumed.app.request("/api/fate/live", { headers: auth })).status).toBe(401);
        expect((await exchange(resumed.app, undefined, auth.cookie)).status).toBe(401);
        expect(files()).toHaveLength(0);
      } finally {
        vi.useRealTimers();
        cleanup();
      }
    },
  );
});

describe("evidence", () => {
  const file = { mime: "video/mp4", path: "unused", size: 10 };
  const head = (range: string) =>
    evidenceResponse(
      new Request("https://example.test", { method: "HEAD", headers: { range } }),
      file,
    );
  it("supports suffix and open-ended byte ranges and rejects invalid intervals", () => {
    for (const range of ["bytes=7-", "bytes=7-25", "bytes=-3"]) {
      const response = head(range);
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe("bytes 7-9/10");
      expect(response.headers.get("content-length")).toBe("3");
    }
    for (const range of ["bytes=11-", "bytes=3-1", "bytes=-0", "bytes=0-1,4-6", "bytes=-"]) {
      expect(head(range).status).toBe(416);
    }
  });
  it("serves active uploads as attachments under a sandbox policy", () => {
    for (const mime of ["text/html", "image/svg+xml", "text/javascript"]) {
      const response = evidenceResponse(new Request("https://example.test", { method: "HEAD" }), {
        ...file,
        mime,
      });
      expect(response.headers.get("content-disposition")).toContain("attachment");
      expect(response.headers.get("content-security-policy")).toContain(
        "sandbox; default-src 'none'",
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
  });
});
