# Remote producers

Use the same Wedjat version on both machines. The coordinator opens an existing review and gives each producer a separate invitation for specific item IDs. The producer runs trusted local scripts and keeps a detached peer process alive between runs. The reviewer URL is separate. Only the reviewer HTTP listener should be forwarded.

## Pair once

Offers and answers contain private network details and short-lived connection credentials. Transfer the complete JSON files through a confidential, authenticated route to the intended participant. Keep them out of terminal output, chat, source control, logs and command arguments. If the orchestrator only supports visible messages, use a private file transfer. Never send evidence bytes or the review's data directory through signaling.

On **each** machine, create a fresh private directory and keep the same shell for this exchange.

```sh
umask 077
export SIGNAL_DIR="$(mktemp -d)"
```

**Coordinator** — Set `REVIEW_ID` to an existing review ID. This example delegates the item `welcome`, which may already exist or be created later. Replace the ID and producer label for your assignment.

```sh
wedjat run > "$SIGNAL_DIR/offer.json" <<'JS'
const r = await wedjat.open(process.env.REVIEW_ID)
return r.peers.invite({author: 'Design team', itemIds: ['welcome']})
JS
```

Transfer `offer.json` into the producer's private directory. The default offer lasts two minutes. Set `ttlMs` for a different lifetime up to one day. The separate producer grant defaults to 24 hours. Set `expiresAt` to a future Unix timestamp in milliseconds to change it. Access stops at grant expiry even on an open channel.

**Producer** — Accept the offer and immediately return the answer file through the same route. Do this before waiting for readiness. The producer's connection attempt has a 30-second timeout, so automate the return trip if necessary.

```sh
wedjat run > "$SIGNAL_DIR/answer.json" <<'JS'
const offer = await Bun.file(process.env.SIGNAL_DIR + '/offer.json').json()
return wedjat.peers.accept(offer)
JS
```

**Coordinator** — Save the received file as `answer.json` in the coordinator's private directory and connect.

```sh
wedjat run <<'JS'
const r = await wedjat.open(process.env.REVIEW_ID)
const answer = await Bun.file(process.env.SIGNAL_DIR + '/answer.json').json()
await r.peers.connect(answer)
return r.peers.status()
JS
```

Both sides should retain the non-secret `peerId` for the assignment. Export it as `PEER_ID` for the examples below. The producer can also read it from the offer with `wedjat run` by returning only `offer.peerId`. Remove both signal files on each side after use. A ready channel confirms the connection. An answer alone only confirms that the producer started pairing.

## Publish and receive feedback

Run these examples on the producer's machine. Paths are relative to the script runner's working directory. Supply a regular file, a dedicated static export directory containing `index.html`, or a previously uploaded asset. Directory packaging happens locally. Inspect the export before publishing and exclude unrelated files.

```sh
wedjat run <<'JS'
const p = await wedjat.peers.open(process.env.PEER_ID)
await p.ready()
const {items} = await p.inspect()
const current = items.find(item => item.id === 'welcome')
return p.publish({
  id: 'welcome',
  title: current?.title ?? 'Welcome',
  kind: current?.kind ?? 'proposal',
  parent: current?.revision,
  variants: [{id: 'blue', title: 'Blue', artifacts: ['./welcome.png']}]
})
JS
```

Each invitation creates a distinct producer identity, even when two labels match. A coordinator reserving a pending variant can leave its producer unset. Publish only your own variants. If another producer publishes first, inspect the new revision and reconcile before retrying. Omitted siblings are preserved. Use `p.history('welcome')` to inspect prior revisions.

Use `await p.upload('./welcome.png')` to stage a file separately. Use `await p.download(asset.id, './copy.png')` with a **new** destination to fetch a permitted asset. A producer can read its own staged bytes and evidence published on its allowed items. The transport verifies chunks and limits each transfer to 1 GiB. If interrupted, reconnect and retry the unchanged file before starting a different transfer in that direction.

```sh
wedjat run <<'JS'
const p = await wedjat.peers.open(process.env.PEER_ID)
return p.feedback.wait({since: Number(process.env.CURSOR ?? 0), timeout: 30000})
JS
```

For an immediate page use `p.feedback.read({since, limit})`. Save each relevant entry durably, deduplicate by submission and request ID, then call `await p.feedback.ack(submission.id)` and persist the page's `cursor` for the next read. Acknowledgement records receipt. Rereading an old cursor can return the same submission. Producers receive submitted feedback for their work and cannot access private drafts, grant access, or make decisions.

## Reconnect or revoke

- After either process restarts or an offer expires, the coordinator opens the same review and replaces the invitation call above with `return r.peers.renew(process.env.PEER_ID)`. Repeat the private offer, accept and connect steps with fresh files. Renewing replaces the prior channel and preserves the grant, identity and scope. Used signals cannot be replayed.
- Keep the same private `WEDJAT_HOME` on each machine (default `~/.wedjat`). State includes identity keys, private control socket credentials and staged bytes. Peer state lives under `peers/<peerId>` and owner state under `reviews/<reviewId>`. If a producer loses its identity, revoke the old peer and issue a new invitation. A new identity cannot edit variants owned by the earlier one.
- The coordinator can inspect `await r.peers.status()` or end access with `await r.peers.revoke(peerId)`. Revocation denies further operations and closes the channel. The producer can inspect `await p.status()` or stop its local process with `await p.stop()`. Stopping leaves the grant and local identity in place.
- If pairing fails, check the selected review, machine clocks, offer age, and direct UDP reachability. There is no public signaling service or default relay. To opt in to an authorized STUN or TURN service, set `WEDJAT_ICE_SERVERS_FILE` on the relevant machines before starting the processes. Use an absolute path to a private JSON array of objects with a `urls` string such as `turn:relay.example:3478` and optional `username` and `credential` strings. Restart affected processes and renew. Keep credentials in the protected file. A forwarded reviewer URL does not carry peer traffic.

## Verification

Run `bun test tests/link` after building the executable. The compiled test uses two real WebRTC connections on loopback with isolated state, separate runner processes and a restart. It covers scoped publication, file and directory transfer, feedback delivery and revocation. A second test checks live grant expiry and denied commands. `WEDJAT_PEER_LOOPBACK=1` is for same-machine tests only. These checks do not establish reachability across a particular network or validate a TURN deployment. See [the transport notes](peer.md) for wire types and the separate two-machine probe.
