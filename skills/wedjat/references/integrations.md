# Optional legacy integrations

## Automatic setup

Use the [Wedjat setup guide](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md) or `docs/agents/setup.md` in your trusted checkout. The runner includes its guides. No skill installation or patches are required.

## Manual installation

For a host that needs a local skill entry point, run these commands from a trusted checkout with Python 3.9 or newer. Set `SKILLS` to an existing skills directory recognized by that host.

```sh
SKILLS="$HOME/.agents/skills"
python3 examples/install-skills.py install "$SKILLS" --dry-run
python3 examples/install-skills.py install "$SKILLS"
```

## Optional integrations for existing skills

For skills without built-in Wedjat support, select legacy patches by name at installation time. Skip `--integrate first-use-testing` if that skill already uses participant links. For example, to patch only a legacy persona skill, run these commands in place of the shared-only install.

```sh
python3 examples/install-skills.py install "$SKILLS" --integrate project-personas --dry-run
python3 examples/install-skills.py install "$SKILLS" --integrate project-personas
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

> For a Wedjat review, follow the [standalone setup guide](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md), then read `"$WEDJAT" docs product-concepts` and `"$WEDJAT" docs operations`. Publish a live walkthrough for each interactive overview direction. Each waits for the reviewer to press **Play**. Follow the private handoff guide.

## usability-review

> For a Wedjat audit, follow the [standalone setup guide](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md), then read `"$WEDJAT" docs usability-review` and `"$WEDJAT" docs operations`. Use the live review for triage and linked fixes.

## first-use-testing

> For Wedjat evidence, the coordinator follows the [standalone setup guide](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md), then reads `"$WEDJAT" docs first-use-testing` and `"$WEDJAT" docs operations`. Keep participant links separate from reviewer invitations.

## project-personas

> For scenario comparisons, follow the [standalone setup guide](https://github.com/horusdotdev/wedjat/blob/main/docs/agents/setup.md), then read `"$WEDJAT" docs project-personas` and `"$WEDJAT" docs operations`.
