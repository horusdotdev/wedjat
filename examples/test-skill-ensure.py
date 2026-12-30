"""Exercise both skills' local Wedjat setup without using the user's installation."""

import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
VERSION = json.loads((REPO / "package.json").read_text())["version"]
OS = platform.system().lower()
ARCH = {"aarch64": "arm64", "x86_64": "x64"}.get(platform.machine(), platform.machine())
TARGET = f"{OS}-{ARCH}"


def check(home):
    source = home / ".t3/projects/wedjat"
    local = source / "dist" / ("v" + VERSION.replace(".", "")) / "local"
    local.mkdir(parents=True)
    bundle = source / "skills/wedjat"
    shutil.copytree(REPO / "skills/wedjat", bundle)
    expected_skill = (bundle / "SKILL.md").read_bytes()
    (source / "examples").mkdir()
    shutil.copy(REPO / "examples/install-skills.py", source / "examples")
    shutil.copy(REPO / "package.json", source)
    runner = local / "wedjat"
    runner.write_text(f'#!/bin/sh\n[ "$1" = --version ] || exit 1\necho {VERSION}\n#' + " " * 256)
    runner.chmod(0o700)
    payload = runner.read_bytes()
    digest = hashlib.sha256(payload).hexdigest()
    asset = dict(name=f"wedjat-v{VERSION}-{TARGET}", os=OS, arch=ARCH,
                 size=len(payload), sha256=digest)
    receipt = local / "verified.json"
    receipt.write_text(json.dumps(dict(version=VERSION, asset=asset)))

    skills = home / "my skills"
    shared = skills / "wedjat"
    domains = ("product-concepts", "usability-review")
    for name in domains:
        (skills / name).mkdir(parents=True)
        (skills / name / "SKILL.md").write_text(name)
    cache = home / "private cache"
    binary = cache / f"v{VERSION}" / TARGET / "wedjat"
    app = home / "unrelated app"
    app.mkdir()
    tools = home / "bin"
    tools.mkdir()
    for name in ("gh", "vp", "bun"):
        tool = tools / name
        tool.write_text('#!/bin/sh\n: > "$HOME/unexpected fetch or build"\nexit 1\n')
        tool.chmod(0o700)
    env = dict(HOME=str(home), PATH=f"{tools}:{os.environ['PATH']}", WEDJAT_CACHE_DIR=str(cache))

    def run(helper=bundle, fails=False, **options):
        result = subprocess.run(
            ["sh", helper / "scripts/ensure.sh", skills], env={**env, **options},
            cwd=app, text=True, capture_output=True, timeout=20,
        )
        if fails:
            assert result.returncode and result.stderr and not result.stdout, result
            return
        assert result.returncode == 0 and result.stdout == f"{binary}\n", result
        assert binary.read_bytes() == payload and os.access(binary, os.X_OK)
        assert (binary.parent / "sha256").read_text().strip() == digest
        assert (shared / "SKILL.md").read_bytes() == expected_skill

    # Both domains can start from an empty installation at the same time.
    with ThreadPoolExecutor(max_workers=2) as pool:
        attempts = [pool.submit(run) for _ in domains]
        for attempt in attempts:
            attempt.result()
    stamp = binary.stat().st_mtime_ns
    run(shared, WEDJAT_SHA256=digest)
    run(shared, fails=True, WEDJAT_SHA256="0" * 64)
    shutil.rmtree(shared)
    run()
    assert binary.stat().st_mtime_ns == stamp

    moved = source.rename(home / "alternate checkout")
    run(shared)  # A healthy cache must work independently of the checkout.
    binary.unlink()
    run(shared, WEDJAT_SOURCE_DIR=str(moved))
    shutil.rmtree(cache)
    run(shared, WEDJAT_SOURCE_DIR=str(moved))
    moved.rename(source)

    # Never execute bytes that disagree with the cache or build receipt.
    marker = home / "unexpected execution"
    unsafe = f'#!/bin/sh\n: > "{marker}"\necho {VERSION}\n#'.encode().ljust(len(payload))
    binary.chmod(0o700)
    binary.write_bytes(unsafe)
    run(shared, fails=True)
    shutil.rmtree(cache)
    runner.write_bytes(unsafe)
    run(shared, fails=True)
    assert not marker.exists() and not binary.exists()
    runner.write_bytes(payload)
    run(shared, fails=True, WEDJAT_SHA256="0" * 64)
    assert not binary.exists()
    receipt.write_text(json.dumps(dict(version="0.0.0", asset=asset)))
    run(shared, fails=True)
    assert not binary.exists()

    # No prebuilt runner. Build in the trusted checkout and require verification.
    receipt.write_text(json.dumps(dict(version=VERSION, asset=asset)))
    local.rename(home / "verified")
    (source / "node_modules").mkdir()
    (tools / "vp").write_text(
        '#!/bin/sh\nset -eu\n[ "$PWD" = "$HOME/.t3/projects/wedjat" ]\n'
        '[ "$*" = "run build" ]\ncp "$HOME/verified/wedjat" dist/wedjat\n'
    )
    (tools / "bun").write_text(
        '#!/bin/sh\nset -eu\n[ "$2" = verify ]\n'
        'cmp "$4" "$HOME/verified/wedjat"\ncp -R "$HOME/verified" "$3"\n'
    )
    run(shared)
    assert receipt.is_file()

    shutil.rmtree(shared)
    shared.mkdir()
    custom = shared / "SKILL.md"
    custom.write_text("locally maintained")
    run(fails=True)
    assert custom.read_text() == "locally maintained"
    assert all((skills / name / "SKILL.md").read_text() == name for name in domains)
    assert not (home / "unexpected fetch or build").exists()
    assert not list(app.iterdir())


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Run python3 examples/test-skill-ensure.py without optimization.")
    with tempfile.TemporaryDirectory(prefix="wedjat ensure ") as tmp:
        check(Path(tmp).resolve())
    print("Verified concurrent setup, offline reuse, recovery, integrity and local edit protection.")
