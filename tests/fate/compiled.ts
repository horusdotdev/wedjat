/** Run directly or build with bun build --compile. Never listens outside loopback. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { Authority } from "../../src/core";
import { mountBrowser } from "../../src/fate/server";
import { initialize, execute, assetUrl, subscribe } from "../../src/fate/browser";

const folder = mkdtempSync(join(tmpdir(), "wedjat-fate-"));
const authority = new Authority(folder, { id: "example", title: "Review" });
const publisher = authority.issue({ author: "agent", roles: ["view", "publish"] });
const invite = authority.issue({ author: "reviewer", roles: ["view", "feedback", "decide"] });
const pixels = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const image = authority.putAsset(publisher, pixels, "image/png");
const active = authority.putAsset(publisher, Buffer.from("<button>Test</button>"), "text/html");
function publish(parent: number) {
  authority.execute(publisher, {
    op: "publish",
    items: [
      {
        id: "hero",
        parent,
        title: "Version " + (parent + 1),
        kind: "proposal",
        variants: [{ id: "one", title: "One", artifacts: [image, active] }],
      },
    ],
  });
}
const app = new Hono();
mountBrowser(app, authority, folder);
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 45,
  fetch: app.fetch,
  development: false,
});

// Minimal browser environment for the production adapter. Keep cookies and fragments out of output.
const originalFetch = globalThis.fetch;
const page = new URL("/#invite=" + invite, server.url);
let cookie = "";
let connected = Promise.withResolvers<void>();
let stream = new AbortController();
let buffered = false;
let loseReceipt = false;
Object.assign(globalThis, {
  location: page,
  history: {
    replaceState: () => {
      page.hash = "";
    },
  },
  async fetch(input: string | URL | Request, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (cookie) headers.set("Cookie", cookie);
    const live = String(input).endsWith("/live");
    if (live && init.method === "GET") {
      const signal = AbortSignal.any([stream.signal, init.signal!]);
      if (buffered)
        return new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      init = { ...init, signal };
    }
    const response = await originalFetch(input, { ...init, headers });
    if (loseReceipt && typeof init.body === "string" && init.body.includes('"retryKey"')) {
      loseReceipt = false;
      await response.arrayBuffer();
      throw new TypeError("Dropped receipt");
    }
    const update = response.headers.get("set-cookie");
    if (update) cookie = update.split(";")[0];
    if (live && init.method === "POST" && response.ok) connected.resolve();
    return response;
  },
});
async function deadline(check: Promise<void>, ms = 2000) {
  const signal = AbortSignal.timeout(ms);
  await Promise.race([
    check,
    new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new Error("Timed out waiting for cursor"))),
    ),
  ]);
}
let stop: (() => void) | undefined;
try {
  publish(0);
  await initialize();
  assert.equal(page.hash, "");
  const snapshot = await execute({ op: "snapshot" });
  assert.equal(snapshot.items[0].revision, 1);
  // A fresh adapter must accept the open tab's first request without an
  // invitation or a second call to initialize().
  const resumed = new Hono();
  const notify = mountBrowser(resumed, authority, folder);
  server.reload({ fetch: resumed.fetch });
  assert.equal((await execute({ op: "snapshot" })).principal.author, snapshot.principal.author);
  const media = await fetch(assetUrl(image.id));
  assert.equal(media.status, 200);
  assert.deepEqual(Buffer.from(await media.arrayBuffer()), pixels);
  const range = await fetch(assetUrl(image.id), { headers: { range: "bytes=2-4" } });
  assert.equal(range.status, 206);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), pixels.subarray(2, 5));
  const attachment = await fetch(assetUrl(active.id));
  assert.match(attachment.headers.get("content-disposition") ?? "", /^attachment/);
  assert.equal(attachment.headers.get("content-type"), "application/octet-stream");
  assert.equal((await originalFetch(assetUrl(image.id))).status, 401);
  const target = { itemId: "hero", revision: 1, version: 0 };
  const annotations = [
    {
      id: "spacing",
      variantId: "one",
      assetId: image.id,
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.5,
      text: "Reduce the gap",
      offset: 5,
    },
  ];
  const draft = await execute({
    op: "saveDraft",
    draft: { ...target, note: "Check spacing.", annotations },
  });
  assert.deepEqual(draft.annotations, annotations);
  assert.equal(draft.version, 1);
  await assert.rejects(execute({ op: "saveDraft", draft: target }), {
    status: 409,
    code: "conflict",
  });
  assert.equal((await execute({ op: "snapshot" })).drafts[0].note, draft.note);
  const submit = {
    op: "submit" as const,
    retryKey: "example",
    entries: [{ ...target, version: draft.version }],
  };
  loseReceipt = true;
  await assert.rejects(execute(submit), /Dropped receipt/);
  const committed = authority.execute(publisher, { op: "feedback" }).submissions;
  assert.equal(committed.length, 1);
  assert.deepEqual(committed[0].entries[0].annotations, annotations);
  assert.deepEqual(await execute(submit), committed[0]);
  assert.deepEqual((await execute({ op: "snapshot" })).drafts[0].annotations, annotations);
  assert.equal(authority.execute(publisher, { op: "feedback" }).submissions.length, 1);
  await execute({ op: "snapshot" });
  let changed = Promise.withResolvers<void>();
  stop = subscribe(() => changed.resolve());
  await deadline(connected.promise);
  publish(1);
  notify();
  await deadline(changed.promise);
  assert.equal((await execute({ op: "history", itemId: "hero" })).length, 2);
  assert.equal((await execute({ op: "snapshot" })).items[0].revision, 2);
  changed = Promise.withResolvers();
  connected = Promise.withResolvers();
  stream.abort();
  stream = new AbortController();
  publish(2);
  // No notification. Re-registration must fetch the current cursor before the next poll.
  await deadline(connected.promise, 4500);
  await deadline(changed.promise, 1000);
  assert.equal((await execute({ op: "snapshot" })).items[0].revision, 3);
  stop();
  buffered = true;
  changed = Promise.withResolvers();
  stop = subscribe(() => changed.resolve());
  await Bun.sleep(100);
  publish(3);
  await deadline(changed.promise, 6500);
  assert.equal((await execute({ op: "snapshot" })).items[0].revision, 4);
  stop();
  const items = Array.from({ length: 202 }, (_, index) => ({
    id: "bulk-" + index,
    title: "Screen " + index,
    kind: "proposal" as const,
    variants: [{ id: "one", title: "One", artifacts: [image] }],
  }));
  authority.execute(publisher, { op: "publish", items });
  const drafts = await Promise.all(
    items.map(({ id }, index) =>
      execute({
        op: "saveDraft",
        draft: { itemId: id, revision: 1, version: 0, decision: index < 101 ? "approve" : "defer" },
      }),
    ),
  );
  assert.equal(drafts.filter((draft) => draft.dirty).length, 202);
  // Several simultaneous full-size saves exceed Fate's batch limit. Each is
  // independently valid even when JSON escaping expands a UTF-16 code unit.
  const large = {
    note: "漢".repeat(65536),
    request: { count: 1, text: "あ".repeat(65536) },
    annotations: Array.from({ length: 64 }, (_, i) => ({
      ...annotations[0],
      id: String(i),
      text: "漢\u0001\u0002\u0003".repeat(500),
      screen: "文".repeat(256),
      offset: 65536,
    })),
  };
  assert.ok(Buffer.byteLength(JSON.stringify(large)) > 1024 ** 2);
  const saved = await Promise.all(
    drafts
      .slice(0, 9)
      .map(({ itemId, version, revision }) =>
        execute({ op: "saveDraft", draft: { itemId, version, revision, ...large } }),
      ),
  );
  for (const result of saved) {
    assert.equal(result.version, 2);
    assert.deepEqual(result.annotations, large.annotations);
  }
  authority.revoke(invite);
  notify();
  await assert.rejects(execute({ op: "snapshot" }), { status: 401 });
  assert.equal((await fetch(assetUrl(image.id))).status, 401);
  console.log(
    "Passed reviewer session, media, conflict, receipt retry, SSE, reconnect, polling and revocation.",
  );
} finally {
  stop?.();
  globalThis.fetch = originalFetch;
  await server.stop(true);
  authority.close();
  rmSync(folder, { recursive: true, force: true });
}
