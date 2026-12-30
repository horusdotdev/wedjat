// Run each step on its indicated host. Only private files carry signaling data.
const { readFile, writeFile } = await import("node:fs/promises");
const { SIGNAL_DIR: dir, STEP: step, REVIEW_ID: reviewId } = process.env;
if (!dir?.startsWith("/") || !reviewId)
  throw new Error("Set an absolute SIGNAL_DIR and REVIEW_ID.");
const itemId = "departure-phone";
const save = (name, data) =>
  writeFile(dir + "/" + name + ".json", JSON.stringify(data), { flag: "wx", mode: 0o600 });
async function load(name) {
  try {
    const signal = JSON.parse(await readFile(dir + "/" + name + ".json", "utf8"));
    if (signal.type === name && signal.reviewId === reviewId && signal.peerId) return signal;
  } catch {
    // JSON parser diagnostics can disclose the signal.
  }
  throw new Error("Check the private signal file and review ID.");
}

// Coordinator. Start with WAIT_FOR_PRODUCER=1 on product-concepts.js.
if (step === "invite") {
  const review = await wedjat.open(reviewId);
  const offer = await review.peers.invite({ author: "Ticket studio", itemIds: [itemId] });
  try {
    await save("offer", offer);
  } catch (error) {
    await review.peers.revoke(offer.peerId);
    throw error;
  }
  return { reviewId, file: "offer.json" };
}

const offer = await load("offer");

// Producer. Return the answer file through the host before waiting for a connection.
if (step === "accept") {
  const answer = await wedjat.peers.accept(offer);
  await save("answer", answer);
  return { reviewId, file: "answer.json" };
}
if (step === "publish" || step === "stop") {
  const peer = await wedjat.peers.open(offer.peerId);
  if (step === "stop") {
    await peer.stop();
    return { stopped: true };
  }
  await peer.ready();
  const snapshot = await peer.inspect();
  const item = snapshot.items.find((candidate) => candidate.id === itemId);
  const slot = item?.variants.find((variant) => variant.id === "ticket");
  if (snapshot.review.id !== reviewId || item?.kind !== "concept" || slot?.status !== "pending") {
    throw new Error("Reconcile the assignment with the current review.");
  }
  const { items } = await peer.publish({
    id: item.id,
    title: item.title,
    kind: item.kind,
    parent: item.revision,
    variants: [
      {
        id: slot.id,
        title: slot.title,
        status: "ready",
        artifacts: ["examples/assets/ticket.png"],
      },
    ],
  });
  return { reviewId, itemId, revision: items[0].revision };
}

// Coordinator. Consume the answer retrieved from the producer's completed task.
const review = await wedjat.open(reviewId);
if (step === "connect") {
  const answer = await load("answer");
  if (answer.peerId !== offer.peerId || answer.generation !== offer.generation) {
    throw new Error("Mismatched producer answer.");
  }
  await review.peers.connect(answer);
  const status = (await review.peers.status()).find((peer) => peer.peerId === offer.peerId);
  return { reviewId, state: status?.state };
}
if (step === "verify") {
  const item = (await review.inspect()).items.find((candidate) => candidate.id === itemId);
  const ready = (id) =>
    item?.variants.some(
      (v) => v.id === id && (v.status ?? "ready") === "ready" && v.artifacts.length,
    );
  if (!ready("ticket") || !ready("trip")) throw new Error("The comparison is incomplete.");
  return { reviewId, itemId, revision: item.revision, complete: true };
}
if (step === "revoke") {
  await review.peers.revoke(offer.peerId);
  return { revoked: true };
}
throw new Error("Set STEP to invite, accept, connect, publish, verify, revoke or stop.");
