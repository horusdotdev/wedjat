import { spawn } from "node:child_process";
import { existsSync, openSync, closeSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Asset, PublishItem, Command, Result } from "../contracts";
import type { Session, Wedjat, LocalAsset, LocalItem, FeedbackOptions } from "./api";
import { directory, initialize, load, type Details, type Discovery } from "./storage";
import { version } from "../../package.json";

function readOwner(id: string): Discovery | undefined {
  const dir = directory(id);
  if (!existsSync(join(dir, "review.json"))) throw new Error("Review does not exist: " + id);
  try {
    return load<Discovery>(dir, "owner.json");
  } catch {
    return undefined;
  }
}

export async function rpc<T>(owner: Discovery, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch("http://localhost/control", {
    unix: owner.socket,
    method: "POST",
    redirect: "error",
    headers: { authorization: "Bearer " + owner.key, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(60000),
  });
  const value = await response.json();
  if (!response.ok) throw Object.assign(new Error(value.message), value);
  return value;
}

async function running(id: string) {
  const owner = readOwner(id);
  if (!owner) return;
  let details: Details;
  try {
    details = await rpc<Details>(owner, { op: "details" }, AbortSignal.timeout(1500));
  } catch (error) {
    if (existsSync(owner.socket) && processAlive(owner.pid))
      throw new Error("Owner unavailable. Retry without starting a competing writer.", {
        cause: error,
      });
    return;
  }
  if (details.id !== id || owner.version !== version)
    throw new Error(
      "This review is running under a different owner or version. Use its matching executable.",
    );
  return { owner, details };
}

function processAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function ensureOwner(id: string) {
  const found = await running(id);
  if (found) return found;
  const dir = directory(id);
  const argv = import.meta.dir.startsWith("/$bunfs/") ? [] : [join(import.meta.dir, "cli.ts")];
  const log = join(dir, "owner.log");
  const fd = openSync(log, "a", 0o600);
  const child = spawn(process.execPath, [...argv, "serve", id], {
    detached: true,
    cwd: dir,
    env: { ...process.env, WEDJAT_HOME: resolve(dir, "../..") },
    stdio: ["ignore", fd, fd],
  });
  closeSync(fd);
  let failure: Error | undefined;
  child.once("error", (error) => {
    failure = error;
  });
  child.unref();
  for (let n = 0; n < 150; n++) {
    await Bun.sleep(Math.min(20 + n * 10, 100));
    if (failure) throw failure;
    const active = await running(id);
    if (active) return active;
    if (child.exitCode !== null && child.exitCode !== 0 && n > 15) break;
  }
  throw new Error("Could not start the review owner. See " + log);
}

async function open(id: string): Promise<Session> {
  const { owner, details } = await ensureOwner(id);
  const call = <C extends Command>(command: C): Promise<Result<C>> => rpc(owner, command);
  const read = (opts: FeedbackOptions = {}) =>
    call({ op: "feedback", since: opts.since, limit: opts.limit });
  const asset = async (input: LocalAsset): Promise<Asset> => {
    if (typeof input !== "string" && "id" in input) return input;
    const path = resolve(typeof input === "string" ? input : input.path);
    const mime =
      (typeof input === "string" ? null : input.mime) ?? Bun.file(path).type.split(";")[0];
    return rpc(owner, { op: "put", path, mime });
  };
  const prepare = async (item: LocalItem): Promise<PublishItem> => {
    const variants: PublishItem["variants"] = [];
    for (const variant of item.variants) {
      const artifacts: Asset[] = [];
      for (const source of variant.artifacts) artifacts.push(await asset(source));
      variants.push({ ...variant, artifacts });
    }
    return { ...item, variants };
  };
  return {
    ...details,
    invite: (options) => rpc(owner, { op: "invite", options }),
    revoke: (invitation) => rpc(owner, { op: "revoke", invitation }),
    inspect: () => call({ op: "snapshot" }),
    history: (itemId) => call({ op: "history", itemId }),
    async publish(items) {
      const input: PublishItem[] = [];
      for (const item of Array.isArray(items) ? items : [items]) input.push(await prepare(item));
      return call({ op: "publish", items: input });
    },
    feedback: {
      read,
      async wait({ since = 0, limit, timeout = 30000, signal } = {}) {
        if (!Number.isFinite(timeout) || timeout < 0)
          throw new Error("timeout must be a nonnegative millisecond value");
        const end = Date.now() + timeout;
        for (;;) {
          signal?.throwIfAborted();
          const page = await read({ since, limit });
          if (page.submissions.length || Date.now() >= end) return page;
          since = page.cursor;
          await Bun.sleep(Math.min(250, Math.max(0, end - Date.now())));
        }
      },
      ack: (submissionId) => call({ op: "ack", submissionId }),
    },
    async stop() {
      await rpc(owner, { op: "stop" });
      for (let n = 0; n < 100; n++) {
        if (readOwner(id)?.key !== owner.key) return;
        await Bun.sleep(20);
      }
      throw new Error("Owner shutdown timed out");
    },
  };
}

export const wedjat: Wedjat = {
  async create({ id = crypto.randomUUID(), title }) {
    initialize({ id, title });
    return open(id);
  },
  open,
  resume: open,
};
