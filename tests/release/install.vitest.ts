import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { version } from "../../package.json";

const installer = resolve("scripts/install.sh");
const platform = `${process.platform}-${process.arch}`;
let home: string;
let bin: string;
let link: string;
let env: NodeJS.ProcessEnv;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "wedjat install "));
  bin = join(home, ".local/bin");
  link = join(bin, "wedjat");
  env = { HOME: home, PATH: `${home}:${bin}:/bin:/usr/bin`, WEDJAT_HOME: join(home, "reviews") };
  writeFileSync(
    join(home, "curl"),
    `#!/bin/sh
set -eu
[ "$1 $2 $3 $4 $5 $6" = "-q --proto =https --proto-redir =https -fsSL" ]
shift 10
base=https://github.com/horusdotdev/wedjat/releases
echo "$1" >> "$HOME/requests"
case "$1" in
  "$base/latest/download/SHA256SUMS"|"$base/download/v$PIN/SHA256SUMS")
    cat "$HOME/SHA256SUMS" ;;
  "$base/download/v$PIN/wedjat-v$PIN-${platform}")
    [ "$2" = -o ]
    if [ -n "\${FAIL_DOWNLOAD:-}" ]; then printf partial > "$3"; exit 18; fi
    cp "$HOME/asset" "$3" ;;
  *) exit 22 ;;
esac
`,
    { mode: 0o700 },
  );
});

afterEach(() => rmSync(home, { force: true, recursive: true }));

function publish(pin = version, bytes: string | Buffer = `#!/bin/sh\necho '${pin}'\n`) {
  env.PIN = pin;
  writeFileSync(join(home, "asset"), bytes);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const row = `${digest}  wedjat-v${pin}-${platform}\n`;
  writeFileSync(join(home, "SHA256SUMS"), row);
  return row;
}

function run(cmd: string, ...args: string[]) {
  return spawnSync(cmd, args, { env, cwd: home, encoding: "utf8", timeout: 20_000 });
}
const install = (...args: string[]) => run("/bin/sh", installer, ...args);

test("installs a verified pin, reuses it and refuses downgrade, changed bytes and unsafe pins", () => {
  publish("1.2.10");
  const first = install("--version", "1.2.10");
  expect(first.status, first.stderr).toBe(0);
  expect(first.stdout.trim()).toBe(link);
  expect(readFileSync(join(home, "requests"), "utf8")).toContain("/download/v1.2.10/SHA256SUMS");
  const previous = readlinkSync(link);
  env.FAIL_DOWNLOAD = "1";
  expect(install().status).toBe(0);
  publish("1.2.9");
  expect(install().stderr).toContain("downgrade");
  publish("1.2.10", "modified");
  expect(install().stderr).toContain("checksum changed");
  env.PIN = "0.1.12";
  expect(install("--version", "0.1.12").stderr).toContain("does not match");
  for (const pin of ["../1.2.3", "1.2.3\n", "0.01.12", "0.1.12-pre"]) {
    expect(install("--version", pin).status).toBe(1);
  }
  expect(readlinkSync(link)).toEqual(previous);
});

test("rejects bad checksums before execution, wrong versions, and legacy builds", () => {
  const marker = join(home, "executed");
  const row = publish();
  const script = `#!/bin/sh\n: > "${marker}"\necho wrong\n`;
  writeFileSync(join(home, "asset"), script);
  for (const data of [
    "",
    row,
    row + row,
    row + row.replace(/^\w+/, "bad"),
    row.replace(platform, "other"),
  ]) {
    writeFileSync(join(home, "SHA256SUMS"), data);
    expect(install().status).toBe(1);
    expect(existsSync(marker)).toBe(false);
  }
  publish(version, script);
  expect(install().stderr).toContain("unexpected executable version");
  expect(existsSync(marker)).toBe(true);
  publish("0.1.1");
  expect(install().stderr).toContain("0.1.12 or later");
  expect(existsSync(link)).toBe(false);
});

test("preserves unrelated files, symlinks and modified installs", () => {
  publish();
  mkdirSync(bin, { recursive: true });
  writeFileSync(link, "unrelated");
  expect(install().stderr).toContain("refusing to overwrite");
  expect(readFileSync(link, "utf8")).toBe("unrelated");
  rmSync(link);
  symlinkSync("external", link);
  expect(install().stderr).toContain("unmanaged");
  expect(readlinkSync(link)).toBe("external");
  rmSync(link);
  expect(install().status).toBe(0);
  const target = join(bin, readlinkSync(link));
  rmSync(target);
  writeFileSync(target, "other", { mode: 0o700 });
  expect(install().stderr).toContain("SHA-256 mismatch");
});

test("compiled CLI through PATH checks without installing, recovers from interrupted update and switches atomically", () => {
  const exe = process.env.WEDJAT_TEST_BINARY
    ? resolve(process.env.WEDJAT_TEST_BINARY)
    : join(home, "compiled");
  if (!process.env.WEDJAT_TEST_BINARY) {
    execFileSync("bun", [
      "build",
      "--compile",
      "src/runtime/cli.ts",
      "--asset",
      "scripts/install.sh",
      "--outfile",
      exe,
    ]);
  }
  publish(version, readFileSync(exe));
  expect(run(exe, "update").stderr).toContain("unmanaged");
  expect(run(exe, "update", "--help").stdout).toContain("--check");
  expect(run(exe, "update", "--force").status).toBe(1);
  expect(existsSync(join(home, "requests"))).toBe(false);
  const custom = join(home, "my bin");
  env.WEDJAT_BIN_DIR = custom;
  const first = install();
  expect(first.status, first.stderr).toBe(0);
  link = first.stdout.trim();
  expect(link).toBe(join(custom, "wedjat"));
  delete env.WEDJAT_BIN_DIR;
  env.PATH = custom + ":" + env.PATH;
  const previous = readlinkSync(link);
  const current = run("wedjat", "update");
  expect(current.stdout, current.stderr).toContain("is up to date");
  publish("99.0.0");
  const check = run("wedjat", "update", "--check");
  expect(check.stdout, check.stderr).toContain("Update available: 99.0.0");
  expect(readlinkSync(link)).toBe(previous);
  env.FAIL_DOWNLOAD = "1";
  expect(run("wedjat", "update").status).toBe(1);
  expect(readlinkSync(link)).toBe(previous);
  delete env.FAIL_DOWNLOAD;
  const updated = run("wedjat", "update");
  expect(updated.status, updated.stderr).toBe(0);
  expect(run("wedjat", "--version").stdout.trim()).toBe("99.0.0");
  expect(run(join(custom, previous), "--version").stdout.trim()).toBe(version);
  expect(run(join(custom, previous), "update").stderr).toContain("not the active");
  expect(existsSync(bin)).toBe(false);
  expect(existsSync(env.WEDJAT_HOME!)).toBe(false);
}, 60_000);
