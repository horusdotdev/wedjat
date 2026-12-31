"""Plan releases from package.json and publish only verified, complete drafts."""

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

REPO = "horusdotdev/wedjat"
TARGETS = ("darwin-arm64", "linux-x64")


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def stable(version):
    if not re.fullmatch(r"(?:0|[1-9][0-9]*)(?:\.(?:0|[1-9][0-9]*)){2}", version):
        raise ValueError(f"Expected a stable MAJOR.MINOR.PATCH version, got {version!r}")
    return tuple(map(int, version.split(".")))


def should_publish(version, env):
    current = stable(version)
    if env["GITHUB_EVENT_NAME"] == "workflow_dispatch":
        return env.get("REQUEST_PUBLISH") == "true"
    if env["GITHUB_EVENT_NAME"] != "push":
        raise ValueError("Unexpected event")
    before = env["BEFORE"]
    if not re.fullmatch("[0-9a-f]{40}", before) or before == "0" * 40:
        raise ValueError("Missing previous main revision. Use a manual run.")
    previous = json.loads(command("git", "show", f"{before}:package.json"))["version"]
    if current < stable(previous):
        raise ValueError("Refusing to release a version downgrade")
    return version != previous


def release_files(version):
    directory = Path("dist/release")
    names = [f"wedjat-v{version}-{target}" for target in TARGETS]
    files = [directory / name for name in [*names, "manifest.json", "SHA256SUMS"]]
    if set(directory.iterdir()) != set(files) or any(p.is_symlink() for p in files):
        raise ValueError("Unexpected or missing release files")
    digests = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files}
    sums = "".join(f"{digests[p.name]}  {p.name}\n" for p in files[:-1])
    if files[-1].read_text() != sums:
        raise ValueError("Release checksums differ from the assembled files")
    return digests


def publish(version, sha):
    tag = "v" + version
    digests = release_files(version)
    api = f"repos/{REPO}"
    current = command("gh", "api", f"{api}/contents/package.json?ref=main",
                      "--jq", ".content | @base64d | fromjson | .version")
    if version != current:
        raise ValueError("The version on main changed while building")
    latest = command("gh", "api", f"{api}/releases/latest", "--jq", ".tag_name")
    if latest == tag:
        print(f"{tag} is already public. Preserving its assets.")
        return
    if not latest.startswith("v") or stable(latest[1:]) >= stable(version):
        raise ValueError(f"Refusing to supersede {latest} with {tag}")
    refs = json.loads(command("gh", "api", f"{api}/git/matching-refs/tags/{tag}"))
    if any(ref["ref"] == f"refs/tags/{tag}" for ref in refs):
        raise ValueError(f"Tag {tag} already exists. Inspect it before retrying.")

    # Use the draft's ID for verification and publication. Never clobber files
    # or delete an earlier draft on a failed upload or an interrupted run.
    command("gh", "release", "create", tag, "--repo", REPO, "--draft", "--target", sha,
            "--title", f"Wedjat {version}", "--generate-notes",
            *(f"dist/release/{name}" for name in digests))
    draft = json.loads(command("gh", "release", "view", tag, "--repo", REPO,
                               "--json", "databaseId,isDraft,targetCommitish,assets"))
    if not draft["isDraft"] or draft["targetCommitish"] != sha:
        raise ValueError("Unexpected release target")
    uploaded = {a["name"]: a["digest"] for a in draft["assets"] if a["state"] == "uploaded"}
    if uploaded != {name: "sha256:" + digest for name, digest in digests.items()}:
        raise ValueError("GitHub assets did not match. Leaving the draft unpublished.")
    url = command("gh", "api", "--method", "PATCH", f"{api}/releases/{draft['databaseId']}",
                  "-F", "draft=false", "-f", "make_latest=true", "--jq", ".html_url")
    print(f"Published {url}")


def main(action):
    if os.environ["GITHUB_REPOSITORY"] != REPO or os.environ["GITHUB_REF"] != "refs/heads/main":
        raise ValueError("Only the Wedjat main branch can release")
    version = json.loads(Path("package.json").read_text())["version"]
    stable(version)
    if action == "plan":
        enabled = should_publish(version, os.environ)
        print(f"Wedjat {version}: " + ("publish" if enabled else "verification only"))
        with open(os.environ["GITHUB_OUTPUT"], "a") as output:
            print(f"version={version}", file=output)
            print(f"publish={str(enabled).lower()}", file=output)
    elif action == "publish":
        publish(version, os.environ["GITHUB_SHA"])
    else:
        raise ValueError("Expected plan or publish")


if __name__ == "__main__":
    main(sys.argv[1])
