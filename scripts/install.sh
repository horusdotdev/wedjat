#!/bin/sh
# Install a public release. The compiled updater runs this same script.
set -eu
umask 077
export LC_ALL=C

die() { printf 'wedjat: %s\n' "$*" >&2; exit 1; }
usage='Usage: sh install.sh [--version MAJOR.MINOR.PATCH]'
repo=https://github.com/horusdotdev/wedjat/releases
version_re='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'

valid_version() {
  case "$1" in ''|*[!0-9.]*) return 1 ;; esac
  printf '%s\n' "$1" | grep -Eq "$version_re"
}
newer() {
  awk -v a="$1" -v b="$2" 'BEGIN {
    split(a, x, "[.]"); split(b, y, "[.]")
    for (i = 1; i <= 3; i++)
      if (x[i]+0 != y[i]+0) exit !(x[i]+0 > y[i]+0)
    exit 1
  }'
}
fetch() {
  curl -q --proto '=https' --proto-redir '=https' -fsSL --connect-timeout 15 --max-time 300 "$@"
}
hash() {
  if command -v sha256sum >/dev/null 2>&1; then
    result=$(sha256sum < "$1")
  elif command -v shasum >/dev/null 2>&1; then
    result=$(shasum -a 256 < "$1")
  else
    die "shasum or sha256sum is required"
  fi
  [ "${result%% *}" = "$2" ] || die "SHA-256 mismatch for $1"
}

mode=install
pin=
release=latest/download
case "$#:${1-}" in
  0:) ;;
  1:--help) echo "$usage"; exit 0 ;;
  2:--version)
    valid_version "$2" || die "$usage"
    pin=$2
    release=download/v$pin ;;
  # Internal calls from the compiled executable.
  2:--check|3:--update)
    mode=${1#--}
    valid_version "$2" || die "$usage"
    current=$2 ;;
  *) die "$usage" ;;
esac
case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) die "only macOS and Linux are supported" ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64) arch=x64 ;;
  *) die "unsupported architecture" ;;
esac

if [ "$mode" != check ]; then
  bin=${WEDJAT_BIN_DIR:-${HOME:?Set HOME or WEDJAT_BIN_DIR}/.local/bin}
  case "$bin" in /*) ;; *) die "WEDJAT_BIN_DIR must be absolute" ;; esac
  link=$bin/wedjat
  store=$bin/.wedjat
  [ ! -L "$store" ] || die "refusing symbolic link at $store"
  previous=
  if [ -L "$link" ]; then
    previous=$(readlink "$link")
    entry=${previous#.wedjat/}
    old=${entry%%-*}
    digest=${entry#*-}
    valid_version "$old" && [ "$previous" = ".wedjat/$old-$digest" ] &&
      [ "${#digest}" -eq 64 ] && [ -f "$bin/$previous" ] &&
      [ ! -L "$bin/$previous" ] && [ -x "$bin/$previous" ] ||
      die "refusing to replace unmanaged or broken link $link"
    case "$digest" in *[!0-9a-f]*) die "invalid install receipt at $link" ;; esac
    hash "$bin/$previous" "$digest"
  elif [ -e "$link" ]; then
    die "refusing to overwrite $link. Choose another WEDJAT_BIN_DIR"
  fi
  if [ "$mode" = update ]; then
    [ -n "$previous" ] && [ "$bin/$previous" = "$3" ] && [ "$old" = "$current" ] ||
      die "this executable is not the active installer-managed Wedjat. See https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md"
  fi
fi

# Resolve latest once. Fetch the binary by its immutable version, even if a
# release changes during the download. Only accept one platform-specific row.
command -v curl >/dev/null 2>&1 || die "curl is required to download Wedjat"
checksums=$(fetch "$repo/$release/SHA256SUMS") || die "unable to download release checksums"
row=$(printf '%s\n' "$checksums" | awk -v platform="$os-$arch" '
  $2 ~ ("^wedjat-v.*-" platform "$") {
    count++
    if (NF != 2 || length($1) != 64 || $1 ~ /[^0-9a-f]/) exit 1
    print $1, $2
  }
  END { if (count != 1) exit 1 }
') || die "release must contain exactly one valid checksum for $os-$arch"
expected=${row%% *}
asset=${row#* }
version=${asset#wedjat-v}
version=${version%-$os-$arch}
valid_version "$version" || die "invalid version in release checksums"
[ -z "$pin" ] || [ "$version" = "$pin" ] || die "release does not match v$pin"
if [ "$mode" = check ]; then
  if newer "$version" "$current"; then
    echo "Wedjat $current installed. Update available: $version."
  else
    echo "Wedjat $current installed. No newer release available (latest $version)."
  fi
  exit 0
fi
newer 0.1.12 "$version" && die "the binary installer requires Wedjat 0.1.12 or later"

target=.wedjat/$version-$expected
if [ -n "$previous" ]; then
  if [ "$old" = "$version" ]; then
    [ "$target" = "$previous" ] || die "published checksum changed for Wedjat $version"
    if [ "$mode" = update ]; then echo "Wedjat $version is up to date."; else echo "$link"; fi
    exit 0
  fi
  newer "$version" "$old" || die "refusing to downgrade Wedjat $old to $version"
fi

mkdir -p "$store"
work=$(mktemp -d "$store/.download.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
fetch "$repo/download/v$version/$asset" -o "$work/wedjat" || die "unable to download $asset"
hash "$work/wedjat" "$expected"
chmod 500 "$work/wedjat"
actual=$(env -i HOME="$work" PATH="" "$work/wedjat" --version) || die "cannot run $asset"
[ "$actual" = "$version" ] || die "unexpected executable version for $asset"

# Immutable executables let existing review owners finish on their original
# version. Move only the active link and only after all checks have passed.
if [ -L "$bin/$target" ] || [ -e "$bin/$target" ] || ! ln "$work/wedjat" "$bin/$target" 2>/dev/null; then
  [ -f "$bin/$target" ] && [ ! -L "$bin/$target" ] && [ -x "$bin/$target" ] ||
    die "unsafe or unwritable install path $bin/$target"
  hash "$bin/$target" "$expected"
fi
if [ -z "$previous" ]; then
  ln -s "$target" "$link" || die "another install created $link"
else
  ln -s "$target" "$work/current"
  [ "$(readlink "$link")" = "$previous" ] || die "installation changed during update"
  mv -f "$work/current" "$link"
fi
if [ "$mode" = update ]; then
  echo "Updated Wedjat from $current to $version. Running reviews keep their current version."
else
  printf '%s\n' "$link"
fi
