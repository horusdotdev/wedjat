import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  openSync,
  writeSync,
  closeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Authority } from "../../src/core";
import { PeerClient, PeerOwner, type PeerClientOptions } from "../../src/peer";
import { digest } from "../../src/peer/state";
import { Stage } from "../../src/peer/transfer";
import type { Asset, Command } from "../../src/contracts";

let root: string, db: Authority, owner: PeerOwner;
const clients: PeerClient[] = [];
const network = { loopback: true, timeoutMs: 2500 };
function start() {
  db = new Authority(
    join(root, "review"),
    existsSync(join(root, "review")) ? undefined : { id: "review", title: "Review" },
  );
  owner = new PeerOwner({
    ...network,
    dir: join(root, "owner"),
    reviewId: "review",
    authorize(token) {
      db.authenticate(token);
    },
    handle: (token, cmd) => db.execute(token, cmd),
    receive: (token, file) => db.putAssetFile(token, file.path, file.mime),
    provide: (token, id) => db.asset(token, id).path,
  });
}
function client(name: string, options: Partial<PeerClientOptions> = {}) {
  const c = new PeerClient({ ...network, dir: join(root, name), ...options });
  clients.push(c);
  return c;
}
function grant(author: string) {
  return db.issue({ author, roles: ["view", "publish"], itemIds: [author] });
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wedjat-peer-"));
  start();
});
afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await owner.close();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

test("signed, single-use, time-bound signals and pinned renewal", async () => {
  const token = grant("one");
  const c = client("one");
  await expect(owner.invite(token, 0)).rejects.toMatchObject({ code: "INVALID_TTL" });
  expect(owner.status()).toHaveLength(0);
  const expired = await owner.invite(token, 5);
  await Bun.sleep(20);
  await expect(c.accept(expired)).rejects.toMatchObject({ code: "INVITE_EXPIRED" });
  expect(owner.status()[0].state).toBe("expired");
  const offer = await owner.renew(expired.peerId);
  expect(JSON.stringify(offer).includes(token)).toBe(false);
  await expect(c.accept({ ...offer, reviewId: "swapped" })).rejects.toMatchObject({
    code: "INVALID_SIGNATURE",
  });
  const answer = await c.accept(offer);
  await expect(c.accept(offer)).rejects.toMatchObject({ code: "INVITE_USED" });
  await expect(owner.connect({ ...answer, sdp: answer.sdp + "\r\n" })).rejects.toMatchObject({
    code: "INVALID_SIGNATURE",
  });
  await owner.connect(answer);
  await expect(owner.connect(answer)).rejects.toMatchObject({ code: "INVITE_USED_OR_UNKNOWN" });
  const next = await owner.renew(offer.peerId);
  await expect(owner.connect(await client("other").accept(next))).rejects.toMatchObject({
    code: "PEER_IDENTITY_CHANGED",
  });
  await owner.connect(await c.accept(next));
  await c.ready();
  expect(c.status().state).toBe("ready");
  expect(JSON.stringify(owner.status()).includes(token)).toBe(false);
});

test("unanswered connection reports an actionable bounded failure", async () => {
  const c = client("one", { timeoutMs: 200 });
  const answer = await c.accept(await owner.invite(grant("one")));
  await expect(c.ready()).rejects.toThrow("TURN");
  expect(c.status().state).toBe("failed");
  // The signed answer is still valid, but the remote sockets are gone.
  await expect(owner.connect(answer)).rejects.toThrow("TURN");
  expect(owner.status()[0].state).toBe("failed");
});

