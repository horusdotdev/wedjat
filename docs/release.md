# Releasing Wedjat

The v0.1.2 candidate is local only. No release has been published for this pin. Use the [verified cache or a local build](../README.md#use-the-pinned-runner). The procedure below covers a future private release for macOS arm64 and Linux x64. Follow the [acceptance plan](plan.md#5-ship-to-agents) and record results against the exact candidate. Keep earlier receipts with their releases.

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

Review the target list and the [release acceptance checks](plan.md#5-ship-to-agents). The output contains one raw executable per verified target, for example `wedjat-v0.1.2-darwin-arm64`. The JSON manifest lists the version, tag and assets with their names, OS, architecture, sizes in bytes and SHA-256 digests. `SHA256SUMS` covers the executables and the manifest.

When approved for publication, verify that the existing remote tag points to the tested revision. Publish from the same checkout with write access to the private repository. Check repository visibility before uploading.

```sh
set -eu
tag="v$(bun -p 'require("./package.json").version')"
test "$(gh repo view github.com/horusdotdev/wedjat --json visibility --jq .visibility)" = PRIVATE
gh release create "$tag" --repo github.com/horusdotdev/wedjat --verify-tag \
  --title "Wedjat $tag" --generate-notes dist/release/*
```

Keep published tags and assets immutable. Use a new version for a changed binary.

## Install a pinned release

After publication, run the following from the repository root. For a standalone skill, set `SKILL_DIR` to the absolute directory containing its `SKILL.md`. The host needs a POSIX shell, standard system tools including either `shasum` or `sha256sum`, and an executable local cache supporting hard links. Only a cache miss requires GitHub CLI and access to the private release.

```sh
SKILL_DIR="$PWD/skills/wedjat"
WEDJAT="$(sh "$SKILL_DIR/scripts/bootstrap.sh" 0.1.2)" || exit 1
"$WEDJAT" --version
"$WEDJAT" types
```

The script selects the exact tag and platform asset, checks the matching line in `SHA256SUMS` before execution, and verifies the reported version. The first download trusts the GitHub release publisher. For independent verification, set `WEDJAT_SHA256` to the platform executable's 64-character lowercase digest from a trusted separate channel. This pin applies to cache hits too.

The default location is `${XDG_CACHE_HOME:-$HOME/.cache}/wedjat/v0.1.2/<os>-<arch>/wedjat`. Set `WEDJAT_CACHE_DIR` to an absolute, private, user-owned directory to change the cache root. Parallel downloads use separate temporary directories and publish complete files without overwriting existing ones. Every lookup rechecks the digest. To require a cache hit without any GitHub calls, use the same skill directory and cache.

```sh
WEDJAT="$(WEDJAT_OFFLINE=1 sh "$SKILL_DIR/scripts/bootstrap.sh" 0.1.2)" || exit 1
"$WEDJAT" --version
```

## Recover from failure

- For missing or invalid credentials, check connectivity and run `gh auth login --hostname github.com` or renew the runner's secret `GH_TOKEN`. Keep credentials out of scripts, command arguments and logs.
- For denied access, check repository access, Contents read permission and organization SSO. GitHub may hide a private release when access is missing. Confirm the tag and both required assets with `gh release view v0.1.2 --repo github.com/horusdotdev/wedjat --json assets`.
- For a checksum failure, stop and compare against a trusted digest. If the cache is damaged, use a fresh private cache root and reinstall the pinned version. Keep every executable used by a running owner.
- Keep review data separate from the cache. Use the original executable for active sessions. Before upgrading a review, stop its owner and back up the review data. Test migration and restore on a copy before claiming compatibility. Side-by-side binaries alone do not prove data compatibility.

## Back up and restore a review

1. Stop the review owner with `await review.stop()` and leave it stopped until the copy completes. Use the same executable version that opened the review.
2. In `$WEDJAT_HOME/reviews/<id>` (default `~/.wedjat/reviews/<id>`), copy only `review.json`, `review.sqlite`, any matching SQLite journal or WAL files, and `assets/` into a fresh private backup. Preserve permissions and filenames. Exclude active browser sessions, control sockets, discovery files, process locks, logs, local token files and peer connection state.
3. Restore into an empty review directory under a separate, owner-only `WEDJAT_HOME`. Use the original ID. Open the copy with `wedjat.resume(id)`, inspect the expected revisions and feedback, and check a sample of the evidence before testing an upgrade. Never combine a snapshot with newer live session files.
4. Use a fresh private invitation for the restored route. Re-pair producers if needed. The database can still recognize grants valid at backup time, including ones revoked after the snapshot. Keep the restored owner private until access has been reviewed.
