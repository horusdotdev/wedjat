#!/bin/sh
# Use the checkout's pinned local build. No skill installation or network lookup.
set -eu
die() { printf 'wedjat: %s\n' "$*" >&2; exit 1; }
[ "$#" -eq 0 ] || die "usage: sh scripts/setup.sh"
source_dir=$(CDPATH= cd -P "$(dirname "$0")/.." && pwd)
version=$(python3 -I -c 'import json, sys; print(json.load(open(sys.argv[1]))["version"])' "$source_dir/package.json")
runner=$(sh "$source_dir/skills/wedjat/scripts/bootstrap.sh" "$version" --local "$source_dir")
actual=$(env -i HOME="${HOME:-/}" PATH="" "$runner" --version) || die "cannot run $runner"
[ "$actual" = "$version" ] || [ "$actual" = "wedjat $version" ] || die "unexpected executable version for $runner"
printf '%s\n' "$runner"
