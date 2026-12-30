#!/bin/sh
# Shared first step for domain skills. Keep stdout usable in command substitution.
set -eu
umask 077
die() { printf 'wedjat: %s\n' "$*" >&2; exit 1; }
[ "$#" -eq 1 ] || die "usage: ensure.sh ABSOLUTE_SKILLS_ROOT"
case "$1" in /*) ;; *) die "use an absolute skills directory" ;; esac
[ -d "$1" ] && [ ! -L "$1" ] || die "expected a real skills directory at $1"
shared=$1/wedjat
scripts=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
source_dir=${WEDJAT_SOURCE_DIR:-}
if [ -z "$source_dir" ]; then
  checkout=$(cd "$scripts/../../.." && pwd -P)
  if [ "$scripts" = "$checkout/skills/wedjat/scripts" ] && [ -f "$checkout/examples/install-skills.py" ]; then
    source_dir=$checkout
  else
    source_dir=${HOME:?Set HOME or WEDJAT_SOURCE_DIR}/.t3/projects/wedjat
  fi
fi
case "$source_dir" in /*) ;; *) die "WEDJAT_SOURCE_DIR must be absolute" ;; esac

version=0.1.2
if [ ! -e "$shared" ] && [ ! -L "$shared" ]; then
  python3 -I "$scripts/local.py" install "$source_dir" "$1" "$version" >&2
fi
for dir in "$shared" "$shared/scripts" "$shared/references"; do
  [ -d "$dir" ] && [ ! -L "$dir" ] || die "incomplete or unsafe skill at $dir"
done
for part in SKILL.md scripts/bootstrap.sh scripts/ensure.sh scripts/local.py \
  scripts/reviewer-link.js scripts/watch-feedback.js references/workflows.md references/operations.md; do
  [ -f "$shared/$part" ] && [ -r "$shared/$part" ] && [ ! -L "$shared/$part" ] ||
    die "incomplete or unsafe skill at $shared ($part)"
done

runner=$(WEDJAT_OFFLINE=1 sh "$scripts/bootstrap.sh" "$version" --local "$source_dir")
actual=$(env -i HOME="${HOME:-/}" PATH="" "$runner" --version) || die "cannot run $runner"
[ "$actual" = "$version" ] || [ "$actual" = "wedjat $version" ] || die "unexpected executable version for $runner"
printf '%s\n' "$runner"
