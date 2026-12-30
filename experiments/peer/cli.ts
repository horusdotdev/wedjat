// Run from experiments/peer after building dist/wedjat. All runner input travels
// via stdin. Only public keys, encrypted descriptions and assertions leave here.
import { key, load, open, save, seal } from "./signal";
import { randomBytes, createHash } from "node:crypto";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { Authority } from "../../src/core";

const [mode, arg] = process.argv.slice(2);
const home = resolve("state");
const binary = resolve("../../dist/wedjat");
const review = "const r=await wedjat.open('demo');";
const peer = "const p=await wedjat.peers.open(data);";
function run(source: string, data: unknown = null) {
  const script = "const data=JSON.parse(" + JSON.stringify(JSON.stringify(data)) + ");\n" + source;
  const r = Bun.spawnSync([binary, "run"], {
    cwd: home,
    env: { HOME: home, PATH: "", WEDJAT_HOME: home, WEDJAT_IDLE_MS: "120000" },
    stdin: Buffer.from(script),
    stdout: "pipe",
    stderr: "pipe",
    timeout: 45000,
  });
  if (!r.success) {
    let code = "runner";
    try {
      const c = JSON.parse(r.stderr.toString()).code;
      if (typeof c === "string" && /^[a-zA-Z_]{1,48}$/.test(c)) code = c;
    } catch {}
    throw Error(code);
  }
  return JSON.parse(r.stdout.toString() || "null");
}
function check(value: unknown) {
  if (!value) throw Error("check");
}
function local() {
  const o = run(review + "return r.peers.invite({author:'Local',itemIds:['local']})");
  save("local", o.peerId);
  const a = run("return wedjat.peers.accept(data)", o);
  run(review + "await r.peers.connect(data)", a);
  writeFileSync("state/local.png", randomBytes(65537));
  run(
    peer +
      "await p.publish({id:'local',title:'Local',kind:'proposal',variants:[{id:'one',title:'One',artifacts:['local.png']}]})",
    o.peerId,
  );
}
async function main() {
  if (mode === "key" || mode === "offer") mkdirSync(home, { mode: 0o700 });
  if (mode === "key") return console.log(await key());
  if (mode === "offer" || mode === "renew") {
    if (mode === "offer") {
      run("await wedjat.create({id:'demo',title:'Two producers'})");
      local();
      save("recipient", arg);
    }
    const offer =
      mode === "offer"
        ? run(review + "return r.peers.invite({author:'Remote',itemIds:['remote']})")
        : run(review + "return r.peers.renew(data)", load("remote"));
    save("remote", offer.peerId);
    console.log(await seal({ offer, reply: await key() }, load("recipient")));
    return;
  }
  if (mode === "answer") {
    const { offer, reply } = await open(arg);
    const answer = run("return wedjat.peers.accept(data)", offer);
    save("remote", offer.peerId);
    const encrypted = await seal(answer, reply);
    const worker = spawn(process.execPath, [import.meta.path, "work", String(offer.generation)], {
      stdio: "ignore",
      detached: true,
    });
    worker.unref();
    console.log(encrypted);
    return;
  }
  if (mode === "connect") {
    run(review + "await r.peers.connect(data)", await open(arg));
    console.log("ready");
    return;
  }
  if (mode === "work") {
    const id = load("remote");
    run(peer + "await p.ready()", id);
    const snapshot = run(peer + "return p.inspect()", id);
    check(
      snapshot.principal.itemIds.join() === "remote" &&
        snapshot.items.every((i: { id: string }) => i.id === "remote"),
    );
    const bytes = randomBytes(524289);
    writeFileSync("state/remote.png", bytes);
    const asset = run(peer + "return p.upload('remote.png')", id);
    check(asset.id === createHash("sha256").update(bytes).digest("hex"));
    run(peer + "await p.download('" + asset.id + "','download" + arg + ".png')", id);
    check(bytes.equals(readFileSync("state/download" + arg + ".png")));
    if (snapshot.items.length) {
      const page = run(peer + "return p.feedback.read()", id);
      check(
        page.submissions.length === 1 &&
          page.submissions[0].entries[0].requestId &&
          snapshot.drafts.length === 0,
      );
      run(peer + "await p.feedback.ack((await p.feedback.read()).submissions[0].id)", id);
      check(
        !run(
          peer +
            "return (await p.feedback.read({since:" +
            Number(page.cursor) +
            "})).submissions.length",
          id,
        ),
      );
    }
    run(
      peer +
        "await p.publish({id:'remote',title:'Remote',kind:'proposal',parent:(await p.inspect()).items[0]?.revision,variants:[{id:'one',title:'One',artifacts:['remote.png']}]})",
      id,
    );
    save("result" + arg, "verified upload, download, scope and publish " + arg);
    if (snapshot.items.length) run(peer + "await p.stop()", id);
    return;
  }
  if (mode === "status") {
    console.log(load("result" + arg));
    return;
  }
  if (mode === "check") {
    const s = run(review + "return r.inspect()");
    const remote = s.items.find((i: { id: string }) => i.id === "remote");
    check(
      s.items.length === 2 &&
        remote?.revision === Number(arg) &&
        remote.variants[0].artifacts[0].size === 524289,
    );
    if (Number(arg) > 1) check(s.submissions[0].acknowledgedBy.includes(remote.producer));
    console.log("verified two scoped items, remote revision", arg);
    return;
  }
  if (mode === "restart") {
    run(peer + "await p.stop()", load("local"));
    run(review + "await r.stop()");
    const db = new Authority(resolve(home, "reviews/demo"));
    try {
      const human = db.issue({ author: "Reviewer", roles: ["view", "feedback"] });
      const draft = db.execute(human, {
        op: "saveDraft",
        draft: {
          itemId: "remote",
          version: 0,
          revision: 1,
          request: { text: "One more", count: 1 },
        },
      });
      db.execute(human, { op: "submit", retryKey: "once", entries: [draft] });
    } finally {
      db.close();
    }
    console.log("submitted offline request");
    return;
  }
  if (mode === "stop") {
    for (const n of ["local", "remote"]) {
      if (existsSync("state/" + n) && existsSync("state/peers/" + load(n) + "/daemon.json"))
        run(peer + "await p.stop()", load(n));
    }
    if (existsSync("state/reviews/demo/owner.json")) run(review + "await r.stop()");
    return;
  }
  throw Error("unknown mode");
}
main().catch((e) => {
  const message = /^[A-Za-z_]{1,48}$/.test(e?.message) ? e.message : "probe_failed";
  if (mode === "work") save("result" + arg, message);
  else console.error(message);
  process.exit(1);
});
