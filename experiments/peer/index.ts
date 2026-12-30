// Standalone non-trickle ICE probe. Only public keys and encrypted signals leave state/.
import { PeerClient, PeerOwner } from "../../src/peer/index.ts";
import { CompactEncrypt, compactDecrypt, exportJWK, generateKeyPair, importJWK } from "jose";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";

const [mode, arg] = process.argv.slice(2);
const save = (name: string, value: string) =>
  writeFileSync("state/" + name, value, { mode: 0o600 });
const load = (name: string) => readFileSync("state/" + name, "utf8").trim();
const alg = "ECDH-ES";
async function key() {
  const keys = await generateKeyPair(alg, { crv: "P-256", extractable: true });
  save("private", JSON.stringify(await exportJWK(keys.privateKey)));
  return Buffer.from(JSON.stringify(await exportJWK(keys.publicKey))).toString("base64url");
}
async function seal(data: unknown, recipient: string) {
  const pub = await importJWK(JSON.parse(Buffer.from(recipient, "base64url").toString()), alg);
  return new CompactEncrypt(Buffer.from(JSON.stringify(data)))
    .setProtectedHeader({ alg, enc: "A256GCM" })
    .encrypt(pub);
}
async function open(data: string) {
  const priv = await importJWK(JSON.parse(load("private")), alg);
  const { plaintext } = await compactDecrypt(data, priv, {
    keyManagementAlgorithms: [alg],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  return JSON.parse(Buffer.from(plaintext).toString());
}

async function run() {
  if (mode === "key" || mode === "offer") mkdirSync("state", { mode: 0o700 });
  if (mode === "key") return console.log(await key());
  if (mode === "offer" || mode === "answer") {
    save("input", arg);
    const child = spawn(process.execPath, ["worker", mode], { stdio: "ignore", detached: true });
    child.unref();
    for (let i = 0; i < 300; i++) {
      if (existsSync("state/signal")) return console.log(load("signal"));
      if (existsSync("state/result")) break;
      await Bun.sleep(50);
    }
    throw Error("worker failed");
  }
  if (mode === "connect") return save("remote", arg);
  if (mode === "status") return console.log(load("result"));
  if (mode !== "worker") throw Error("unknown mode");

  const size = 524289;
  const options = { dir: "state/peer", loopback: !!process.env.PROBE_LOOPBACK, timeoutMs: 150000 };
  const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const success = "verified " + size + " bytes each way and RPC";
  setTimeout(() => {
    save("result", "timeout");
    process.exit(1);
  }, 180000);
  if (arg === "offer") {
    const credential = randomBytes(32).toString("base64url");
    let uploaded = "";
    const owner = new PeerOwner({
      ...options,
      reviewId: "probe",
      authorize(token) {
        if (token !== credential) throw Error();
      },
      receive(_, file) {
        if (file.size !== size || hash(readFileSync(file.path)) !== file.sha256) throw Error();
        uploaded = file.path;
        return { id: file.sha256, mime: file.mime, size };
      },
      provide(_, id) {
        if (!uploaded || id !== hash(readFileSync(uploaded))) throw Error();
        return uploaded;
      },
      handle(_, cmd) {
        if (cmd.op !== "ack" || !uploaded || cmd.submissionId !== hash(readFileSync(uploaded)))
          throw Error();
        save("result", success);
        setTimeout(() => process.exit(0), 1000);
        return { id: cmd.submissionId };
      },
    });
    const offer = await owner.invite(credential, 170000);
    save("signal", await seal({ offer, reply: await key() }, load("input")));
    while (!existsSync("state/remote")) await Bun.sleep(50);
    await owner.connect(await open(load("remote")));
  } else {
    const client = new PeerClient(options);
    const { offer, reply } = await open(load("input"));
    save("signal", await seal(await client.accept(offer), reply));
    await client.ready();
    const bytes = randomBytes(size);
    writeFileSync("state/source", bytes, { mode: 0o600 });
    const asset = await client.upload("state/source");
    if (asset.id !== hash(bytes)) throw Error();
    await client.download(asset.id, "state/received");
    if (!readFileSync("state/received").equals(bytes)) throw Error();
    const ack = await client.call({ op: "ack", submissionId: asset.id });
    if (ack.id !== asset.id) throw Error();
    save("result", success);
    await client.close();
    process.exit(0);
  }
}
run().catch(() => {
  save("result", "probe failed");
  process.exit(1);
});