test("two scoped producers, durable variant request, cursor and independent revocation", async () => {
  const one = client("one"),
    two = client("two");
  const grantOne = grant("one"),
    grantTwo = grant("two");
  async function pair(c: PeerClient, token: string) {
    await owner.connect(await c.accept(await owner.invite(token)));
  }
  await Promise.all([pair(one, grantOne), pair(two, grantTwo)]);
  const publish = (c: PeerClient, id: string, asset: Asset, parent?: number) =>
    c.call({
      op: "publish",
      items: [
        {
          id,
          title: id,
          parent,
          kind: "proposal",
          question: "x".repeat(36000),
          variants: [{ id: "v", title: "v", artifacts: [asset] }],
        },
      ],
    });
  const files = await Promise.all(
    [one, two].map(async (c, i) => {
      const source = join(root, "source" + i);
      writeFileSync(source, randomBytes(1024));
      return c.upload(source, "image/png");
    }),
  );
  await Promise.all([publish(one, "one", files[0]), publish(two, "two", files[1])]);
  await expect(publish(one, "two", files[0])).rejects.toMatchObject({ status: 403 });
  await expect(publish(one, "one", files[0])).rejects.toMatchObject({
    status: 409,
    details: { current: { id: "one" } },
  });
  await expect(one.download(files[1].id, join(root, "private"))).rejects.toMatchObject({
    status: 404,
  });
  expect(existsSync(join(root, "private"))).toBe(false);
  await expect(one.call({ op: "eval" } as unknown as Command)).rejects.toMatchObject({
    code: "UNSUPPORTED_COMMAND",
  });
  const human = db.issue({ author: "human", roles: ["view", "feedback"] });
  const draft = db.execute(human, {
    op: "saveDraft",
    draft: { itemId: "two", version: 0, revision: 1, request: { text: "One more", count: 1 } },
  });
  expect((await two.call({ op: "snapshot" })).drafts).toEqual([]);
  const receipt = db.execute(human, { op: "submit", retryKey: "once", entries: [draft] });
  expect((await one.call({ op: "feedback" })).submissions).toEqual([]);
  const [a, b] = [one.status().peerId, two.status().peerId];
  await owner.revoke(a);
  await expect(one.call({ op: "snapshot" })).rejects.toThrow();
  await publish(two, "two", files[1], 1);
  await owner.close();
  db.close();
  start();
  await expect(owner.renew(a)).rejects.toMatchObject({ code: "PEER_REVOKED" });
  await owner.connect(await two.accept(await owner.renew(b)));
  const page = await two.call({ op: "feedback" });
  expect(page.submissions.map((s) => s.entries[0].requestId)).toEqual([
    receipt.entries[0].requestId,
  ]);
  expect(receipt.entries[0].requestId).toBeTruthy();
  await two.call({ op: "ack", submissionId: receipt.id });
  expect((await two.call({ op: "feedback", since: page.cursor })).submissions).toEqual([]);
  db.revoke(grantTwo);
  await expect(two.call({ op: "snapshot" })).rejects.toMatchObject({ status: 401 });
}, 15000);

test("resumes a large upload and download after both processes restart", async () => {
  const path = join(root, "in"),
    destination = join(root, "out");
  const bytes = randomBytes(2 * 1024 * 1024 + 777);
  writeFileSync(path, bytes);
  let stop: "upload" | "download" | undefined = "upload";
  const progress: number[] = [];
  let c: PeerClient;
  const onProgress: PeerClientOptions["onProgress"] = (direction, offset) => {
    progress.push(offset);
    if (stop === direction && offset >= 262144) void c.close();
  };
  async function restart(peerId: string) {
    await owner.close();
    db.close();
    start();
    c = client("one", { onProgress });
    await owner.connect(await c.accept(await owner.renew(peerId)));
    progress.length = 0;
  }
  c = client("one", { onProgress });
  const offer = await owner.invite(grant("one"));
  await owner.connect(await c.accept(offer));
  await expect(c.upload(path, "image/png")).rejects.toThrow();
  expect(progress.at(-1)).toBe(262144);
  // Corrupt the third acknowledged block. On restart only the first two survive.
  const fd = openSync(join(root, "owner", offer.peerId, "partial"), "r+");
  writeSync(fd, Buffer.of(bytes[131072] ^ 255), 0, 1, 131072);
  closeSync(fd);
  stop = "download";
  await restart(offer.peerId);
  const asset = await c.upload(path, "image/png");
  expect(progress[0]).toBe(131072);
  expect(asset.id).toBe(digest(bytes));
  await expect(c.download(asset.id, destination)).rejects.toThrow();
  expect(existsSync(destination)).toBe(false);
  stop = undefined;
  await restart(offer.peerId);
  await c.download(asset.id, destination);
  expect(progress[0]).toBe(262144);
  expect(digest(readFileSync(destination))).toBe(asset.id);
  await expect(c.download(asset.id, destination)).rejects.toThrow();
}, 20000);

test("rejects malformed, oversized and mismatched chunks and resets a bad final digest", async () => {
  const bytes = Buffer.from("data");
  const meta = { sha256: digest(Buffer.from("else")), size: 4, mime: "image/png" };
  const dir = join(root, "stage");
  expect(() => new Stage(dir, meta, 3)).toThrow();
  expect(() => new Stage(dir, { ...meta, sha256: "../bad" })).toThrow();
  const stage = new Stage(dir, meta);
  expect(() => stage.append(0, "bad", bytes)).toThrow();
  expect(() => stage.append(1, digest(bytes), bytes)).toThrow();
  stage.append(0, digest(bytes), bytes);
  await expect(stage.verify(new AbortController().signal)).rejects.toMatchObject({
    code: "DIGEST_MISMATCH",
  });
  expect(new Stage(dir, meta).offset).toBe(0);
});
