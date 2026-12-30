#!/bin/sh
set -eu
export PROBE_LOOPBACK=1
probe="$(pwd)/probe"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/owner" "$tmp/client"
cd "$tmp/client"
pub=$("$probe" key)
cd "$tmp/owner"
offer=$("$probe" offer "$pub")
cd "$tmp/client"
answer=$("$probe" answer "$offer")
cd "$tmp/owner"
"$probe" connect "$answer"
for dir in "$tmp/owner" "$tmp/client"; do
  cd "$dir"
  for i in $(seq 1 30); do
    test -f state/result && break
    sleep 1
  done
  "$probe" status | grep '^verified'
done
