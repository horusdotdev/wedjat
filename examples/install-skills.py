"""Install Wedjat and opt-in integrations into an explicit, existing skills directory."""

import argparse
import hashlib
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1] / "skills" / "wedjat"
DOMAINS = ("product-concepts", "usability-review", "first-use-testing", "project-personas")
RECEIPT = ".wedjat-install.json"
START = "<!-- wedjat:start -->"
END = "<!-- wedjat:end -->"


def inventory(folder):
    files = {}
    for path in folder.rglob("*"):
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            raise ValueError(f"Unexpected link or special file in {folder}")
        name = path.relative_to(folder).as_posix()
        if name != RECEIPT:
            files[name] = None if path.is_dir() else hashlib.sha256(path.read_bytes()).hexdigest()
    return files


def plan_patch(root, shared, name, remove):
    path = root / name / "SKILL.md"
    if path.parent.is_symlink() or path.is_symlink() or not path.is_file() or path.stat().st_nlink != 1:
        raise ValueError(f"Expected an existing, unlinked skill file at {path}")
    before = path.read_bytes()
    text = before.decode("utf-8")
    front = text.replace("\r\n", "\n").split("---\n", 2)
    if len(front) != 3 or front[0] or f"name: {name}" not in front[1].splitlines():
        raise ValueError(f"Unexpected skill name or frontmatter at {path}")

    # The reviewed text in the reference is the single source for the four patches.
    reference = (shared / "references" / "integrations.md").read_text(encoding="utf-8")
    match = re.search(rf"^## {name}\n\n> (.+)$", reference, re.MULTILINE)
    if not match:
        raise ValueError(f"Missing integration text for {name}")
    newline = "\r\n" if text.startswith("---\r\n") else "\n"
    block = newline.join(("", "", START, "## Optional Wedjat review", "", match[1], END, ""))
    if remove:
        if text.count(START) != 1 or text.count(END) != 1 or text.count(block) != 1:
            raise ValueError(f"Integration changed in {path}. Preserve your edits before removing it.")
        after = text.replace(block, "")
    else:
        if START in text or END in text:
            raise ValueError(f"An unmanaged integration already exists in {path}")
        after = text + block
    return path, before, after.encode("utf-8")


def apply(root, remove, names, dry_run):
    shared = root / "wedjat"
    if root.is_symlink() or not root.is_dir() or shared.is_symlink():
        raise ValueError("Use an existing skills directory and a non-symlink Wedjat destination.")
    if SOURCE == root.resolve() or SOURCE in root.resolve().parents:
        raise ValueError("Choose a destination outside the source skill.")

    installed = shared.exists()
    if installed:
        receipt = shared / RECEIPT
        if not receipt.is_file() or receipt.is_symlink():
            raise ValueError(f"Refusing to replace or remove an unmanaged installation at {shared}")
        state = json.loads(receipt.read_bytes())
        if not isinstance(state, dict) or state.get("files") != inventory(shared):
            raise ValueError(f"Installed files changed in {shared}. Preserve your edits first.")
        previous = state.get("domains")
        if not isinstance(previous, list) or previous != [n for n in DOMAINS if n in previous]:
            raise ValueError("Invalid Wedjat installation receipt.")
        if not remove and (names != previous or state["files"] != inventory(SOURCE)):
            raise ValueError("Different installation found. Uninstall it before changing the selection or version.")
        names = previous
    elif remove:
        print("Wedjat is already absent.")
        return

    patches = [plan_patch(root, shared if installed else SOURCE, name, installed) for name in names]
    if installed and not remove:
        print("The requested installation is already present.")
        return

    action = "Remove" if remove else "Install"
    print(f"{action} {shared}")
    for path, _, _ in patches:
        print(f"{action} Wedjat section in {path}")
    if dry_run:
        return

    # Stage every change on the destination filesystem. Keep originals for rollback.
    with tempfile.TemporaryDirectory(prefix=".wedjat-", dir=root) as temp:
        stage = Path(temp)
        bundle = stage / "wedjat"
        if not remove:
            state = {"files": inventory(SOURCE), "domains": names}
            shutil.copytree(SOURCE, bundle)
            if inventory(bundle) != state["files"]:
                raise ValueError("The shared skill changed during installation. Retry after saving.")
            (bundle / RECEIPT).write_text(json.dumps(state), encoding="utf-8")
        for index, (path, before, after) in enumerate(patches):
            backup, updated = stage / f"old-{index}", stage / f"new-{index}"
            shutil.copy2(path, backup)
            updated.write_bytes(after)
            shutil.copymode(path, updated)
            if backup.read_bytes() != before:
                raise ValueError(f"Concurrent edit in {path}. Retry after saving.")
        changed = []
        try:
            for index, (path, before, _) in enumerate(patches):
                if path.read_bytes() != before:
                    raise ValueError(f"Concurrent edit in {path}. Retry after saving.")
                (stage / f"new-{index}").replace(path)
                changed.append((stage / f"old-{index}", path))
            if remove:
                if inventory(shared) != state["files"]:
                    raise ValueError("Installed skill changed during removal. Preserve your edits first.")
                shared.rename(bundle)
            else:
                if shared.exists() or shared.is_symlink():
                    raise ValueError("A Wedjat installation appeared while preparing the changes.")
                bundle.rename(shared)
        except BaseException:
            for backup, path in reversed(changed):
                backup.replace(path)
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("install", "uninstall"))
    parser.add_argument("directory", type=Path)
    parser.add_argument("--integrate", nargs="+", choices=(*DOMAINS, "all"), default=[])
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if args.action == "uninstall" and args.integrate:
        parser.error("Uninstall removes the integrations recorded by this installation.")
    names = [name for name in DOMAINS if "all" in args.integrate or name in args.integrate]
    apply(args.directory, args.action == "uninstall", names, args.dry_run)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        sys.exit(f"wedjat: {error}")
