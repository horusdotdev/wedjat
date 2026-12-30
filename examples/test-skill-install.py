"""Exercise the installer on temporary copies of the four domain skill entrypoints."""

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

INSTALLER = Path(__file__).with_name("install-skills.py")
NAMES = ("product-concepts", "usability-review", "first-use-testing", "project-personas")


def check(source, root):
    def run(action, *args, fails=False):
        result = subprocess.run(
            [sys.executable, INSTALLER, action, root, *args],
            capture_output=True, text=True,
        )
        if result.returncode != int(fails) or (fails and not result.stderr.startswith("wedjat:")):
            raise AssertionError(f"Unexpected result for {action} {args}: {result.stderr}")

    def snapshot():
        return {p: (p.read_bytes(), p.stat().st_mode) for p in root.rglob("*") if p.is_file()}

    paths = [root / name / "SKILL.md" for name in NAMES]
    for path in paths:
        path.parent.mkdir()
        shutil.copyfile(source / path.relative_to(root), path)
    shared = root / "wedjat"
    original = snapshot()
    all_skills = ("--integrate", "all")
    run("install", *all_skills, "--dry-run")
    assert snapshot() == original and not shared.exists()
    run("install")
    assert (shared / "SKILL.md").is_file() and (shared / "scripts/bootstrap.sh").is_file()
    assert all(path.read_bytes() == original[path][0] for path in paths)
    run("uninstall")
    assert snapshot() == original and not shared.exists()

    run("install", *all_skills)
    installed = snapshot()
    for path in paths:
        data = path.read_bytes()
        assert data.startswith(original[path][0]) and data.count(b"<!-- wedjat:start -->") == 1
        assert b"`wedjat`" in data[len(original[path][0]):]
    run("install", *all_skills)
    run("uninstall", "--dry-run")
    assert snapshot() == installed

    for path in (*paths, shared / "SKILL.md"):
        data = installed[path][0]
        # A domain's own text can mention Wedjat before the managed paragraph.
        offset = data.index(b"<!-- wedjat:end -->") if path in paths else len(data)
        path.write_bytes(data[:offset] + b"Local edit\n" + data[offset:])
        edited = snapshot()
        run("uninstall", fails=True)
        assert snapshot() == edited
        path.write_bytes(data)
    run("uninstall")
    run("uninstall")
    assert snapshot() == original and not shared.exists()

    # Preserve CRLF, a missing final newline and edits outside the managed section.
    path = paths[0]
    content = original[path][0].replace(b"\r\n", b"\n").replace(b"\n", b"\r\n").rstrip()
    path.write_bytes(content)
    path.chmod(0o600)
    run("install", "--integrate", NAMES[0])
    assert all(p.read_bytes() == original[p][0] for p in paths[1:])
    path.write_bytes(path.read_bytes().replace(content, content + b"\r\nLocal edit"))
    run("uninstall")
    assert path.read_bytes() == content + b"\r\nLocal edit" and path.stat().st_mode & 0o777 == 0o600

    paths[-1].unlink()
    before = snapshot()
    run("install", *all_skills, fails=True)
    assert snapshot() == before and not shared.exists()
    paths[-1].symlink_to(paths[0])
    before = snapshot()
    run("install", *all_skills, fails=True)
    assert snapshot() == before and paths[-1].is_symlink() and not shared.exists()
    shared.mkdir()
    run("install", fails=True)
    run("uninstall", fails=True)
    assert shared.is_dir()


if __name__ == "__main__":
    if len(sys.argv) != 2 or not __debug__:
        sys.exit("Run python3 examples/test-skill-install.py SKILLS_DIRECTORY")
    with tempfile.TemporaryDirectory(prefix="wedjat-skill-test-") as directory:
        check(Path(sys.argv[1]), Path(directory))
    print("Verified dry runs, selective and full installation, removal, replay and conflict handling.")
