#!/bin/sh
# Print only the verified executable's absolute path. Never look up "latest".
set -eu
umask 077
export LC_ALL=C

die() {
  printf 'wedjat: %s\n' "$*" >&2
  exit 1
}

[ "$#" -eq 1 ] || { [ "$#" -eq 3 ] && [ "$2" = "--local" ] && [ -n "$3" ]; } ||
  die "usage: bootstrap.sh MAJOR.MINOR.PATCH [--local CHECKOUT]"
version=$1
case "$version" in ''|*[!0-9.]*) die "expected a pinned MAJOR.MINOR.PATCH version" ;; esac
printf '%s\n' "$version" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' ||
  die "expected a pinned MAJOR.MINOR.PATCH version"

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) die "unsupported OS, expected macOS or Linux" ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=x64 ;;
  *) die "unsupported architecture, expected arm64 or x64" ;;
esac

repo=github.com/horusdotdev/wedjat
tag=v$version
asset=wedjat-$tag-$os-$arch
root=${WEDJAT_CACHE_DIR:-${XDG_CACHE_HOME:-${HOME:?Set HOME or WEDJAT_CACHE_DIR}/.cache}/wedjat}
case "$root" in /*) ;; *) die "use an absolute cache directory" ;; esac
cache=$root/$tag/$os-$arch
binary=$cache/wedjat
receipt=$cache/sha256
pin=${WEDJAT_SHA256:-}

if command -v sha256sum >/dev/null 2>&1; then
  hash() { sha256sum < "$1"; }
elif command -v shasum >/dev/null 2>&1; then
  hash() { shasum -a 256 < "$1"; }
else
  die "install sha256sum or shasum to verify Wedjat"
fi

check_digest() {
  case "$1" in *[!0-9a-f]*) die "invalid SHA-256 for $asset" ;; esac
  [ "${#1}" = 64 ] || die "invalid SHA-256 for $asset"
  [ -z "$pin" ] || [ "$pin" = "$1" ] || die "SHA-256 differs from WEDJAT_SHA256 for $asset"
}

check_bytes() {
  result=$(hash "$1") || die "cannot hash $1"
  [ "${result%% *}" = "$2" ] || die "SHA-256 mismatch for $1"
}

use_cache() {
  [ ! -L "$binary" ] && [ -f "$binary" ] && [ -x "$binary" ] &&
    [ ! -L "$receipt" ] && [ -f "$receipt" ] || die "unsafe or incomplete cache at $cache"
  saved=$(cat "$receipt")
  check_digest "$saved"
  check_bytes "$binary" "$saved"
  printf '%s\n' "$binary"
  exit 0
}

[ -z "$pin" ] || check_digest "$pin"
for path in "$root" "$root/$tag" "$cache" "$receipt"; do
  [ ! -L "$path" ] || die "unsafe cache at $path"
done
[ ! -e "$receipt" ] || [ -f "$receipt" ] || die "unsafe cache at $receipt"
if [ -e "$binary" ] || [ -L "$binary" ]; then use_cache; fi
if [ "$#" -eq 1 ]; then
  case "${WEDJAT_OFFLINE:-0}" in
    1) die "offline and $asset is missing from $cache" ;;
    0) ;;
    *) die "WEDJAT_OFFLINE must be 0 or 1" ;;
  esac
  command -v gh >/dev/null 2>&1 || die "install GitHub CLI (gh) and run gh auth login --hostname github.com"
fi
mkdir -p "$cache" || die "cannot write to $cache"
work=$(mktemp -d "$cache/.download.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

if [ "$#" -eq 3 ]; then
  python3 -I "$(dirname "$0")/local.py" "$3" "$work" "$version" "$os" "$arch" >&2
else
  # Do not echo gh diagnostics. They can contain credentials or signed asset URLs.
  export GH_PROMPT_DISABLED=1
  if ! gh release download "$tag" --repo "$repo" --dir "$work" \
      --pattern SHA256SUMS --pattern "$asset" >/dev/null 2>&1; then
    if ! gh auth status --hostname github.com --active >/dev/null 2>&1; then
      die "could not authenticate to github.com. Check connectivity, run gh auth login --hostname github.com or renew GH_TOKEN."
    fi
    die "cannot download $asset. Check that release $tag in $repo includes $asset and SHA256SUMS. If access is restricted, check Contents read permission and organization SSO."
  fi
fi

[ -f "$work/SHA256SUMS" ] && [ -f "$work/$asset" ] ||
  die "release $tag must include SHA256SUMS and a verified $os-$arch build"
# Parse only the exact filename, never pass arbitrary paths from the release to a checksum tool.
digest=$(awk -v asset="$asset" '
  $2 == asset { count++; if (NF != 2) exit 1; digest = $1 }
  END { if (count != 1) exit 1; print digest }
' "$work/SHA256SUMS") || die "expected one checksum for $asset"
check_digest "$digest"
check_bytes "$work/$asset" "$digest"

# Hard links publish complete files without replacing another installer's files.
# Claim the pin before executing anything. A crash can be retried with the same bytes.
printf '%s\n' "$digest" > "$work/sha256"
if ! ln "$work/sha256" "$receipt" 2>/dev/null; then
  [ -f "$receipt" ] && [ ! -L "$receipt" ] && [ "$(cat "$receipt")" = "$digest" ] ||
    die "conflicting or unwritable cache at $cache"
fi
chmod 500 "$work/$asset"
actual=$(env -i HOME="$work" PATH="" "$work/$asset" --version) ||
  die "cannot run $asset on this host"
[ "$actual" = "$version" ] || [ "$actual" = "wedjat $version" ] ||
  die "unexpected executable version for $asset"
ln "$work/$asset" "$binary" 2>/dev/null || [ -f "$binary" ] || die "cannot install $binary"
use_cache
