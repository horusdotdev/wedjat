# Start Wedjat

Use a trusted checkout of [horusdotdev/wedjat](https://github.com/horusdotdev/wedjat). Respect an existing `WEDJAT_SOURCE_DIR`. Otherwise, if you already have the project locally, set it to that checkout’s absolute path. From the Wedjat repository root, use `export WEDJAT_SOURCE_DIR="$PWD"`.

Run setup in the shell that will publish the evidence. The following commands clone only if the destination is missing. Leave unrelated directories and local changes untouched. A first build on macOS or Linux needs Git, Python 3.9+, Bun, Vite+ (`vp`) and pnpm.

```sh
export WEDJAT_SOURCE_DIR="${WEDJAT_SOURCE_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/wedjat}"
if [ ! -e "$WEDJAT_SOURCE_DIR" ]; then
  git clone https://github.com/horusdotdev/wedjat.git "$WEDJAT_SOURCE_DIR" || exit 1
  (cd "$WEDJAT_SOURCE_DIR" && vp install --frozen-lockfile) || exit 1
fi
WEDJAT="$(sh "$WEDJAT_SOURCE_DIR/scripts/setup.sh")" || exit 1
export WEDJAT
"$WEDJAT" docs
```

Setup verifies the pinned v0.1.11 runner. It can reuse a verified cache, restore a missing binary from the checkout’s native build or build and verify it locally. If an existing checkout needs dependencies, run `(cd "$WEDJAT_SOURCE_DIR" && vp install --frozen-lockfile)` automatically, then repeat setup. For an integrity failure, preserve conflicting files and report the error. No skill installation, GitHub login or published release is required.

Read `"$WEDJAT" docs operations` for publication, private links and feedback, then `"$WEDJAT" docs <topic>` for your task. Choose [product-concepts](product-concepts.md), [usability-review](usability-review.md), [first-use-testing](first-use-testing.md), [project-personas](project-personas.md) or [producers](producers.md) for distributed work. The [operations guide](operations.md) also covers recovery. For exact API signatures run `"$WEDJAT" types`.
