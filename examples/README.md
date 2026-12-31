# Code mode examples

Run from the repository root with the compiled executable or set `WEDJAT` to an installed one. These JavaScript files are async function bodies for `wedjat run`. The two PNGs are fictional mockups rendered at twice the target pixel density. No user trial or live product capture is implied.

Use the [setup guide](../docs/agents/setup.md) to prepare the runner from a trusted checkout. Read `"$WEDJAT" docs operations` for publication and private handoff.

## Publish a review

Pick one command. Each creates an independent review and returns its ID and loopback origin. The owner remains available after the script exits.

```sh
WEDJAT="${WEDJAT:-$PWD/dist/wedjat}"
"$WEDJAT" run examples/product-concepts.js
"$WEDJAT" run examples/usability-review.js
"$WEDJAT" run examples/first-use-testing.js
"$WEDJAT" run examples/project-personas.js
```

The [concept review](product-concepts.js) gives each HTML overview direction its own `walkthrough` steps. Both use the [same live controls](assets/walkthrough.html). **Share trip** opens the itinerary, swipes left across the summary and previews Nico’s boarding pass. **Send a ticket** starts with the ticket selected. No message is sent.

Open the [private demo](../docs/development.md#try-a-review). Both directions wait for **Play**. Start **Share trip** and watch the tap and swipe indicators. Try **Pause** and **Resume**, then play the other direction to pause the first. **Replay** starts a direction from scratch.

To take over, swipe right on the ticket summary or tap **Trip details** before the preview opens. Wait to confirm the walkthrough stops, then add a message and preview it manually. Try again with reduced motion enabled. You can send a general note before choosing **Review screens**. The detail screens remain unguided.

The audit asks whether to address an issue. The first-use debrief illustrates how to report a prediction without claiming completion. The persona example asks two independent questions. In the first scenario, Wedjat highlights the suggested option. Open the separate suggestion button to read the rationale.

## Issue a first-use link

Only the coordinator should run [participant.js](participant.js). Choose an existing review and pin the exact item, revision, variant and artifact. The example below uses the [interactive sharing sheet](interactive.js) at revision 1. If needed, create that demo with `"$WEDJAT" run examples/interactive.js` first.

```sh
export REVIEW_ID='replace-with-the-prototype-id'
INVITE_DIR="$(mktemp -d)" || exit 1
export INVITE_DIR
ITEM_ID=share-sheet REVISION=1 VARIANT_ID=picker ARTIFACT_INDEX=0 \
  "$WEDJAT" run examples/participant.js
```

The script writes one private URL to `$INVITE_DIR/trial.txt` and prints only a status. Give the intended participant a neutral task and a tappable link in a private channel. In T3 Code, keep the same port, `/try` path and entire `#token=…` fragment when changing the hostname to `localhost`. Use a fresh directory and invitation for each person. See [trial preparation and debrief](../docs/agents/first-use-testing.md) for clean sessions, expiry and observation limits.

Revoke just this link when the attempt ends. Other participants may still need the same owner.

```sh
"$WEDJAT" run <<'JS'
const review = await wedjat.open(process.env.REVIEW_ID)
const file = Bun.file(process.env.INVITE_DIR + "/trial.txt")
await review.revoke(await file.text())
await file.delete()
JS
```

After all attempts, share the [separate debrief](first-use-testing.js) only with the reviewer. The example contains fictional data. Replace it with sanitized observations.

## Try an interactive prototype

This [publisher](interactive.js) opens just the [sharing sheet](assets/share.html) as a standalone proposal in v0.1.11. Run the following in a private terminal on the review machine, then set `REVIEW_ID` to the returned ID. Save the view-only invitation in a private temporary directory.

```sh
WEDJAT="${WEDJAT:-$PWD/dist/wedjat}"
"$WEDJAT" run examples/interactive.js
export REVIEW_ID='replace-with-the-prototype-id'
INVITE_DIR="$(mktemp -d)" || exit 1
export INVITE_DIR
REVIEWER_ORIGIN=local REVIEWER_AUTHOR=demo REVIEWER_ACCESS=view \
  "$WEDJAT" run skills/wedjat/scripts/reviewer-link.js > "$INVITE_DIR/link.json"
```

Open the URL from `$INVITE_DIR/link.json` privately, omitting the surrounding quotes. The sheet opens on **Trip details**. Type a fictional message, select **Ticket** in Wedjat and check that the sheet shows seat 12B. Switch the prototype to dark mode and return to **Trip details**. The message should survive. Try the product’s two buttons as well. They should show the same information as the Preview options.

Each `wedjat-screen` tag names a reachable state of this sheet. The first is the default. The journey summary has its own review item in the flow example. Only Wedjat supplies the review toolbar and preview theme controls. The prototype declares both themes with `wedjat-theme`, reads `window.wedjat` at startup and listens for `wedjatchange` to update existing elements. See the [authoring guide](../docs/agents/product-concepts.md).

Revoke the invitation and stop the demo when finished.

```sh
"$WEDJAT" run <<'JS'
const review = await wedjat.open(process.env.REVIEW_ID)
const file = Bun.file(process.env.INVITE_DIR + "/link.json")
await review.revoke(await file.json())
await file.delete()
await review.stop()
JS
```

## Collect a decision and show the change

For local testing in a private terminal, use the audit's returned ID as `REVIEW_ID`. Give only the designated decision maker access to the invitation file. The origin alone grants no access. Agents sharing a review should follow [private handoff](../docs/agents/operations.md#private-handoff). Use the [background command](../docs/agents/operations.md#private-handoff) when the host can resume on completion. The [T3 helper](../docs/agents/operations.md#t3-code) provides a fallback. Send the live link directly in the reviewer's private thread.

```sh
export REVIEW_ID='replace-with-the-audit-id'
export DECISION_MAKER='audit-owner'
INVITE_DIR="$(mktemp -d)" || exit 1
export INVITE_DIR
"$WEDJAT" run <<'JS'
const { writeFile } = await import("node:fs/promises")
const review = await wedjat.open(process.env.REVIEW_ID)
const invite = await review.invite({ author: process.env.DECISION_MAKER, access: "decide" })
await writeFile(process.env.INVITE_DIR + "/link.txt", invite, { mode: 0o600, flag: "wx" })
JS
```

Open the URL from `$INVITE_DIR/link.txt` privately. **Send feedback** sends every ready draft in one tap. To send only some drafts, press and hold or right-click **Send feedback**, or use **Choose feedback to send**. Uncheck anything you want to keep private and confirm.

Read a summary without printing notes or acknowledging work. Set `SINCE` to a previously processed page cursor to continue later.

```sh
"$WEDJAT" run examples/feedback.js
```

To **acknowledge delivery**, set `INBOX_DIR` to an absolute, private directory you own outside the repository. This separate example stores up to 50 submissions at a time in `$INBOX_DIR/$REVIEW_ID.sqlite`, acknowledges them and advances a local checkpoint. Reuse the same directory and run again until the returned count is zero. Keep this database private. Dispatch work separately, deduplicating by submission or request ID.

```sh
"$WEDJAT" run examples/receive.js
```

After the designated human submits approval, publish a **new** change once. The example checks the latest submitted decision on the current finding revision. Open the same review to judge the result separately.

```sh
"$WEDJAT" run examples/change.js
```

When this demo is finished, revoke its invitation and stop its owner. The review remains on disk and `wedjat.resume(id)` can reopen it. To stop another demo, use its own ID and omit the revocation of the audit invitation.

```sh
"$WEDJAT" run <<'JS'
const { readFile, unlink } = await import("node:fs/promises")
const review = await wedjat.open(process.env.REVIEW_ID)
const file = process.env.INVITE_DIR + "/link.txt"
await review.revoke(await readFile(file, "utf8"))
await unlink(file)
await review.stop()
JS
```

## Coordinate a remote producer

This transport rehearsal publishes only the journey summary and reserves its second variant for a producer. In a review for people, the coordinator can publish the overview once each prototype and its walkthrough steps or representative still are ready. Use the same version on both hosts and check that `"$WEDJAT" types` exposes the peer API. Each host needs the example files and a fresh private directory for signals. For a one-machine rehearsal, export `WEDJAT_PEER_LOOPBACK=1` before creating the review, use one shared private signal directory and run all steps in order. A rehearsal does not test independent networks.

```sh
# Coordinator
WAIT_FOR_PRODUCER=1 "$WEDJAT" run examples/product-concepts.js
```

On both hosts set `REVIEW_ID` to the new ID. Transfer only the indicated files through an authenticated private host channel. Preserve the contents and restrict access to the intended collaborator. Do not paste signals into messages. Use a fresh exchange if the invitation expires.

```sh
# Once per host
export REVIEW_ID='replace-with-the-new-id'
SIGNAL_DIR="$(mktemp -d)" || exit 1
export SIGNAL_DIR

# Coordinator
STEP=invite "$WEDJAT" run examples/remote-producer.js

# Producer, after receiving offer.json in its SIGNAL_DIR
STEP=accept "$WEDJAT" run examples/remote-producer.js

# Coordinator, after retrieving answer.json from the producer into its own SIGNAL_DIR
STEP=connect "$WEDJAT" run examples/remote-producer.js

# Producer, on the same host as accept
STEP=publish "$WEDJAT" run examples/remote-producer.js

# Coordinator, after receiving the revision number
STEP=verify "$WEDJAT" run examples/remote-producer.js
STEP=revoke "$WEDJAT" run examples/remote-producer.js

# Producer
STEP=stop "$WEDJAT" run examples/remote-producer.js
```

The example keeps the peer daemon available across runner invocations. The producer waits for readiness before publishing its own local file. The coordinator independently checks that both variants have evidence. Remove private signal files after use. See [producer coordination](../docs/agents/producers.md) for recovery.
