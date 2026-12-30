import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, chmodSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "wedjat-portable-"));
const install = join(root, "read-only");
const exe = join(install, "probe");
mkdirSync(install);
try {
  execFileSync("vp", [
    "build",
    "experiments/portable",
    "--outDir",
    join(root, "web"),
    "--base",
    "./",
  ]);
  execFileSync(process.execPath, [
    "build",
    "--compile",
    "experiments/portable/probe.ts",
    "--asset",
    join(root, "web"),
    "--outfile",
    exe,
  ]);
  chmodSync(exe, 0o555);
  chmodSync(install, 0o555);
  const options = { env: { PATH: "", HOME: root }, cwd: root, encoding: "utf8" as const };
  const assets = JSON.parse(
    execFileSync(exe, [], {
      ...options,
      input: "wedjat.db.run('INSERT INTO notes VALUES (?)', ['test']); return wedjat.assets",
    }),
  );
  assert(assets["web/index.html"] > 0);
  assert(Object.keys(assets).some((k) => k.endsWith(".js") && assets[k] > 0));
  writeFileSync(join(root, "read.js"), "return wedjat.db.query('SELECT text FROM notes').get()");
  assert.equal(JSON.parse(execFileSync(exe, ["read.js"], options)).text, "test");
  console.log("Pass", process.platform, process.arch, Bun.version, assets);
} finally {
  chmodSync(install, 0o755);
  rmSync(root, { recursive: true, force: true });
}
