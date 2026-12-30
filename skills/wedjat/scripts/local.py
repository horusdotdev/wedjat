"""Cold setup for the unpublished native build. bootstrap.sh verifies staged bytes."""

import fcntl
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path


def install(source, root):
    if not (root / "wedjat").exists():
        subprocess.run(
            [sys.executable, "-I", source / "examples/install-skills.py", "install", root],
            check=True,
        )


def stage(source, work, version, system, arch):
    local = source / "dist" / ("v" + version.replace(".", "")) / "local"
    if not local.exists():
        if not (source / "node_modules").is_dir() or not all(shutil.which(x) for x in ("vp", "bun")):
            raise ValueError(
                f"No verified build at {local}. Install Bun and Vite+, then run "
                f"vp install --frozen-lockfile in {source} and retry."
            )
        subprocess.run(["vp", "run", "build"], cwd=source, check=True)
        subprocess.run(
            ["bun", "scripts/release/release.ts", "verify", local, "dist/wedjat"],
            cwd=source,
            check=True,
        )

    receipt = local / "verified.json"
    binary = local / "wedjat"
    for path in (receipt, binary):
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Missing or unsafe local build file at {path}")
    name = f"wedjat-v{version}-{system}-{arch}"
    record = json.loads(receipt.read_bytes())
    digest = record["asset"]["sha256"]
    expected = dict(name=name, os=system, arch=arch, size=binary.stat().st_size, sha256=digest)
    if record != dict(version=version, asset=expected) or not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError(f"Invalid local verification receipt for {name}")
    shutil.copyfile(binary, work / name)
    (work / "SHA256SUMS").write_text(f"{digest}  {name}\n", encoding="ascii")


def main(command, checkout, destination, version, *target):
    source = Path(checkout)
    if not source.is_absolute() or not (source / "package.json").is_file():
        raise ValueError(f"Set WEDJAT_SOURCE_DIR to a trusted Wedjat checkout (missing {source})")
    # Concurrent starts from different domain skills share one install/build.
    with (source / "package.json").open() as package:
        fcntl.flock(package, fcntl.LOCK_EX)
        info = json.load(package)
        if info["name"] != "wedjat" or info["version"] != version:
            raise ValueError(f"Expected a Wedjat {version} checkout at {source}")
        if command == "install":
            if not (source / "skills/wedjat/scripts/ensure.sh").is_file():
                raise ValueError(f"Missing Wedjat setup helper at {source}")
            install(source, Path(destination))
        elif command == "stage":
            stage(source, Path(destination), version, *target)
        else:
            raise ValueError("Expected install or stage")


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except (OSError, ValueError, TypeError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"wedjat: {error}")
