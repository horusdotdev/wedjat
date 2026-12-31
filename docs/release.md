# Releasing Wedjat

## Publish from main

Increase the stable `version` in [package.json](../package.json) and land the change on `main`. That is the release trigger. The [Release Wedjat workflow](https://github.com/horusdotdev/wedjat/actions/workflows/release.yml) creates the tag and publishes the GitHub release. Leave tag creation to the workflow. The installer and checkout setup both pick up the new version automatically.

1. Linux x64 and macOS arm64 runners build from the same commit, run static checks and test the compiled executable, installer and updates. Chromium journeys run on Linux.
2. Each runner verifies its native executable with an empty PATH. Assembly rechecks both receipts and creates `manifest.json` and `SHA256SUMS`.
3. Only the publish job has write access. It checks the current version on main and the latest public release, uploads a draft, compares GitHub’s asset digests to the local bytes and publishes it as latest.
4. Both platforms install the public version into a disposable home and open the demo without credentials. A failed post-publication check leaves the release visible. Inspect the failure and rerun the failed job or ship a corrected version.

Changes to the release scripts, workflow, installer or package metadata without a version bump run through assembly only. For a rehearsal, choose **Run workflow** on `main` and leave **Publish** unchecked. To recover after a failed build, fix the problem on main and dispatch with **Publish** checked. Existing public releases are preserved. If a draft or tag was left after a failed upload, inspect it before retrying. Never replace published binaries.

The [workflow](../.github/workflows/release.yml) uses this repository’s built-in GitHub token. The independently maintained [companion skills](https://github.com/horusdotdev/skills) ship from their own repository. Check any changes to their instructions against the public installer.

## Manual recovery

Use these commands to reproduce the pipeline locally. Follow the [acceptance plan](plan.md#5-ship-to-agents) for additional coverage and record results against the exact candidate.

## Prepare one build per host

Use the same trusted source revision and package version on every host. The bootstrap recognizes macOS and Linux on arm64 and x64. Only the targets present in the release manifest are available for that version. A successful cross-compile alone does not qualify a target.

From the repository root with the project dependencies installed, run the following on each target. Start with a fresh output directory for each command that creates one.

```sh
set -eu
vp run build
WEDJAT_TEST_BINARY=dist/wedjat vp test run tests/release
bun scripts/release/release.ts verify dist/verified/native dist/wedjat
```

The test suite uses a local `gh` fixture and a temporary cache. Without `WEDJAT_TEST_BINARY`, it compiles a small Bun fixture. The suite simulates all four platform names and exercises invalid credentials, missing permissions, corrupted bytes, concurrent installs and offline reuse. Run it with the real executable on each host to test that host's build.

`verify` reads the Mach-O or ELF header, checks the host and package version, and runs the copied executable with a temporary home and empty search path. It creates a review, stops it, resumes it, reads feedback and stops it again. A pass produces `wedjat` and `verified.json` together. The receipt binds the version, platform, file size and SHA-256 digest. It assumes a trusted builder. Transfer the directory through a trusted channel and preserve the executable bit.

## Assemble and publish

Gather each verified directory under a separate name inside `dist/verified/` on the release host. A single verified directory works too. Keep this directory specific to the release. Assembly checks every receipt against the actual bytes and the local package version. It refuses missing receipts, duplicate targets and existing output directories.

```sh
set -eu
bun scripts/release/release.ts assemble dist/release dist/verified/*
(
  cd dist/release
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum -c SHA256SUMS
  else
    shasum -a 256 -c SHA256SUMS
  fi
)
cat dist/release/manifest.json
```

Review the target list and the [release acceptance checks](plan.md#5-ship-to-agents). The output contains one raw executable per verified target, for example `wedjat-v0.1.12-darwin-arm64`. The JSON manifest lists the version, tag and assets with their names, OS, architecture, sizes in bytes and SHA-256 digests. `SHA256SUMS` covers the executables and the manifest.

When approved for publication, verify that the existing remote tag points to the tested revision. Publish from the same checkout with write access to [horusdotdev/wedjat](https://github.com/horusdotdev/wedjat). Set `EXPECTED_VISIBILITY` to the approved repository visibility (`PUBLIC` or `PRIVATE`) before uploading.

```sh
set -eu
tag="v$(bun -p 'require("./package.json").version')"
test "$(gh repo view github.com/horusdotdev/wedjat --json visibility --jq .visibility)" = "${EXPECTED_VISIBILITY:?Set the approved repository visibility}"
gh release create "$tag" --repo github.com/horusdotdev/wedjat --verify-tag \
  --title "Wedjat $tag" --generate-notes dist/release/*
```

Keep published tags and assets immutable. Use a new version for a changed binary.

## Install a pinned release

Use the [public installer](../scripts/install.sh) after publication. From this checkout, verify a fresh install in a temporary directory on each target without GitHub credentials.

```sh
export WEDJAT_BIN_DIR="$(mktemp -d)"
WEDJAT="$(sh scripts/install.sh --version 0.1.12)" || exit 1
"$WEDJAT" --version
"$WEDJAT" docs operations
"$WEDJAT" update --check
```

The installer trusts the GitHub release publisher. It checks the checksum of the platform asset against the release's `SHA256SUMS` before execution, verifies its reported version and activates a link in the user bin directory. `wedjat update` uses the embedded installer. Earlier versions remain in the sibling `.wedjat` directory for ongoing reviews.

## Recover from failure

- For a failed download, check the tag, platform binary and checksum file on the [releases page](https://github.com/horusdotdev/wedjat/releases). A checksum failure must stop the installation. Keep the existing executable intact.
- Keep review data separate from the cache. Use the original executable for active sessions. Before upgrading a review, stop its owner and back up the review data. Test migration and restore on a copy before claiming compatibility. Side-by-side binaries alone do not prove data compatibility.

## Back up and restore a review

1. Stop the review owner with `await review.stop()` and leave it stopped until the copy completes. Use the same executable version that opened the review.
2. In `$WEDJAT_HOME/reviews/<id>` (default `~/.wedjat/reviews/<id>`), copy only `review.json`, `review.sqlite`, any matching SQLite journal or WAL files, and `assets/` into a fresh private backup. Preserve permissions and filenames. Exclude active browser sessions, control sockets, discovery files, process locks, logs, local token files and peer connection state.
3. Restore into an empty review directory under a separate, owner-only `WEDJAT_HOME`. Use the original ID. Open the copy with `wedjat.resume(id)`, inspect the expected revisions and feedback, and check a sample of the evidence before testing an upgrade. Never combine a snapshot with newer live session files.
4. Use a fresh private invitation for the restored route. Re-pair producers if needed. The database can still recognize grants valid at backup time, including ones revoked after the snapshot. Keep the restored owner private until access has been reviewed.
