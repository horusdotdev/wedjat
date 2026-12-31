# Start Wedjat

Use the standalone release for macOS or Linux. The reviewer only needs a browser. The agent needs no source checkout, GitHub account, skill installation, MCP configuration or build tools.

## Check first

Before reviewing, check for a trusted executable in `$WEDJAT`, `${WEDJAT_BIN_DIR:-$HOME/.local/bin}/wedjat` and `PATH`. Respect a user-specified path. Verify the selected executable with `"$WEDJAT" --version` and `"$WEDJAT" docs`. Reuse a working installation. For an older version without a required feature, explain the gap and offer an update.

If Wedjat is missing, **ask before downloading or installing it**, unless the user already requested installation. A request to review an app alone does not grant installation permission. For example, “May I install Wedjat in your user account so you can try the screens and send feedback in a private review? I can also show the findings here.” Wait for their answer. If they decline, continue in the agreed format. For an inventory request, report availability and stop.

## Install after permission

Run this on the review host. The installer uses a POSIX shell, curl, standard system tools and either `shasum` or `sha256sum`. It selects the latest stable release for this operating system and CPU, verifies the executable against the release's SHA-256 checksum, and checks its version. The default launcher is `~/.local/bin/wedjat`. Set `WEDJAT_BIN_DIR` to an absolute user-owned directory to choose another location.

```sh
WEDJAT="$(
  set -eu
  installer=$(mktemp)
  trap 'rm -f "$installer"' EXIT
  curl -q --proto '=https' --proto-redir '=https' -fsSL \
    https://raw.githubusercontent.com/horusdotdev/wedjat/main/scripts/install.sh -o "$installer"
  sh "$installer"
)" || exit 1
export WEDJAT
"$WEDJAT" --version
"$WEDJAT" docs
```

For a pinned release pass `--version 0.1.12` to the installer. Preserve the printed absolute path if the bin directory is outside PATH. If the platform is unavailable, the checksum fails or installation is blocked, explain the failure. Do not silently clone the repository or install development tools. A [source build](https://github.com/horusdotdev/wedjat/blob/main/docs/development.md) is optional for people who explicitly choose one.

## Update

```sh
"$WEDJAT" update --check
```

The check reports the installed and available versions. When the user requests or accepts an update, run `"$WEDJAT" update` and verify `"$WEDJAT" --version`. For older or unmanaged copies, use the installer above in a free bin directory. Keep the existing copy and point future commands at the new launcher.

Running reviews stay with their original executable. Before updating, record its resolved path if you need to keep working on an active review. Use that version to attach, submit or stop the owner. For saved reviews, follow [backup and recovery](https://github.com/horusdotdev/wedjat/blob/main/docs/release.md#back-up-and-restore-a-review) before moving them to another version.

## Start a review

Read `"$WEDJAT" docs operations` for publication, private links and feedback, then `"$WEDJAT" docs <topic>` for your task. Choose `product-concepts`, `usability-review`, `first-use-testing`, `project-personas` or `producers`. Run `"$WEDJAT" types` for exact API signatures. For the fictional train ticket review, run `"$WEDJAT" demo` and use the returned ID for private handoff. Setup alone never creates or shares a review.
