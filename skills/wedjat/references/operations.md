# Operating a review

## Private handoff

The default `review.url` carries a decision grant. Treat it and every invitation as credentials. Issue a separate invitation per person with a unique, stable author ID. Choose `view` for inspection, `feedback` for comments or requests, and `decide` only for an authorized human decision maker. Set access explicitly because the default is `decide`. An item allow-list excludes later items such as linked fixes.

Use a verified private route that forwards the reviewer's HTTP port at its root. Keep the fragment intact when replacing the origin. Never forward the control socket. Do not print URLs into logs, tool results, shared replies or producer prompts. Use a host's private delivery mechanism for the intended recipient. If unavailable, store the link locally in a private location and tell the user where to open it.

This example expects exported `REVIEW_ID`, a trusted `REVIEWER_ORIGIN` without a fragment, and a fresh absolute `INVITE_FILE` in a private directory outside the repository. Adapt the author and scope. For same-machine access, omit `REVIEWER_ORIGIN`.

```sh
"$WEDJAT" run <<'JS'
const { writeFile } = await import("node:fs/promises")
const review = await wedjat.open(process.env.REVIEW_ID)
const route = new URL(process.env.REVIEWER_ORIGIN || review.origin)
const file = process.env.INVITE_FILE
if (!file?.startsWith("/") || route.pathname !== "/" || route.search || route.hash ||
    route.username || route.password ||
    (route.origin !== review.origin && route.protocol !== "https:")) {
  throw new Error("Check the private route and destination.")
}
const invite = await review.invite({
  author: "design-reader", access: "feedback",
  expiresAt: Date.now() + 86400000, itemIds: ["ticket-en-phone"]
})
try {
  route.hash = new URL(invite).hash
  await writeFile(file, route.href, { flag: "wx", mode: 0o600 })
} catch (error) {
  await review.revoke(invite)
  throw error
}
return { id: review.id, saved: true }
JS
```

Check access through the actual route using a separate test invitation. Verify media, reconnect and, with test data, submission and receipt. Revoke the test invitation with `await review.revoke(invitationUrl)`. Revoke and replace compromised links. If a route cannot be verified, describe the limitation.

## Delivery and revisions

1. Keep a private cursor per review and recipient. Use `feedback.read({ since, limit: 50 })` on the session or `feedback.wait({ since, timeout: 15000 })` for a bounded wait in milliseconds. An empty page means no submissions were returned. Resume on the next host wake-up.
2. Process each submission in cursor order. Check author, item, revision, optional variant and `entry.changed`. A changed field can be absent after removal. `previousSubmissionId` and `noteOrigin` distinguish history from new instructions. Interpret a new note separately from any carried decision. Check `review.history(itemId)` if evidence changed.
3. Durably record the submission and any work to dispatch before calling `await review.feedback.ack(submission.id)`. This records receipt only. Deduplicate deliveries by submission ID and alternative requests by `requestId`. Save the returned **page cursor** after the entire page is handled, then read the next page. If interrupted, replay from the previous checkpoint. Acknowledgement does not filter rereads.
4. For a requested variant, preserve its request ID and publish alongside the original. Use the observed revision as `parent` and send only changed variants. Use a new item ID for a different scope or kind. A conflict calls for inspecting the latest evidence and reconciling changes before retrying. Do not resubmit a stale snapshot.

For example, after preparing the requested evidence and checking the submitted request against the current item, the following code adds one alternative. Here `entry` is the submitted entry.

```js
const current = (await review.inspect()).items.find((item) => item.id === entry.itemId);
if (!entry.requestId || !current || entry.revision !== current.revision) {
  throw new Error("Reconcile this request with the current evidence.");
}
await review.publish({
  id: current.id,
  title: current.title,
  kind: current.kind,
  parent: current.revision,
  variants: [
    {
      id: "alt-" + entry.requestId,
      requestId: entry.requestId,
      title: "Ticket with passenger name",
      artifacts: ["named-ticket.png"],
    },
  ],
});
```

## Recovery

Use the original owner machine and data directory (`WEDJAT_HOME`, default `~/.wedjat`). `open(id)` and `resume(id)` reconnect or restart the owner. Recheck `origin` and refresh forwarding after a restart. Keep the same review ID, author identities and feedback checkpoints. For hosts requiring a supervised foreground process, use `"$WEDJAT" serve "$REVIEW_ID"` for an existing, stopped review. Never start a competing writer.

If a version conflicts with an active owner, use its matching executable. Before any migration, stop the owner when safe with `await review.stop()` and back up the entire private review directory, including evidence. Preserve the original if compatibility is uncertain.
