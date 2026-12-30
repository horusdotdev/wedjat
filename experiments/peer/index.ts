// Standalone non-trickle ICE probe. Only public keys and encrypted signals leave state/.
import { RTCPeerConnection, type RTCDataChannel } from "werift";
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

  const pc = new RTCPeerConnection({
    iceServers: [],
    iceUseDefaultStunServer: false,
    iceAdditionalHostAddresses: process.env.PROBE_LOOPBACK ? ["127.0.0.1"] : [],
    certificateScope: "standard",
  });
  const finish = (text: string) => {
    save("result", text);
    process.exit(text.startsWith("verified") ? 0 : 1);
  };
  setTimeout(() => finish("timeout: " + pc.connectionState), 180000);
  pc.connectionStateChange.subscribe((state) => {
    if (state === "failed") finish("ICE or DTLS failed");
  });
  function bind(dc: RTCDataChannel) {
    const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const bytes = randomBytes(16000);
    let received = false,
      acknowledged = false;
    function send() {
      dc.send(bytes);
    }
    if (dc.readyState === "open") send();
    else dc.onopen = send;
    dc.onMessage.subscribe((m) => {
      if (typeof m === "string") {
        if (m !== hash(bytes)) finish("invalid digest");
        acknowledged = true;
      } else {
        if (m.length !== 16000) finish("invalid length");
        dc.send(hash(m));
        received = true;
      }
      if (received && acknowledged) setTimeout(() => finish("verified 16000 bytes each way"), 1000);
    });
  }
  if (arg === "offer") {
    bind(pc.createDataChannel("probe"));
    await pc.setLocalDescription(await pc.createOffer());
    save(
      "signal",
      await seal({ description: pc.localDescription, reply: await key() }, load("input")),
    );
    while (!existsSync("state/remote")) await Bun.sleep(50);
    await pc.setRemoteDescription(await open(load("remote")));
  } else {
    const { description, reply } = await open(load("input"));
    pc.onDataChannel.subscribe(bind);
    await pc.setRemoteDescription(description);
    await pc.setLocalDescription(await pc.createAnswer());
    save("signal", await seal(pc.localDescription, reply));
  }
}
run().catch(() => {
  save("result", "probe failed");
  process.exit(1);
});
