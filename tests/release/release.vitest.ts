import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";
import { version } from "../../package.json";

const bootstrap = resolve("skills/wedjat/scripts/bootstrap.sh");
const release = resolve("scripts/release/release.ts");
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
let root: string;
let output: string;
let cache: string;
let bin: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wedjat release "));
  output = join(root, "release");
  cache = join(root, "cache");
  bin = join(root, "bin");
  mkdirSync(bin);
  symlinkSync(resolve("tests/release/gh"), join(bin, "gh"));
});

afterEach(() => rmSync(root, { force: true, recursive: true }));

function fixture(target = "darwin-arm64", pin = version) {
  const name = `wedjat-v${pin}-${target}`;
  const env = {
    PATH: `${bin}:/usr/bin:/bin:/sbin`,
    WEDJAT_CACHE_DIR: cache,
    FIXTURE: root,
    GH_CASE: "success",
    VERSION: pin,
    ASSET: name,
  };
  return {
    env,
    name,
    path: join(output, name),
    installed: join(cache, "v" + pin, target, "wedjat"),
    run: (extra: NodeJS.ProcessEnv = {}) =>
      spawnSync("/bin/sh", [bootstrap, pin], {
        env: { ...env, ...extra },
        encoding: "utf8",
      }),
  };
}

function mockRelease(target = "darwin-arm64", pin = version, reported = pin) {
  const { name, path } = fixture(target, pin);
  const [os, arch] = target.split("-");
  writeFileSync(
    join(bin, "uname"),
    `#!/bin/sh
if [ "$1" = -s ]; then echo ${os === "darwin" ? "Darwin" : "Linux"}
else echo ${arch === "x64" ? "x86_64" : os === "linux" ? "aarch64" : "arm64"}; fi
`,
    { mode: 0o755 },
  );
  mkdirSync(output, { recursive: true });
  const script = `#!/bin/sh\n[ "$1" = --version ] || exit 1\necho 'wedjat ${reported}'\n`;
  writeFileSync(path, script);
  writeFileSync(join(output, "SHA256SUMS"), `${sha256(script)}  ${name}\n`);
  return fixture(target, pin);
}

function pack(...args: string[]) {
  return spawnSync("bun", [release, ...args], { encoding: "utf8" });
}

test("verifies and assembles a native Bun build, then installs those exact bytes", () => {
  const source = join(root, "fixture.ts");
  const exe = process.env.WEDJAT_TEST_BINARY || join(root, "wedjat");
  const verified = join(root, "verified");
  if (!process.env.WEDJAT_TEST_BINARY) {
    writeFileSync(
      source,
      `if (process.argv[2] === "--version") console.log("${version}");
       else if (process.argv[2] === "run") console.log((await Bun.stdin.text()).includes("wedjat.resume"));
       else process.exit(1);`,
    );
    execFileSync("bun", ["build", "--compile", source, "--outfile", exe]);
  }
  const check = pack("verify", verified, exe);
  expect(check.status, check.stderr).toBe(0);
  expect(pack("assemble", output, verified, verified).stderr).toContain("Duplicate release target");
  expect(existsSync(output)).toBe(false);
  const result = pack("assemble", output, verified);
  expect(result.status, result.stderr).toBe(0);
  const f = fixture(`${process.platform}-${process.arch}`);
  const manifest = readFileSync(join(output, "manifest.json"), "utf8");
  const digest = sha256(readFileSync(exe));
  expect(JSON.parse(manifest)).toEqual({
    version,
    tag: "v" + version,
    assets: [
      {
        name: f.name,
        os: process.platform,
        arch: process.arch,
        sha256: digest,
        size: statSync(exe).size,
      },
    ],
  });
  expect(readFileSync(join(output, "SHA256SUMS"), "utf8")).toEqual(
    `${digest}  ${f.name}\n${sha256(manifest)}  manifest.json\n`,
  );
  expect(pack("assemble", output, verified).stderr).toContain("already exists");
  const installed = f.run({ WEDJAT_SHA256: digest });
  expect(installed.status, installed.stderr).toBe(0);
  expect(installed.stdout.trim()).toBe(f.installed);
  expect(sha256(readFileSync(f.installed))).toBe(digest);

  const copy = join(verified, "wedjat");
  chmodSync(copy, 0o700);
  writeFileSync(copy, "modified", { flag: "a" });
  expect(pack("assemble", join(root, "other"), verified).stderr).toContain("receipt mismatch");
}, 60_000);

test("rejects scripts, foreign builds, absent receipts and empty releases", () => {
  const fake = join(root, "wedjat");
  writeFileSync(fake, "#!/bin/sh\nexit 0", { mode: 0o700 });
  expect(pack("verify", output, fake).stderr).toContain("Unsupported executable");
  const header = Buffer.alloc(64);
  if (process.platform === "darwin") {
    header.write("7f454c460201", "hex");
    header.writeUInt16LE(3, 16);
    header.writeUInt16LE(62, 18);
  } else {
    header.write("cffaedfe0c000001", "hex");
    header.writeUInt32LE(2, 12);
  }
  writeFileSync(fake, header);
  expect(pack("verify", output, fake).stderr).toContain("native platform");
  expect(pack("assemble", output, root).stderr).toContain("verified.json");
  expect(pack("assemble", output).stderr).toContain("Usage");
  expect(existsSync(output)).toBe(false);
});

