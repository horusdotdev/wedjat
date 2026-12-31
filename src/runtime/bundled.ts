import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { wedjat } from "./client";
import { runScript } from "./script";

const compiled = import.meta.dir.startsWith("/$bunfs/");
const scripts = compiled
  ? import.meta.dir
  : resolve(import.meta.dir, "../../skills/wedjat/scripts");
const examples = compiled ? import.meta.dir : resolve(import.meta.dir, "../../examples");

export async function runBundled(command: "link" | "notify" | "demo") {
  if (command !== "demo") {
    const file = command === "link" ? "reviewer-link.js" : "watch-feedback.js";
    return runScript(await Bun.file(join(scripts, file)).text(), wedjat);
  }
  // Run the same demo as the checkout. Stage only its fixtures in a private
  // directory so local files in the caller's project cannot enter a review.
  const source = await Bun.file(join(examples, "product-concepts.js")).text();
  const cwd = process.cwd();
  if (process.env.WEDJAT_HOME) process.env.WEDJAT_HOME = resolve(process.env.WEDJAT_HOME);
  const dir = await mkdtemp(join(tmpdir(), "wedjat-demo-"));
  try {
    const assets = join(dir, "examples/assets");
    await mkdir(assets, { recursive: true });
    for (const name of ["trip.png", "ticket.png", "share.html", "walkthrough.html"]) {
      await Bun.write(join(assets, name), Bun.file(join(examples, "assets", name)));
    }
    process.chdir(dir);
    return await runScript(source, wedjat);
  } finally {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
}
