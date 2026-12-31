#!/bin/sh
# Exercise the published assets anonymously, outside the source checkout.
set -eu
umask 077
# The installer validates the exact version before it attempts a download.
if [ "$#" -ne 1 ]; then
  echo 'Usage: sh scripts/release/smoke.sh MAJOR.MINOR.PATCH' >&2
  exit 1
fi

version=$1
home=$(mktemp -d /tmp/wedjat-smoke.XXXXXXXX)
id=
clean() {
  env -i HOME="$home" PATH=/usr/bin:/bin REVIEW_ID="$id" "$@"
}
cleanup() {
  result=$?
  if [ -n "$id" ]; then
    echo 'const r = await wedjat.attach(process.env.REVIEW_ID); await r.stop()' |
      clean "$runner" run || result=1
  fi
  cd /
  rm -rf "$home"
  if [ "$result" = 0 ]; then
    echo "Verified public Wedjat $version on $(uname -sm)"
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# CDN propagation can lag a newly published tag. Never retry integrity failures.
for delay in 2 5 10 20 40 0; do
  if runner=$(clean sh scripts/install.sh --version "$version" 2>"$home/install.log"); then
    break
  fi
  cat "$home/install.log" >&2
  if [ "$delay" = 0 ] || ! grep -q '^wedjat: unable to download ' "$home/install.log"; then
    exit 1
  fi
  sleep "$delay"
done

cd "$home"
[ "$runner" = "$home/.local/bin/wedjat" ]
[ "$(clean "$runner" --version)" = "$version" ]
clean "$runner" docs operations > guide.md
grep -q 'Private handoff' guide.md
clean "$runner" demo > demo.json
id=$(python3 -I -c 'import json; print(json.load(open("demo.json"))["id"])')
[ -n "$id" ]
clean REVIEWER_AUTHOR=smoke REVIEWER_ACCESS=view REVIEWER_ORIGIN=local "$runner" link > link.json
clean "$runner" run <<'JS'
const review = await wedjat.attach(process.env.REVIEW_ID)
const link = new URL(await Bun.file("link.json").json())
if (link.origin !== review.origin || !link.hash.startsWith("#invite="))
  throw new Error("Invalid private review link")
if (!(await review.inspect()).items.length)
  throw new Error("Empty demo")
const response = await fetch(link.origin, { redirect: "error", signal: AbortSignal.timeout(10000) })
if (response.status !== 200 || !(await response.text()).includes('id="root"'))
  throw new Error("Reviewer page failed to load")
JS
