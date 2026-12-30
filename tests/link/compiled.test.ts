import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { Authority } from "../../src/core";
import type { FeedbackPage, Snapshot } from "../../src/contracts";
import type { PeerAnswer, PeerOffer } from "../../src/peer/types";

const executable = resolve("dist/wedjat");

// Each invocation ends before the next starts. Signals travel only in private
// pipes, never command arguments, error diagnostics or test snapshots.
function run<T = unknown>(home: string, source: string, data: unknown = null): T {
  const script = "const data=JSON.parse(" + JSON.stringify(JSON.stringify(data)) + ");\n" + source;
  const result = Bun.spawnSync([executable, "run"], {
    cwd: home,
    env: { HOME: home, PATH: "", WEDJAT_HOME: home, WEDJAT_PEER_LOOPBACK: "1" },
    stdin: Buffer.from(script),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 45_000,
  });
  if (!result.success) {
    let code = "runner failed";
    try {
      const error = JSON.parse(result.stderr.toString());
      if (/^[A-Za-z_]{1,60}$/.test(error.code)) code = error.code;
    } catch {
      /* Discard unstructured diagnostics. */
    }
    throw new Error(code);
  }
  try {
    return JSON.parse(result.stdout.toString() || "null");
  } catch {
    throw new Error("Invalid runner result");
  }
}

test("compiled runners preserve two scoped producer sessions, reconnect and deliver feedback", () => {
  const home = mkdtempSync(join(tmpdir(), "wedjat-link-"));
  const review = join(home, "reviews", "demo");
  const owner = <T = unknown>(script: string, data?: unknown) =>
    run<T>(home, "const r=await wedjat.open('demo');" + script, data);
  const producer = <T = unknown>(id: string, script: string) =>
    run<T>(home, "const p=await wedjat.peers.open(data);" + script, id);
  const peers = new Set<string>();
  function connect(offer: PeerOffer) {
    peers.add(offer.peerId);
    const answer = run<PeerAnswer>(home, "return wedjat.peers.accept(data)", offer);
    owner("await r.peers.connect(data)", answer);
    expect(producer(offer.peerId, "await p.ready(); return (await p.status()).state")).toBe(
      "ready",
    );
    return offer.peerId;
  }
  const bytes = randomBytes(256 * 1024 + 15);
  writeFileSync(join(home, "input.png"), bytes);
  mkdirSync(join(home, "preview"));
  writeFileSync(
    join(home, "preview", "index.html"),
    '<link rel="stylesheet" href="style.css"><p>Review</p>',
  );
  writeFileSync(join(home, "preview", "style.css"), "p{color:orange}");
  try {
    run(home, "await wedjat.create({id:'demo', title:'Demo'})");
    expect(() => owner("return r.peers.invite({author:'A',itemIds:[]})")).toThrow();
    expect(() =>
      owner("return r.peers.invite({author:'A',itemIds:['a'], roles:['admin']})"),
    ).toThrow();
    expect(() => run(home, "return wedjat.peers.open('../demo')")).toThrow();
    const invite = (itemId: string) =>
      connect(
        owner<PeerOffer>("return r.peers.invite({author:'Same name',itemIds:[data]})", itemId),
      );
    const a = invite("a"),
      b = invite("b");
    const publish = (id: string) =>
      "await p.publish({id:'" +
      id +
      "',kind:'proposal',title:'Example',variants:[{id:'one',title:'One',artifacts:['input.png']}]})";
    producer(a, publish("a"));
    const snapshot = producer<Snapshot>(a, "return p.inspect()");
    expect(snapshot.principal.roles).toEqual(["view", "publish"]);
    expect(snapshot.principal.itemIds).toEqual(["a"]);
    expect(snapshot.items[0].variants[0].artifacts[0].mime).toBe("image/png");
    expect(producer(b, "return (await p.inspect()).items.length")).toBe(0);
    expect(() => producer(b, "return p.history('a')")).toThrow();
    const asset = snapshot.items[0].variants[0].artifacts[0];
    expect(() => producer(b, "await p.download('" + asset.id + "','hidden.png')")).toThrow();
    expect(existsSync(join(home, "hidden.png"))).toBe(false);
    producer(a, "await p.download('" + asset.id + "','output.png')");
    expect(readFileSync(join(home, "output.png")).equals(bytes)).toBe(true);
    producer(a, "const html=await p.upload('preview'); await p.download(html.id,'preview.html')");
    expect(readFileSync(join(home, "preview.html"), "utf8")).toContain("color:orange");
    expect(() => producer(a, publish("b"))).toThrow();
    expect(statSync(join(home, "peers", a, "daemon.json")).mode & 0o077).toBe(0);
    expect(statSync(join(review, "peer-grants.json")).mode & 0o077).toBe(0);
    owner("await r.stop()");

    // Deliberately submit while the peer is away, with no second owner running.
    const authority = new Authority(review);
    try {
      const reviewer = authority.issue({ author: "Reviewer", roles: ["view", "feedback"] });
      const ref = { itemId: "a", revision: 1, version: 1 };
      authority.execute(reviewer, {
        op: "saveDraft",
        draft: { ...ref, version: 0, request: { text: "Try another", count: 1 } },
      });
      authority.execute(reviewer, { op: "submit", entries: [ref], retryKey: "one" });
      const { version } = authority.execute(reviewer, { op: "snapshot" }).drafts[0];
      authority.execute(reviewer, { op: "saveDraft", draft: { ...ref, version, note: "private" } });
    } finally {
      authority.close();
    }

    producer(a, "await p.stop()");
    connect(owner<PeerOffer>("return r.peers.renew(data)", a));
    connect(owner<PeerOffer>("return r.peers.renew(data)", b));
    const after = producer<Snapshot>(a, "return p.inspect()");
    expect(after.principal.author).toBe(snapshot.principal.author);
    expect(after.drafts).toEqual([]);
    expect(producer(b, "return (await p.feedback.read()).submissions.length")).toBe(0);
    const page = producer<FeedbackPage>(a, "return p.feedback.wait({timeout:100})");
    expect(page.submissions.length).toBe(1);
    expect(page.submissions[0].entries[0].requestId).toBeTruthy();
    producer(a, "await p.feedback.ack((await p.feedback.read()).submissions[0].id)");
    expect(
      producer(a, "return (await p.feedback.read({since:" + page.cursor + "})).submissions.length"),
    ).toBe(0);
    expect(producer(a, "return (await p.feedback.read()).submissions[0].acknowledgedBy")).toEqual([
      after.principal.author,
    ]);
    owner("await r.peers.revoke(data)", a);
    expect(() => producer(a, "return p.inspect()")).toThrow();
    expect(() => owner("return r.peers.renew(data)", a)).toThrow();
    producer(b, publish("b"));
    expect(owner("return (await r.inspect()).items.length")).toBe(2);
  } finally {
    for (const id of peers) {
      if (existsSync(join(home, "peers", id, "daemon.json"))) producer(id, "await p.stop()");
    }
    if (existsSync(join(review, "owner.json"))) owner("await r.stop()");
    rmSync(home, { recursive: true, force: true });
  }
}, 120_000);
