import { createHash, generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { check, type PeerOffer, type PeerAnswer } from "./types.ts";

export function read<T>(dir: string, name: string): T | undefined {
  try {
    return JSON.parse(readFileSync(join(dir, name), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
}
export function save(dir: string, name: string, data: unknown) {
  const temp = join(dir, randomUUID() + ".tmp");
  writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: "wx", flush: true });
  renameSync(temp, join(dir, name));
}

interface Identity {
  publicKey: string;
  privateKey: string;
}
export function identity(dir: string): Identity {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const old = read<Identity>(dir, "identity.json");
  if (old) return old;
  const keys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  save(dir, "identity.json", keys);
  return keys;
}

function payload(s: PeerOffer | PeerAnswer) {
  return Buffer.from(
    JSON.stringify([
      "wedjat-peer",
      s.version,
      s.type,
      s.reviewId,
      s.peerId,
      s.generation,
      s.expiresAt,
      s.publicKey,
      s.sdp,
      s.type === "offer" ? s.nonce : s.offerHash,
    ]),
  );
}
export function digest(data: Buffer) {
  return createHash("sha256").update(data).digest("hex");
}
export function offerHash(s: PeerOffer) {
  return digest(payload(s));
}
export function signed<T extends PeerOffer | PeerAnswer>(key: Identity, s: T): T {
  return { ...s, signature: sign(null, payload(s), key.privateKey).toString("base64url") };
}
export function validate(s: PeerOffer | PeerAnswer, type: "offer" | "answer", pinned?: string) {
  check(
    s &&
      s.version === 1 &&
      s.type === type &&
      typeof s.reviewId === "string" &&
      typeof s.peerId === "string" &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(s.peerId) &&
      (s.type === "offer"
        ? typeof s.nonce === "string" && s.nonce.length === 36
        : typeof s.offerHash === "string" && /^[a-f0-9]{64}$/.test(s.offerHash)) &&
      Number.isSafeInteger(s.generation) &&
      s.generation > 0 &&
      Number.isSafeInteger(s.expiresAt) &&
      typeof s.publicKey === "string" &&
      s.publicKey.length < 256 &&
      typeof s.signature === "string" &&
      s.signature.length < 128 &&
      typeof s.sdp === "string" &&
      s.sdp.length < 65536 &&
      s.sdp.includes("a=fingerprint:") &&
      s.sdp.includes("a=end-of-candidates") &&
      s.sdp.match(/^m=/gm)?.length === 1 &&
      /^m=application /m.test(s.sdp),
    "INVALID_SIGNAL",
  );
  check(!pinned || pinned === s.publicKey, "PEER_IDENTITY_CHANGED");
  let valid = false;
  try {
    valid = verify(null, payload(s), s.publicKey, Buffer.from(s.signature, "base64url"));
  } catch {
    /* Invalid public keys and malformed signatures are untrusted input. */
  }
  check(valid, "INVALID_SIGNATURE");
  check(s.expiresAt > Date.now(), "INVITE_EXPIRED");
}
