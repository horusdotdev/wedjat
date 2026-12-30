# Peer integration

Install the single root runtime dependency `werift@0.29.5`. Import from `src/peer/index.ts`.
The host owns one long-lived PeerOwner per review and one PeerClient per peer handle.
Use separate private state directories. Only local control may call owner operations.
All methods except status and constructors return promises.

```ts
import { PeerOwner, PeerClient } from "./src/peer";
const owner = new PeerOwner({
  dir,
  reviewId,
  handle: (credential: string, command: Command) => execute(credential, command),
  receive: (
    credential: string,
    file: { path: string; sha256: string; size: number; mime: string },
  ) => importAsset(credential, file.path, file.mime), // returns Asset
  provide: (credential: string, id: string) => authorizedFilePath(credential, id), // returns string
});
const offer = await owner.invite(credential, 120_000); // ttlMs optional
const client = new PeerClient({ dir: peerDir });
const answer = await client.accept(offer); // return immediately, keep process running
await owner.connect(answer); // waits for authenticated channel
await client.ready();
const snapshot = await client.call({ op: "snapshot" });
const asset = await client.upload(localPath, mime);
await client.download(asset.id, localDestinationPath);
owner.status(); // PeerStatus[]
client.status(); // PeerStatus
const renewal = await owner.renew(offer.peerId); // fresh signaling on restart
await owner.connect(await client.accept(renewal));
await owner.revoke(offer.peerId);
await client.close();
await owner.close();
```

Exports include `PeerOffer`, `PeerAnswer`, `PeerStatus`, `PeerOwnerOptions`, `PeerClientOptions`, `PeerError`.
Callbacks can be synchronous or asynchronous. A third argument to handle, receive and
provide is an AbortSignal. Use a scoped authority credential that remains on the owner.
Check grant validity in all callbacks. The authority controls roles, item filtering,
access to asset IDs, and publication. Revoke the grant in the authority as well as closing
the peer. Never expose the local peer admin operations through an incoming Command.

Treat complete SDP signals as confidential. Convey over an authenticated orchestrator route.
Do not log, commit or paste cleartext signals in chat. No binary artifacts belong in signaling.

`peerId` is a UUID v4 string. `PeerStatus` contains `{peerId: string, reviewId: string,
state: "idle" | "offered" | "connecting" | "ready" | "closed" | "revoked" | "expired" | "failed", error?: string}`.
`PeerOffer` and `PeerAnswer` are JSON serializable and have `peerId` and `reviewId` fields.
See [the wire types](../src/peer/types.ts) for the full definitions.

## Phase 0 experiment

Run `bun install --frozen-lockfile && bun build --compile index.ts --outfile probe && sh loopback.sh`
in `experiments/peer`. The two launcher commands exit after writing encrypted signaling, while
detached workers await retrieval. Each sends independent random bytes, hashes the received
artifact and checks the peer's SHA-256 acknowledgement. For two hosts, in fresh private
directories run `./probe key` on B, `./probe offer "$publicKey"` on A, `./probe answer "$offer"`
on B, then `./probe connect "$answer"` on A. Check `./probe status` on both after a few seconds.
Only the public key and encrypted outputs cross the orchestrator. Remove the private
state directories afterwards. Workers stop on completion or after three minutes.

On 2026-12-30 both Linux x86_64 (TrizumBox) and macOS 26.2 arm64 (TrizumBook Pro)
with Bun 1.5.0 verified 16,000 bytes each way using separately compiled peers,
direct host ICE and T3 messages. No public STUN, TURN or hosted signaling was used.
The answer launcher exited before retrieval. The agent relayed its answer during its
turn, so the exact post-turn retrieval check remains open. Use werift for production.
The experiment's jose package protects probe signaling only.
