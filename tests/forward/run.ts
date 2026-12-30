import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createProducer, type Producer } from "../e2e/producer";
import type { LocalItem } from "../../src/runtime/api";

// 32 x 20, blue and green halves.
const png =
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAUCAIAAABj86gYAAAAJUlEQVR4nGOQDFhFEvI6OY8kxDBqwagFoxaMWjBqwagFoxYQgwB6rnUumbT8iAAAAABJRU5ErkJggg==";
const item: LocalItem = {
  id: "swatch",
  title: "Two colours",
  kind: "proposal",
  variants: [{ id: "palette", title: "Palette", artifacts: ["palette.png"] }],
};
const note = "Keep the green half.";
const [target, directory] = process.argv.slice(2);
const local = target === "--local";
const host = /^(?:[a-zA-Z0-9_][a-zA-Z0-9_-]*@)?(?:trizumbook-?pro|trizumbox)\.local$/i;
const controller = new AbortController();
let stage = "checking dist/wedjat";

async function reviewer(owner: Producer) {
  const script = await readFile(new URL("./reviewer.cjs", import.meta.url), "utf8");
  if (local)
    return spawn("node", ["-e", script, owner.proxy.origin], {
      signal: controller.signal,
      env: { ...process.env, DEBUG: "", PWDEBUG: "" },
    });

  // Use a stream-local forward so even sshd GatewayPorts=yes cannot publish a TCP port.
  const socket = "/tmp/wedjat-" + randomUUID() + ".sock";
  const url = new URL(owner.origin);
  if (url.hostname !== "127.0.0.1" || !url.port) throw new Error();
  const port = url.port;
  const quotedScript = "'" + script.replaceAll("'", "'\\''") + "'";
  const command = `trap 'rm -f ${socket}' EXIT; unset DEBUG PWDEBUG; cd ${directory} && node -e ${quotedScript} ${socket}`;
  return spawn(
    "ssh",
    [
      "-F",
      "/dev/null",
      "-T",
      "-a",
      "-x",
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "UpdateHostKeys=no",
      "-o",
      "ExitOnForwardFailure=yes",
      "-o",
      "ConnectTimeout=8",
      "-R",
      socket + ":127.0.0.1:" + port,
      target,
      command,
    ],
    { signal: controller.signal },
  );
}

async function exercise(owner: Producer) {
  stage = "publishing the synthetic image";
  const first = await owner.publish(item);
  const revision = first.items[0].revision;
  stage = "starting the reviewer and private forward";
  const child = await reviewer(owner);
  child.stderr.resume(); // Never echo SSH, browser or runner diagnostics containing credentials.
  child.stdin.on("error", () => controller.abort());
  const done = new Promise<boolean>((resolve) => {
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function expect(event: string) {
    if ((await lines.next()).value !== event) throw new Error();
  }
  try {
    await expect("ready");
    stage = "opening the invitation, decoding the PNG and restoring the saved draft";
    const url = new URL(
      await owner.invite({
        author: "forward-reviewer",
        access: "feedback",
        itemIds: [item.id],
        expiresAt: Date.now() + 180_000,
      }),
    );
    if (url.origin !== owner.origin || !url.hash.startsWith("#invite=")) throw new Error();
    child.stdin.write(JSON.stringify({ fragment: url.hash, note }) + "\n");
    await expect("draft");
    stage = "checking draft privacy";
    if ((await owner.read()).submissions.length || (await owner.inspect()).drafts.length)
      throw new Error();
    stage = "submitting feedback and verifying the owner receipt";
    child.stdin.write("submit\n");
    await expect("sent");
    const { submissions } = await owner.read();
    const receipt = submissions[0];
    const entry = receipt?.entries[0];
    if (
      submissions.length !== 1 ||
      receipt.author !== "forward-reviewer" ||
      receipt.entries.length !== 1 ||
      entry.itemId !== item.id ||
      entry.revision !== revision ||
      entry.note !== note
    )
      throw new Error();
    stage = "publishing a new revision";
    await owner.publish({ ...item, parent: revision, title: "Updated palette" });
    stage = "checking live changes and earlier feedback";
    child.stdin.end("published\n");
    await expect("visible");
    if (!(await done)) throw new Error();
  } finally {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
    await done;
  }
}

async function main() {
  if (!local && (!host.test(target) || !directory || !/^\/[a-zA-Z0-9_./-]+$/.test(directory))) {
    console.error(
      "Use --local or [user@]TrizumBox.local /absolute/playwright/project (also TrizumBook-Pro.local)",
    );
    process.exitCode = 2;
    return;
  }
  await access("dist/wedjat");
  const home = await mkdtemp(join(tmpdir(), "wedjat-forward-"));
  const timer = setTimeout(() => controller.abort(), 120_000);
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  try {
    stage = "creating the isolated review";
    await writeFile(join(home, "palette.png"), Buffer.from(png, "base64"));
    const owner = await createProducer(home, "Private forwarding test");
    try {
      await exercise(owner);
    } finally {
      await owner.dispose().catch(() => {
        stage = "stopping the owner";
        throw new Error();
      });
    }
  } finally {
    clearTimeout(timer);
    await rm(home, { recursive: true, force: true });
  }
  console.log(
    (local ? "Local rehearsal" : "SSH device test") +
      " passed. Image, private draft, receipt, live revision and previous feedback verified.",
  );
}

main().catch(() => {
  console.error("Forward test failed while " + stage + ".");
  process.exitCode = 1;
});
