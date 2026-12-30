import { CompactEncrypt, compactDecrypt, exportJWK, generateKeyPair, importJWK } from "jose";
import { readFileSync, writeFileSync } from "node:fs";
export const save = (name: string, value: string) =>
  writeFileSync("state/" + name, value, { mode: 0o600 });
export const load = (name: string) => readFileSync("state/" + name, "utf8").trim();
const alg = "ECDH-ES";
export async function key() {
  const keys = await generateKeyPair(alg, { crv: "P-256", extractable: true });
  save("private", JSON.stringify(await exportJWK(keys.privateKey)));
  return Buffer.from(JSON.stringify(await exportJWK(keys.publicKey))).toString("base64url");
}
export async function seal(data: unknown, recipient: string) {
  const pub = await importJWK(JSON.parse(Buffer.from(recipient, "base64url").toString()), alg);
  return new CompactEncrypt(Buffer.from(JSON.stringify(data)))
    .setProtectedHeader({ alg, enc: "A256GCM" })
    .encrypt(pub);
}
export async function open(data: string) {
  const priv = await importJWK(JSON.parse(load("private")), alg);
  const { plaintext } = await compactDecrypt(data, priv, {
    keyManagementAlgorithms: [alg],
    contentEncryptionAlgorithms: ["A256GCM"],
  });
  return JSON.parse(Buffer.from(plaintext).toString());
}
