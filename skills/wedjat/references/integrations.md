# Install Wedjat and optional domain integrations

## Automatic setup

The standalone `product-concepts` and `usability-review` skills run this check before design or audit work. Set `SKILLS_ROOT` to the existing directory containing the domain skill. For example, on this host the check runs as follows.

```sh
SKILLS_ROOT="$HOME/.agents/skills"
SKILL_DIR="$SKILLS_ROOT/wedjat"
if [ ! -f "$SKILL_DIR/scripts/ensure.sh" ]; then
  SKILL_DIR="${WEDJAT_SOURCE_DIR:-$HOME/.t3/projects/wedjat}/skills/wedjat"
fi
WEDJAT="$(sh "$SKILL_DIR/scripts/ensure.sh" "$SKILLS_ROOT")" || exit 1
SKILL_DIR="$SKILLS_ROOT/wedjat"
```

The helper installs a missing shared skill, verifies the local v0.1.2 runner and prints its absolute path. Read `$SKILL_DIR/SKILL.md` and the relevant [workflow](workflows.md) immediately. The check leaves the domain skills unchanged.

Missing components require Python 3.9 or newer and a trusted Wedjat checkout. Export `WEDJAT_SOURCE_DIR` with its absolute path to override the default above. The helper can restore a missing cache from the native executable and verification receipt in `dist/v012/local`. Optional overrides are `WEDJAT_CACHE_DIR` for a private absolute cache path and `WEDJAT_SHA256` for a trusted lowercase platform digest. Report verification failures and preserve conflicting files.

## Manual installation

The standalone skills are distributed separately. Skip the legacy patches for both, including `--integrate all`. If replacing a patched legacy skill, [uninstall the managed integration](#undo-or-update) first. Back up the original skill outside the host’s skill search path before installing its replacement.

To install just the shared Wedjat skill manually, run these commands from a trusted checkout with Python 3.9 or newer. Set `SKILLS` to an existing skills directory recognized by the host.

```sh
SKILLS="$HOME/.agents/skills"
python3 examples/install-skills.py install "$SKILLS" --dry-run
python3 examples/install-skills.py install "$SKILLS"
```

## Optional integrations for existing skills

For skills without built-in Wedjat support, select legacy patches by name at installation time. For example, alongside the two standalone skills, use these commands in place of the shared-only install.

```sh
python3 examples/install-skills.py install "$SKILLS" --integrate first-use-testing project-personas --dry-run
python3 examples/install-skills.py install "$SKILLS" --integrate first-use-testing project-personas
```

Each selected skill must already have its own regular `SKILL.md` with matching frontmatter. Only use `--integrate all` when all four skills need legacy patches.

The installer appends each selected paragraph below in a marked section. Existing outputs and workflows remain available when Wedjat is unavailable or the user wants only the original output. Reload the host’s skills to discover the new copy. Running the same installation again leaves it unchanged.

## Undo or update

```sh
python3 examples/install-skills.py uninstall "$SKILLS" --dry-run
python3 examples/install-skills.py uninstall "$SKILLS"
```

Uninstall removes the recorded sections and the managed shared copy. It preserves unrelated edits to the domain files, cached binaries and review data. To change the selection or version, uninstall first and then install again. The installer refuses unmanaged destinations, links, missing selected skills, and changes to managed sections or shared files. Preserve any local edits and reconcile the reported conflict before retrying. Avoid editing the files during installation.

To check the workflow without writing to the original skills, run `python3 examples/test-skill-install.py "$SKILLS"` against a directory containing all four domain skills. It reads their entrypoints and exercises the installer on temporary copies only.

## product-concepts

> When a shared visual decision is requested and `wedjat` is available, read the product concepts section of the Wedjat skill’s `references/workflows.md` before authoring. For multiple directions or a flow, replace legacy rule 3’s walkthrough video with one self-paced `overview` from the coordinator. Introduce the idea, show one still and a short explanation per direction, and invite an optional overall note via **Send feedback** before details. Keep explicitly requested videos separate. Give every screen or placement its own item and short question, including editor, Profile, trip and members. Reuse direction IDs. Reserve Preview (`wedjat-screen`) for reachable states of that screen, matching product controls such as Looks and Customize. Keep edits across state and theme changes. Declare supported themes with `wedjat-theme`. Remove duplicate review UI. The live link takes priority over legacy rule 5’s inline presentation and HTML link. Lead the private reply with a tappable Wedjat invitation and put the decision prompts in the review. In T3 Code, use the reviewer-link helper to watch automatically for submissions. Save deliverables privately and share separate HTML only on request. Stop temporary dev servers and leave Wedjat running. Record submitted choices and outstanding requests separately. Implementation requires a separate instruction.

## usability-review

> For shared triage with `wedjat`, publish each verified finding with its evidence, basis and verification steps alongside the report. Use submitted selections from the designated human to scope follow-up. Publish each fix as a linked change with matched before and after evidence for a new decision. Keep PR and merge authorization separate.

## first-use-testing

> If a human review is requested, use `wedjat` after independent attempts to present sanitized observations and suggested responses. Keep participants away from the comparison, success checks and recommendations. Separate simulation, human observations and untested outcomes. Retest changed surfaces with fresh participants.

## project-personas

> When a role-based design decision needs shared review, use `wedjat` to compare options in anonymized scenarios. Label hypotheses, coverage and dissent. Keep cards, source evidence and private success checks with the coordinator. Leave the decision to the human and skip publication for card creation alone.
