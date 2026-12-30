import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { version } from "../../package.json";

const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

// Inspect the bytes independently of both the build host and any supplied receipt.
// Bun produces thin little-endian 64-bit Mach-O or ELF executables.
function identify(bytes: Buffer) {
  if (bytes.length >= 64) {
    if (bytes.readUInt32LE() === 0xfeedfacf && bytes.readUInt32LE(12) === 2) {
      const cpu = bytes.readUInt32LE(4);
      if (cpu === 0x0100000c) return { os: "darwin", arch: "arm64" };
      if (cpu === 0x01000007) return { os: "darwin", arch: "x64" };
    }
    const type = bytes.readUInt16LE(16);
    if (bytes.subarray(0, 6).toString("hex") === "7f454c460201" && (type === 2 || type === 3)) {
      const machine = bytes.readUInt16LE(18);
      if (machine === 183) return { os: "linux", arch: "arm64" };
      if (machine === 62) return { os: "linux", arch: "x64" };
    }
  }
  throw new Error("Unsupported executable format or architecture");
}

function readBinary(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || !(stat.mode & 0o111))
    throw new Error(`Expected an executable file at ${path}`);
  const bytes = readFileSync(path);
  const { os, arch } = identify(bytes);
  const name = `wedjat-v${version}-${os}-${arch}`;
  return { bytes, asset: { name, os, arch, size: bytes.length, sha256: sha256(bytes) } };
}

function verify(binary: string, stage: string) {
  const { bytes, asset } = readBinary(binary);
  if (asset.os !== process.platform || asset.arch !== process.arch) {
    throw new Error(`Verify ${asset.name} on its native platform`);
  }
  const exe = join(stage, "wedjat");
  writeFileSync(exe, bytes, { mode: 0o555 });
  const home = mkdtempSync(join(tmpdir(), "wedjat-verify-"));
  try {
    const options = {
      cwd: home,
      env: { HOME: home, PATH: "", WEDJAT_IDLE_MS: "10000" },
      encoding: "utf8" as const,
      timeout: 30_000,
    };
    const actual = execFileSync(exe, ["--version"], options).trim();
    if (actual !== version && actual !== `wedjat ${version}`) {
      throw new Error(`Expected Wedjat ${version}, got ${JSON.stringify(actual)}`);
    }
    const smoke = execFileSync(exe, ["run"], {
      ...options,
      input: `
        const first = await wedjat.create({ title: "Release verification" });
        await first.stop();
        const review = await wedjat.resume(first.id);
        try {
          const page = await review.feedback.read();
          return review.id === first.id && page.submissions.length === 0;
        } finally {
          await review.stop();
        }
      `,
    });
    if (smoke.trim() !== "true") throw new Error("Review restart verification failed");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  writeFileSync(join(stage, "verified.json"), json({ version, asset }));
}

function assemble(inputs: string[], stage: string) {
  const assets = inputs.map((input) => {
    const { bytes, asset } = readBinary(join(input, "wedjat"));
    const receipt = readFileSync(join(input, "verified.json"), "utf8");
    if (receipt !== json({ version, asset })) {
      throw new Error(
        `Verification receipt mismatch for ${input}. Verify the original build again.`,
      );
    }
    const output = join(stage, asset.name);
    if (existsSync(output)) throw new Error(`Duplicate release target ${asset.name}`);
    writeFileSync(output, bytes, { mode: 0o555 });
    return asset;
  });
  assets.sort((a, b) => a.name.localeCompare(b.name, "en"));
  const manifest = json({ version, tag: `v${version}`, assets });
  writeFileSync(join(stage, "manifest.json"), manifest);
  const lines = assets.map((asset) => `${asset.sha256}  ${asset.name}\n`);
  lines.push(`${sha256(manifest)}  manifest.json\n`);
  writeFileSync(join(stage, "SHA256SUMS"), lines.join(""));
}

function main([command, output, ...inputs]: string[]) {
  if (
    !(command === "verify" && inputs.length === 1) &&
    !(command === "assemble" && inputs.length)
  ) {
    throw new Error("Usage: release.ts verify OUTPUT BINARY | assemble OUTPUT VERIFIED_DIR...");
  }
  const destination = resolve(output);
  if (existsSync(destination)) throw new Error(`Output already exists at ${destination}`);
  mkdirSync(dirname(destination), { recursive: true });
  const stage = mkdtempSync(destination + ".tmp-");
  try {
    if (command === "verify") verify(inputs[0], stage);
    else assemble(inputs, stage);
    renameSync(stage, destination);
    console.log(destination);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

main(process.argv.slice(2));
