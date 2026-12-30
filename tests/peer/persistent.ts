import { PeerClient, PeerOwner } from "../../src/peer/index.ts";
import { mkdirSync, writeFileSync, readFileSync, copyFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { strict as assert } from "node:assert";
const root = process.argv[2]!;
const options = { loopback: true, timeoutMs: 5000 };
const owner = new PeerOwner({
  ...options,
  dir: join(root, "owner"),
  reviewId: "fixture",
  handle: (credential, cmd) => {
    assert.equal(credential, "fixture-grant");
    return cmd.op;
  },
  receive: (_, file) => {
    copyFileSync(file.path, join(root, "asset"));
    return { id: file.sha256, size: file.size, mime: file.mime };
  },
  provide: () => join(root, "asset"),
});
const client = new PeerClient({ ...options, dir: join(root, "client") });
try {
  const offer = owner.status().length
    ? await owner.renew(owner.status()[0]!.peerId)
    : await owner.invite("fixture-grant");
  const answer = await client.accept(JSON.parse(JSON.stringify(offer)));
  await owner.connect(JSON.parse(JSON.stringify(answer)));
  assert.equal(await client.call({ op: "snapshot" }), "snapshot");
  mkdirSync(join(root, offer.nonce));
  const path = join(root, offer.nonce, "original");
  writeFileSync(path, randomBytes(196609));
  const asset = await client.upload(path);
  await client.download(asset.id, path + ".out");
  assert.deepEqual(readFileSync(path + ".out"), readFileSync(path));
  console.log("verified RPC, upload, download, generation", offer.generation);
} finally {
  await client.close();
  await owner.close();
}
