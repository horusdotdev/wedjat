import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { FeedbackPage, PublishResult, Snapshot, Submission } from "../../src/contracts";
import type { LocalItem, ReviewerInvite, Session } from "../../src/runtime/api";
import { forward } from "./forward";

const executable = resolve("dist/wedjat");
type Link = Pick<Session, "origin" | "url" | "id">;

// Only use code mode. Keep the runner's output (including any error text)
// private, and never put invitations in a process argument or script file.
export async function run<T>(
  home: string,
  operation: string,
  code: string,
  file = false,
): Promise<T> {
  const args = ["run"];
  if (file) {
    await writeFile(join(home, "publish.js"), code);
    args.push("publish.js");
  }
  return new Promise((resolve, reject) => {
    const child = execFile(
      executable,
      args,
      {
        cwd: home,
        env: {
          HOME: home,
          WEDJAT_HOME: join(home, "reviews"),
          PATH: "",
          WEDJAT_PEER_LOOPBACK: "1",
        },
        timeout: 25_000,
        maxBuffer: 8 * 1024 * 1024,
        encoding: "utf8",
      },
      (error, output) => {
        if (error) {
          reject(
            new Error(
              `Compiled wedjat run failed during ${operation} (${error.code ?? error.signal})`,
            ),
          );
          return;
        }
        try {
          resolve(JSON.parse(output));
        } catch {
          reject(new Error(`Expected JSON from wedjat run during ${operation}`));
        }
      },
    );
    child.stdin!.on("error", () => {
      /* The process callback reports runner failures. */
    });
    child.stdin!.end(file ? "" : code);
  });
}

export async function createProducer(home: string, title: string) {
  const id = "review-" + randomUUID();
  const open = `const review = await wedjat.open(${JSON.stringify(id)});\n`;
  const link = "return { id: review.id, origin: review.origin, url: review.url }";
  const start = await run<Link>(
    home,
    "create",
    `const review = await wedjat.create(${JSON.stringify({ title, id })}); ${link}`,
  );
  let running = true;
  const stop = async () => {
    if (!running) return;
    await run(home, "stop", open + "await review.stop(); return true");
    running = false;
  };
  const proxy = await forward(start.origin).catch(async (error) => {
    await stop();
    throw error;
  });
  let current = start;
  return {
    id: start.id,
    proxy,
    get origin() {
      return current.origin;
    },
    get url() {
      return current.url;
    },
    publish(items: LocalItem | LocalItem[]) {
      return run<PublishResult>(
        home,
        "publish",
        open + `return await review.publish(${JSON.stringify(items)})`,
        true,
      );
    },
    inspect: () => run<Snapshot>(home, "inspect", open + "return await review.inspect()"),
    read: (since = 0) =>
      run<FeedbackPage>(
        home,
        "read",
        open + `return await review.feedback.read({ since: ${since} })`,
      ),
    wait: (since: number) =>
      run<FeedbackPage>(
        home,
        "wait",
        open + `return await review.feedback.wait({ since: ${since}, timeout: 15000 })`,
      ),
    ack: (submission: string) =>
      run<Submission>(
        home,
        "ack",
        open + `return await review.feedback.ack(${JSON.stringify(submission)})`,
      ),
    invite: (options: ReviewerInvite) =>
      run<string>(home, "invite", open + `return await review.invite(${JSON.stringify(options)})`),
    revoke: (url: string) =>
      run(home, "revoke", open + `await review.revoke(${JSON.stringify(url)}); return true`),
    stop,
    async resume() {
      current = await run<Link>(
        home,
        "resume",
        `const review = await wedjat.resume(${JSON.stringify(id)}); ${link}`,
      );
      running = true;
      proxy.connect(current.origin);
      if (current.id !== id) throw new Error("Resume attached to a different review");
    },
    async dispose() {
      await proxy.close();
      await stop();
    },
  };
}

export type Producer = Awaited<ReturnType<typeof createProducer>>;
