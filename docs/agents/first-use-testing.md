# First-use testing

Read `"$WEDJAT" docs operations` for code mode, publication, private handoff and submitted feedback.

**Coordinator only.** Use a participant link for a trial on Wedjat evidence. A live product trial can use the app directly. Keep hypotheses, success criteria, labels and comparisons private. Give each fresh participant a neutral task and a separate trial link. Use a clean browser profile or isolated agent context without prior exposure to the review. A reviewer invitation, even with view-only access, can reveal the intended answer.

1. Choose one ready artifact on a detail item at a specific revision. Use a PNG, JPEG, WebP or AVIF still for a prediction, or isolated HTML for an interactive task. Overviews are excluded. Inspect and sanitize the artifact itself, including titles, annotations, sample data, metadata and embedded controls. Remove clues, alternative designs and private information. Wedjat hides its own review UI and cannot remove hints inside the supplied artifact.
2. Publish the surface as a detail item, for example a single `proposal`, or open the existing review by ID. Export `REVIEW_ID`. Issue one invitation per participant through trusted code mode. Set `INVITE_DIR` to a fresh private directory and save the original URL for revocation. Keep credentials out of logs, reports and command arguments.

   ```js
   const { writeFile } = await import("node:fs/promises");
   const review = await wedjat.open(process.env.REVIEW_ID);
   const invitation = await review.participant({
     itemId: "share-sheet",
     revision: 1,
     variantId: "picker",
     artifactIndex: 0,
   });
   await writeFile(process.env.INVITE_DIR + "/trial.txt", invitation, { mode: 0o600, flag: "wx" });
   ```

3. Use a zero-based `artifactIndex` (default 0). The default lifetime is one hour. To set a shorter or longer expiry, supply `expiresAt` in Unix milliseconds up to 24 hours ahead. Keep the owner running. Shutdown invalidates its trial links.
4. Verify the opening state in a clean session using a disposable invitation, then revoke it. An interactive prototype opens on its first declared state. Confirm the task works with the product’s own controls. If the surface cannot be isolated, use a sanitized standalone prototype or a neutrally named still.
5. Privately deliver only the task and a fresh neutral link such as **Open task**. In T3 Code, use the verified private reviewer port and change only the origin to `http://localhost:<port>`. Preserve the exact `/try#token=…` path and fragment. The page clears the fragment after opening. To restart, reopen the original invitation. Use a new participant for another blind attempt.
6. Observe independently. The participant gets one artifact without review data, alternative selectors or feedback controls. Wedjat does not track their actions, collect observations or wake an agent on trial activity. Revoke the original URL with `await review.revoke(invitation)` after the attempt.

**Debrief separately.** After attempts finish, publish a sanitized observation as a finding or a proposed response as a proposal. Share the reviewer invitation with the decision maker. Separate the predicted action, visible outcome and verified consequence from the explanation. Identify simulated versus human evidence, exposure, assistance and gaps. A predicted click leaves completion untested. Retest a changed revision with fresh participants under matched conditions.
