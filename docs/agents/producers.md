# Coordinating producers

Read `"$WEDJAT" docs operations` for publication, private handoff and submission handling. The coordinator owns one review, sets the scope and checks the published result. The host assigns work, returns child results and wakes producers. Use the same pinned version on each machine. Check `"$WEDJAT" types` for `review.peers` and `wedjat.peers` before using remote sessions.

## Assign the comparison

Assign producers to detail items only. Give each producer the review ID, item ID, assigned variant ID, target scope, matched scenario and evidence requirements. For a concept overview, collect one working HTML prototype, a short explanation and a `walkthrough` sequence per interactive direction. Ask for stable selectors that demonstrate the same task through real controls and reach a visible outcome. Keep demonstration timers out of the HTML. For static designs, collect a representative still without steps.

Only the coordinator publishes the overview. Attach the steps to its HTML variants, even when reusing the prototype from a detail. Keep steps off detail items. Follow `"$WEDJAT" docs product-concepts` to test each direction in the published review. Verify that it waits for **Play**, shows taps and gestures and yields to reviewer input.

Share only necessary project context. Reserve expected detail variants with `status: "pending", artifacts: []`. Omit `producer` on an unclaimed slot. If work fails, keep the slot visible as `failed`. Leave ready siblings alone.

For a trusted local contributor sharing the same user and data directory, `wedjat.open(id)` gives coordinator access. Use a scoped peer grant when the producer needs narrower authority. Never send the owner directory, reviewer invitation or executable source as a way to connect.

## Exchange signals privately

Use an authenticated, private host channel for complete offer and answer objects. They contain sensitive network and invitation data. Use protected files or private result attachments and pass only references in prompts or summaries. Never print them or paste them into model context. Keep artifact bytes on the peer channel.

1. **Coordinator.** Call `await review.peers.invite({ author, itemIds: [itemId] })` once per producer. Record the peer ID. Deliver the complete offer privately to that producer.
2. **Producer.** Call `await wedjat.peers.accept(offer)` on its machine. Return the complete answer privately to the host before waiting for readiness. The producer's runner can exit now.
3. **Coordinator.** Retrieve the child result through the host even if the child has finished. Check the expected review, peer and generation. Call `await review.peers.connect(answer)` and inspect `await review.peers.status()`. Wake the producer on its original machine. A returned answer alone does not establish a connection.
4. **Producer.** Call `const peer = await wedjat.peers.open(peerId)` and `await peer.ready()`. Inspect the current item and verify the assignment. Publish only the assigned variant with a local path. Return the item ID and resulting revision. Never trust a peer-supplied path as a local destination.
5. **Coordinator.** Check the resulting revision, scope, evidence and siblings with `review.inspect()`. Route submitted requests once by request ID to the intended producer. Each recipient tracks delivery separately. Revoke completed grants with `await review.peers.revoke(peerId)`. The producer can close its local daemon with `await peer.stop()`.

A producer can fill a reserved slot like this after connecting. Adapt the IDs and path to the assignment.

```js
const { items } = await peer.inspect();
const item = items.find((row) => row.id === "ticket-en-phone");
const slot = item?.variants.find((row) => row.id === "ticket");
if (slot?.status !== "pending") throw new Error("Check the current assignment.");
const result = await peer.publish({
  id: item.id,
  kind: item.kind,
  title: item.title,
  parent: item.revision,
  variants: [{ id: slot.id, title: slot.title, status: "ready", artifacts: ["ticket.png"] }],
});
return { itemId: item.id, revision: result.items[0].revision };
```

## Recover

If an offer expires or a connection drops, check the grant and owner first. For an active grant, obtain a fresh offer with `await review.peers.renew(peerId)` and repeat the exchange on the same hosts. Recheck the item before retrying an interrupted upload. Stop after a failed reconnect and report the route problem. Never reuse an expired or revoked invitation.

If direct connectivity is blocked, use only operator-authorized network settings. When available, `WEDJAT_ICE_SERVERS_FILE` points to an absolute private file of configured ICE servers on each host. Keep relay credentials out of signaling. If peer support or private signaling is unavailable, an authorized file transfer can deliver reviewed evidence to the coordinator. Verify it locally and publish from a coordinator-chosen path. State which transfer method worked and which remains unverified.