test.each(["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"])(
  "pins and caches %s and works offline without gh",
  (target) => {
    const f = mockRelease(target);
    expect(f.run({ WEDJAT_OFFLINE: "1" }).stderr).toContain("offline");
    expect(existsSync(join(root, "calls"))).toBe(false);
    const result = f.run();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe(f.installed + "\n");
    expect(statSync(f.installed).mode & 0o777).toBe(0o500);
    rmSync(join(bin, "gh"));
    expect(f.run({ WEDJAT_OFFLINE: "1" }).stdout).toBe(result.stdout);
    expect(f.run().stdout).toBe(result.stdout);
    expect(f.run({ WEDJAT_SHA256: "f".repeat(64) }).stderr).toContain("WEDJAT_SHA256");
    chmodSync(f.installed, 0o700);
    writeFileSync(f.installed, "corrupt");
    expect(f.run().stderr).toContain("SHA-256 mismatch");
  },
  // Each target runs six shell installations plus checksum verification.
  20_000,
);

test("installs versions side by side and refuses to replace an existing pin", () => {
  const first = mockRelease();
  expect(first.run().status).toBe(0);
  const before = statSync(first.installed).ino;
  const second = mockRelease("darwin-arm64", "99.0.1");
  expect(second.run().stdout.trim()).toBe(second.installed);
  expect(first.run().stdout.trim()).toBe(first.installed);
  expect(statSync(first.installed).ino).toBe(before);
  rmSync(first.installed);
  mockRelease();
  expect(first.run().status).toBe(0);
  rmSync(first.installed);
  const marker = join(root, "executed");
  writeFileSync(first.path, `\n: > "${marker}"\n`, { flag: "a" });
  writeFileSync(join(output, "SHA256SUMS"), `${sha256(readFileSync(first.path))}  ${first.name}\n`);
  expect(first.run().stderr).toContain("conflicting");
  expect(existsSync(marker)).toBe(false);
}, 20_000);

test("refuses symlinked cache entries and diagnoses a missing GitHub CLI", () => {
  const f = mockRelease();
  for (const name of ["grep", "shasum", "sha256sum"]) {
    const tool = spawnSync("/bin/sh", ["-c", `command -v ${name}`], { encoding: "utf8" });
    if (tool.status === 0) symlinkSync(tool.stdout.trim(), join(bin, name));
  }
  rmSync(join(bin, "gh"));
  expect(f.run({ PATH: bin }).stderr).toContain("install GitHub CLI");
  mkdirSync(cache);
  symlinkSync(output, join(cache, "v" + version));
  expect(f.run().stderr).toContain("unsafe cache");
  expect(existsSync(join(output, "darwin-arm64"))).toBe(false);
});

test("concurrent first installs publish a single complete executable", async () => {
  const f = mockRelease("linux-x64");
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      promisify(execFile)("/bin/sh", [bootstrap, version], {
        env: { ...f.env, GH_CASE: "parallel" },
      }),
    ),
  );
  expect(results.every((result) => result.stdout.trim() === f.installed)).toBe(true);
  expect(readdirSync(join(cache, "v" + version, "linux-x64")).sort()).toEqual(["sha256", "wedjat"]);
  expect(f.run({ WEDJAT_OFFLINE: "1" }).status).toBe(0);
});

test.each([
  ["invalid", "gh auth login"],
  ["denied", "Contents read"],
])("diagnoses %s private credentials without printing gh output", (mode, diagnostic) => {
  const f = mockRelease();
  const result = f.run({ GH_CASE: mode });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(diagnostic);
  expect(result.stderr).not.toContain("fixture-secret");
  expect(result.stdout).toBe("");
  expect(existsSync(f.installed)).toBe(false);
});

test("rejects missing, duplicate or wrong checksums before executing any bytes", () => {
  const f = mockRelease();
  const marker = join(root, "executed");
  writeFileSync(f.path, `#!/bin/sh\n: > "${marker}"\n`);
  const checksum = join(output, "SHA256SUMS");
  const line = readFileSync(checksum, "utf8");
  for (const data of [line, line + line, line.replace(f.name, "other"), `bad  ${f.name}\n`]) {
    writeFileSync(checksum, data);
    expect(f.run().status).toBe(1);
    expect(existsSync(marker)).toBe(false);
    expect(existsSync(f.installed)).toBe(false);
  }
});

test("rejects version drift, missing assets and unsafe selectors", () => {
  const f = mockRelease("darwin-arm64", version, "2.0.0");
  expect(f.run().stderr).toContain("unexpected executable version");
  rmSync(f.path);
  expect(f.run().stderr).toContain("verified darwin-arm64");
  for (const pin of ["latest", "../0.1.0", "0.1", "0.1.0\n", "0.01.0"]) {
    expect(fixture("darwin-arm64", pin).run().stderr).toContain("pinned");
  }
  writeFileSync(join(bin, "uname"), "#!/bin/sh\necho unsupported\n");
  expect(f.run().stderr).toContain("unsupported OS");
});
