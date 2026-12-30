# Install Wedjat and optional domain integrations

Only install when requested. Use Python 3.9 or newer from a trusted Wedjat checkout. Run these commands from the repository root. Set `SKILLS` to an existing skills directory recognized by the host. The installer has no default destination.

```sh
SKILLS="$HOME/.agents/skills"
python3 examples/install-skills.py install "$SKILLS" --dry-run
python3 examples/install-skills.py install "$SKILLS"
```

This installs only the shared Wedjat skill. Installation runs offline. The v0.1.2 pin requires a verified local cache. Reload the host’s skills after installation.

## Wedjat-first product concepts

The standalone Wedjat-first `product-concepts` skill completely replaces the legacy skill of the same name. It is distributed separately. Install shared Wedjat as above, without `--integrate product-concepts` or `--integrate all`. If a previous installation added the optional paragraph, [uninstall it](#undo-or-update) first. Back up the original `product-concepts` directory outside the host’s skill search path, then copy the replacement into the vacant location and reload skills.

The installer manages only the shared skill and optional paragraphs. To undo the manual replacement, move the copied skill aside and restore the backup.

## Optional integrations for existing skills

To keep a legacy `product-concepts` skill, add the small [integration paragraph](#product-concepts) instead of copying the replacement. Choose integrations at installation time. For example, to patch all four existing skills, use these commands in place of the shared-only install.

```sh
python3 examples/install-skills.py install "$SKILLS" --integrate all --dry-run
python3 examples/install-skills.py install "$SKILLS" --integrate all
```

Replace `all` with space-separated names to select a subset. For example, use `--integrate usability-review first-use-testing project-personas` alongside the complete product-concepts replacement. Each selected skill must already have its own regular `SKILL.md` file with matching frontmatter.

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
