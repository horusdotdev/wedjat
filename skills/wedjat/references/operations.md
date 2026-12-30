# Operating a review

## Private handoff

The default `review.url` carries a decision grant. Treat it and every invitation as credentials. Issue a separate invitation per person with a unique, stable author ID. Choose `view` for inspection, `feedback` for comments or requests, and `decide` only for an authorized human decision maker. Set access explicitly because the default is `decide`. An item allow-list excludes later items such as linked fixes. Include the overview ID when the reviewer should see all its directions and give an overall note.

Deliver the invitation only to the intended reviewer. Their private reply is an appropriate place for a requested link. Keep it out of shared threads, producer prompts, command arguments, logs and reports. Forward only the HTTP listener at `review.origin`. Keep the control socket private and the listener on loopback.

### T3 Code

Use the [T3 browser](https://t3.codes/docs/remote-access#browser-on-a-remote-environment) when the thread belongs to the environment running Wedjat. A `T3CODE_THREAD_ID` or explicit T3 context identifies the platform. Check the recipient and thread privacy separately. A phone browser outside T3 resolves `localhost` to the phone.

Set `REVIEW_ID` to the saved review ID. Adapt the author and access. Run this trusted script with private result capture. With `T3CODE_THREAD_ID` set, the helper also selects T3 if `REVIEWER_ORIGIN` is unset.

```sh
REVIEW_ID="$REVIEW_ID" REVIEWER_AUTHOR="design-reader" REVIEWER_ACCESS="feedback" REVIEWER_ORIGIN=t3 \
  "$WEDJAT" run "$SKILL_DIR/scripts/reviewer-link.js"
```

Decode the returned JSON string once and use the URL as the destination of a Markdown link labeled **Open live review** in your private reply. The link must contain `http://localhost:<review-port>/` and the complete `#invite=…` fragment from `review.invite`. Keep the fragment unchanged. Never send the bare origin, a placeholder, a file shortcut or the prototype in place of the link.

On T3 mobile, long-press the link in chat and choose **Open on this device** for native touch scrolling. If the preview tunnel is disabled, use the streamed tab. Do not enable network access or publish a tunnel.

For item restrictions or expiry, use this trusted code in `"$WEDJAT" run` with an exported `REVIEW_ID`. Adapt the scope before issuing the invitation. Start the watcher separately for a custom feedback or decision link.

```js
const review = await wedjat.open(process.env.REVIEW_ID);
const link = new URL(
  await review.invite({
    author: "design-reader",
    access: "feedback",
    expiresAt: Date.now() + 86400000,
    itemIds: ["sharing", "ticket-en-phone"],
  }),
);
link.hostname = "localhost";
return link.href;
```

### T3 feedback notifications

Run the link helper by path in the coordinating T3 thread. It uses the inherited `T3CODE_THREAD_ID` and `T3CODE_CLI_PATH` to watch for submissions, including when you select a different private route. View-only links skip this step. The watcher runs in a detached copy of the pinned executable on the review host. Keep that host running. Outside T3, use the host's own wake-up mechanism or read feedback on the next turn.

For a custom invitation or after resuming a review, run the following command in the original thread. Starting twice reuses the active watcher and its expiry. The review stays bound to that thread across expiry and owner restarts until you explicitly stop the watcher.

```sh
REVIEW_ID="$REVIEW_ID" WEDJAT_WATCH_ACTION=start "$WEDJAT" run "$SKILL_DIR/scripts/watch-feedback.js"
```

Use the same command with `WEDJAT_WATCH_ACTION=status` before handoff. Expect `active: true` and `expiresAt` in Unix milliseconds. The default lifetime is 24 hours. To change it, set `WEDJAT_WATCH_MS` on first start, from 1000 to 604800000 (seven days). Use `WEDJAT_WATCH_ACTION=stop` from the originating thread or a local terminal outside T3 to cancel notifications without closing the review. Stop the watcher when no further submissions are expected, before changing threads or before uninstalling. A stopped owner ends its watch. Start again after a restart or expiry.

The watcher reads submitted pages and sends the originating thread a fixed notice with just the review ID. Keep IDs free of secrets. It skips submissions already acknowledged by the coordinator. It checks thread status without requesting messages, postpones delivery during active turns or pending questions, stops on a settled or archived thread and retries CLI failures with backoff. End the handoff turn so the watcher can notify you. Avoid leaving a T3 question open because T3 can treat incoming messages as answers.

The private notification cursor survives restarts. A CLI timeout can leave delivery uncertain and produce a repeat notice. Always use the coordinator's own processing checkpoint and deduplicate by submission ID. The watcher never acknowledges or dispatches work. If notification setup fails, check the T3 environment and running owner before retrying. Explain any remaining limitation to the reviewer.

### Other private routes

For a different environment, verify a private forward to the reviewer port at its root. Run the same helper with `REVIEWER_ORIGIN` set to the trusted private HTTPS origin. For a reviewer on the owner machine outside T3, use `REVIEWER_ORIGIN=local`. Deliver the full link privately.

If direct private delivery is unavailable, the following example saves the invitation locally. Use it only when the recipient can securely access the file. Otherwise explain which private route is missing.

This example expects exported `REVIEW_ID`, a trusted private HTTPS `REVIEWER_ORIGIN` without a fragment, and a fresh absolute `INVITE_FILE` in a private directory outside the repository. Adapt the author and scope. For same-machine access, omit `REVIEWER_ORIGIN`.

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
  expiresAt: Date.now() + 86400000, itemIds: ["sharing", "ticket-en-phone"]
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

### Verification and revocation

Check access through the actual route using a separate test invitation. Verify media, reconnect and, with test data, submission and receipt. Revoke the test invitation with `await review.revoke(invitationUrl)`. Revoke and replace compromised links. If a route cannot be verified, describe the limitation.

## Delivery and revisions

1. Keep a private cursor per review and recipient. Use `feedback.read({ since, limit: 50 })` on the session or `feedback.wait({ since, timeout: 15000 })` for a bounded wait in milliseconds. An empty page means no submissions were returned. Resume on the next host wake-up.
2. Process each submission in cursor order. Check author, item, revision, optional variant and `entry.changed`. A changed field can be absent after removal. `previousSubmissionId` and `noteOrigin` distinguish history from new instructions. Treat an overview note as general feedback, with no decision or request attached. Interpret a new detail note separately from any carried decision. Check `review.history(itemId)` if evidence changed.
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

Use the original owner machine and data directory (`WEDJAT_HOME`, default `~/.wedjat`). `attach(id)` connects only to a running owner. `open(id)` and `resume(id)` reconnect or restart the owner. Recheck `origin` and refresh forwarding after a restart. Keep the same review ID, author identities and feedback checkpoints. For hosts requiring a supervised foreground process, use `"$WEDJAT" serve "$REVIEW_ID"` for an existing, stopped review. Never start a competing writer.

If a version conflicts with an active owner, use its matching executable. Before any migration, stop the owner when safe with `await review.stop()` and back up the entire private review directory, including evidence. Preserve the original if compatibility is uncertain.
