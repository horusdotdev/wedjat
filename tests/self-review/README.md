# Wedjat first-use review

## First run on macOS arm64, Wedjat 0.1.0

A fresh agent compared three real screenshots and chose **Desktop comparison** with a note. The first receipt contained just that decision and note. A second receipt carried a request for two alternatives for the dark desktop workspace, with its own request ID. The stored drafts were clean after delivery. The matching light desktop workspace and all three phone items had no drafts or submissions.

The reviewer reported four points of friction in this build.

- Fitting the expanded image to the viewer left the details too small to inspect easily.
- The send dialog selected every draft by default. A reviewer trying to send one choice could accidentally include an unfinished request.
- The request dialog omitted the theme and showed an incorrect label. Both desktop items shared a title, so the intended target was hard to confirm.
- After the request was sent, its progress indicator disappeared. The second receipt confirmed delivery.

## Restore results

We repeated the two submissions through the Fate adapter to test the [selective backup procedure](../../docs/release.md#back-up-and-restore-a-review) after adding persistent browser sessions. On schema 1, all six items, five image digests, two drafts and both receipts matched. The restored owner rejected the old browser cookie and the revoked invitation. A grant valid at backup time still worked. We verified the images through a newly issued read-only invitation. Acknowledging a submission on the restored copy left both the backup and the original unchanged. SQLite integrity checks passed on all three. We removed the test data after verification.

This exercise covers a stopped-owner backup and restore with version 0.1.0. There is no earlier schema migration to test. Cross-version upgrades and live backups remain unverified.

## Prepare a fresh review

From the repository root, point `captures` at a directory with five Wedjat PNGs. Use matching desktop screenshots in light and dark mode (`desktop.png` and `desktopdark.png`, both 1440 × 900), the phone payment review (`375light.png`), a phone selection (`375dark.png`, both 375 × 812), and an unselected compact layout (`360dark.png`, 360 × 800).

```sh
root=$PWD
(cd "$captures" && "$root/dist/wedjat" run "$root/tests/self-review/setup.js")
```

The command creates a new private review, verifies protected image delivery and prints the temporary home, review ID, loopback origin and invitation file path. Give the local reviewer the path to the owner-readable invitation file. Keep its contents out of logs, screenshots and messages. The test owner has idle shutdown disabled.

## Reviewer brief

1. Choose one of the three opening screenshots and briefly explain your choice.
2. Request two alternatives for the dark desktop comparison workspace. Leave its light counterpart untouched.
3. Send only your opening screenshot feedback. Reload and verify which feedback was sent and which is still private.
4. Send the desktop request separately. Leave the phone items unreviewed.

Record any uncertain actions, retries or missing confirmation. These are screenshots of Wedjat inside Wedjat. The inner review decisions are part of the images.

## Coordinator check and cleanup

Set `home` and `id` to the values from setup. Run the first command after each submission to check what arrived. Expect one submission for `cover` with a choice and note, then a second for `desktop-dark` with a request for two alternatives.

```sh
WEDJAT_HOME="$home" REVIEW_ID="$id" dist/wedjat run <<'JS'
const review = await wedjat.open(process.env.REVIEW_ID)
const {submissions} = await review.feedback.read()
return submissions.map(s => s.entries.map(({itemId, choices, note, request}) =>
  ({ itemId, choices, hasNote: !!note?.trim(), requestCount: request?.count })))
JS
```

## Rehearse a restore

After both submissions, run this **before acknowledging either receipt**. The script verifies the two submissions, revokes the test invitation and stops the owner. It copies only `review.json`, `review.sqlite`, `assets/` and any `review.sqlite-wal`, `review.sqlite-shm` or `review.sqlite-journal` files to a private backup. This excludes browser sessions, local tokens, peer state, logs and process files. The database still contains grant records, drafts and decisions. Keep backups private.

The script opens a second copy, verifies the restored data and acknowledges one receipt there. On success it removes the invitation and temporary copies, leaving the original stopped.

```sh
WEDJAT_HOME="$home" REVIEW_ID="$id" dist/wedjat run tests/self-review/restore.js
```

If skipping the restore exercise, stop the owner and remove the private invitation with the following command.

```sh
WEDJAT_HOME="$home" REVIEW_ID="$id" dist/wedjat run <<'JS'
const {join} = await import('node:path')
const {readFileSync, unlinkSync} = await import('node:fs')
const review = await wedjat.open(process.env.REVIEW_ID)
const file = join(process.env.WEDJAT_HOME, 'reviewer.url')
await review.revoke(readFileSync(file, 'utf8').trim())
await review.stop()
unlinkSync(file)
JS
```
