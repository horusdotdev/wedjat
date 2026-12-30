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
  authorize(token) {
    authority.authenticate(token);
  },
  handle: (token, command) => authority.execute(token, command),
  receive: (token, file) => authority.putAssetFile(token, file.path, file.mime),
  provide: (token, id) => authority.asset(token, id).path,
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

## Lifecycle and limits

Use the [owner adapter](../src/link/owner.ts) and [daemon](../src/link/daemon.ts) from
the runner. The daemon owns the connection after an individual script exits. Give
each process a private, locked state directory. Keep these directories out of source
control and logs. They hold Ed25519 private keys, pinned identities and, on the owner,
scoped authority tokens. New directories use mode 0700 and state files use 0600.

The first exchange trusts the orchestrator to deliver the intended recipient's
answer. A signature binds each complete SDP, review, peer, generation and expiry.
The answer also binds the offer digest. The owner consumes the invitation before
connecting. After pairing, a different identity cannot take over on renewal.
WebRTC verifies the DTLS certificate against the SDP fingerprint. An invitation
defaults to two minutes, distinct from the actual authority grant lifetime.
Signaling is non-trickle. Wait for `ready` before assuming delivery. Connection
attempts and individual RPCs default to 30 seconds. On failure check both routes,
renew the offer and exchange a new answer. Configure authorized STUN or TURN
servers locally via `iceServers` or the runner's `WEDJAT_ICE_SERVERS_FILE`.
The transport disables werift's public STUN default. TURN was not exercised.

The channel serializes requests per peer. It bounds logical packets at 8 MiB
and sends frames of at most 16 KiB with buffered-amount backpressure. Files use
64 KiB binary blocks and SHA-256 per block and per file. Retry the same upload
or download after reconnecting. The receiver rescans the saved block digests
and resumes at the first missing or corrupted block. A new file digest replaces
the one staged transfer in that direction. Default file limit is 1 GiB per
transfer, configurable with `maxBytes`. The receiver callback must import the
verified staged file before returning. Download destinations must be new paths
on a filesystem that supports hard links. Paths are selected locally at each end.
Transport never retries mutations. Use domain retry keys, revision checks,
request IDs and feedback cursors to reconcile uncertain outcomes.

## Phase 0 experiment

Install root dependencies with `pnpm install --frozen-lockfile`. Run `bun install --frozen-lockfile && bun build --compile index.ts --outfile probe && sh loopback.sh`
in `experiments/peer`. The two launcher commands exit after writing encrypted signaling, while
detached workers await retrieval. The current probe uploads 524,289 random bytes, downloads them,
compares the result byte for byte and confirms receipt by RPC. For two hosts, in fresh private
directories run `./probe key` on B, `./probe offer "$publicKey"` on A, `./probe answer "$offer"`
on B, then `./probe connect "$answer"` on A. Check `./probe status` on both after a few seconds.
Only the public key and encrypted outputs cross the orchestrator. Remove the private
state directories afterwards. Workers stop on completion or after three minutes.

On 2026-12-30 both Linux x86_64 (TrizumBox) and macOS 26.2 arm64 (TrizumBook Pro)
with Bun 1.5.0 verified 16,000 bytes each way using separately compiled peers,
direct host ICE and T3 messages. No public STUN, TURN or hosted signaling was used.
The original probe is at commit `22b299d`. The current probe uses the production
transport. Only these experiments depend on jose to encrypt the signaling envelopes.

## Production checks

Run `bun test tests/peer tests/link/owner.test.ts` from the root. This includes a
compiled executable launched twice with an empty PATH, the real review authority,
two scoped producers, rejected expired and replayed invitations, independent
revocation, a closed direct route, restart, delivery by cursor, and interrupted
uploads and downloads. The 2 MiB + 777 byte fixture corrupts the third acknowledged
block and verifies resumption from the end of the second.

To reproduce the two-host executable check, build with `pnpm run build` on both
hosts and install the isolated dependencies as above. In fresh private checkouts,
run these commands from `experiments/peer`. Exchange only the public key and
encrypted JWE strings through the authenticated orchestrator. Extract each string
programmatically and avoid shell history. Keep plaintext signaling in private pipes.

1. On B run `bun cli.ts key`. On A run `bun cli.ts offer "$publicKey"`. A starts the
   review and publishes a local item through a separate scoped producer daemon.
2. On B run `bun cli.ts answer "$offer"`. The command exits with the encrypted
   answer, leaving a detached worker. On A run `bun cli.ts connect "$answer"` within
   30 seconds. After publication check `bun cli.ts status 1` on B and `bun cli.ts check 1` on A.
3. On A run `bun cli.ts restart` to stop the session and submit a variant request
   through the authority. Run `bun cli.ts renew`, exchange the new encrypted offer
   and answer as above, and check generation 2 on both hosts. The worker must read
   and acknowledge the request, verify the next cursor and publish a new revision.
4. Run `bun cli.ts stop` on both hosts and remove the test directories.

### Recorded results on 2026-12-30

- Built commit `94b45e1` with Vite+ and Bun 1.5.0 on Linux x86_64 and macOS 26.2
  arm64. Two distinct scoped daemon processes published to one Linux review,
  one local and one on the Mac. The Mac verified a 524,289-byte round trip and
  saw only its own item. The owner confirmed both items.
- Stopped the owner, submitted a request through the persisted review authority
  and restarted. The answering agent finished its turn before the coordinator
  retrieved the encrypted answer from T3 activity. A detached worker opened the
  peer handle from independent CLI invocations, read the request, acknowledged
  it, checked that the next page was empty and published revision 2. The owner
  confirmed revision 2 and the intended producer's acknowledgement. Only encrypted
  signaling and public keys crossed the agent route.
- The standalone CLI test at `94b45e1` initially used a stale draft version after
  submitting a one-shot request. Reading the current version fixed that test
  upstream. On `work/peer` with `d856941` integrated, the production build,
  typecheck and all eight tests in `tests/peer` and `tests/link` passed on Linux
  (90 assertions).
- Separately, both hosts verified SHA-256 for an independent 65,536-byte random
  fixture uploaded by the other host to a temporary draft release in the private
  repository. The draft was removed unpublished. This checks access for the
  two authenticated hosts. It does not test distribution of a release binary.

### Simultaneous remote producers

At commit `163bae6`, two independent detached producer daemons on one Mac connected
simultaneously to the same compiled Linux owner. The test used private direct
WebRTC connections and encrypted JWE signaling.

1. Both producers published revision 1 of their assigned items. The owner denied
   attempts to read history or publish outside each producer's scope.
2. The owner revoked producer A. A received `PEER_CLOSED`. Producer B remained
   ready and published revision 2.
3. The Linux owner verified one revision for A's item and two for B's item.
   Cleanup was confirmed on both hosts.
