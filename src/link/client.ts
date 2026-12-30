import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { version } from "../../package.json";
import type { Asset, Command, PublishItem, Result } from "../contracts";
import type { PeerAnswer, PeerOffer, PeerStatus } from "../peer/types";
import type { FeedbackOptions, LocalAsset, Session } from "../runtime/api";
import { withLocalAsset } from "../runtime/asset";
import { rpc } from "../runtime/client";
import { load, type Discovery } from "../runtime/storage";
import { peerDirectory } from "./state";

type Invite = { author: string; itemIds: string[]; expiresAt?: number; ttlMs?: number };

export function createPeerTools(call: (body: unknown) => Promise<unknown>) {
  const request = <T>(action: string, input: object = {}) =>
    call({ op: "peers", action, ...input }) as Promise<T>;
  return {
    invite: (options: Invite) => request<PeerOffer>("invite", { options }),
    renew: (peerId: string) => request<PeerOffer>("renew", { peerId }),
    connect: async (answer: PeerAnswer) => {
      await request("connect", { answer });
    },
    status: () => request<PeerStatus[]>("status"),
    revoke: async (peerId: string) => {
      await request("revoke", { peerId });
    },
  };
}

function discovery(dir: string) {
  try {
    return load<Discovery>(dir, "daemon.json");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function running(dir: string, id: string) {
  const daemon = discovery(dir);
  if (!daemon || !existsSync(daemon.socket)) return;
  if (daemon.id !== id || daemon.version !== version)
    throw new Error("Use the matching peer ID and executable version.");
  try {
    await rpc(daemon, { op: "status" }, AbortSignal.timeout(1500));
    return daemon;
  } catch {
    // A killed daemon can leave a stale socket. A new process must acquire
    // the same OS lock before it can replace the discovery record.
  }
}

async function ensureDaemon(id: string) {
  const dir = peerDirectory(id);
  const found = await running(dir, id);
  if (found) return found;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const argv = import.meta.dir.startsWith("/$bunfs/")
    ? []
    : [resolve(import.meta.dir, "../runtime/cli.ts")];
  // Pass only the handle on argv. Deliver signals over the private socket.
  const child = spawn(process.execPath, [...argv, "peer-daemon", id], {
    detached: true,
    cwd: dir,
    stdio: "ignore",
    env: { ...process.env, WEDJAT_HOME: resolve(dir, "../..") },
  });
  let failure: Error | undefined;
  child.once("error", (error) => {
    failure = error;
  });
  child.unref();
  for (let n = 0; n < 150; n++) {
    await Bun.sleep(Math.min(20 + n * 10, 100));
    if (failure) throw failure;
    const daemon = await running(dir, id);
    if (daemon) return daemon;
    if (child.exitCode !== null && n > 15) break;
  }
  throw new Error(
    "Could not start the peer. Check the installed version, private state directory and ICE configuration.",
  );
}

type Producer = Pick<Session, "publish" | "inspect" | "history" | "feedback" | "stop"> & {
  ready(): Promise<void>;
  status(): Promise<PeerStatus>;
  upload(input: LocalAsset): Promise<Asset>;
  download(id: string, destination: string): Promise<void>;
};

async function open(peerId: string): Promise<Producer> {
  const dir = peerDirectory(peerId);
  const daemon = await running(dir, peerId);
  if (!daemon)
    throw new Error("Peer is offline. Ask the coordinator to renew the offer and accept it here.");
  const call = <C extends Command>(command: C, signal?: AbortSignal): Promise<Result<C>> =>
    rpc(daemon, { op: "call", command }, signal);
  const read = ({ since, limit }: FeedbackOptions = {}, signal?: AbortSignal) =>
    call({ op: "feedback", since, limit }, signal);
  // Transfers can span many chunks. Each round trip has its own transport
  // deadline, so allow longer than the ordinary local RPC timeout.
  const transfer = <T>(body: unknown) => rpc<T>(daemon, body, AbortSignal.timeout(3_600_000));
  async function upload(source: LocalAsset): Promise<Asset> {
    return withLocalAsset(source, (path, mime) => transfer<Asset>({ op: "upload", path, mime }));
  }
  return {
    async ready() {
      await rpc(daemon, { op: "ready" });
    },
    status: () => rpc(daemon, { op: "status" }),
    upload,
    async download(id, destination) {
      await transfer({ op: "download", id, path: resolve(destination) });
    },
    inspect: () => call({ op: "snapshot" }),
    history: (itemId) => call({ op: "history", itemId }),
    async publish(input) {
      const items: PublishItem[] = [];
      for (const item of Array.isArray(input) ? input : [input]) {
        const variants: PublishItem["variants"] = [];
        for (const variant of item.variants) {
          const artifacts: Asset[] = [];
          for (const source of variant.artifacts) artifacts.push(await upload(source));
          variants.push({ ...variant, artifacts });
        }
        items.push({ ...item, variants });
      }
      return call({ op: "publish", items });
    },
    feedback: {
      read,
      async wait({ since = 0, limit, timeout = 30000, signal } = {}) {
        if (!Number.isFinite(timeout) || timeout < 0)
          throw new Error("timeout must be a nonnegative millisecond value");
        const end = Date.now() + timeout;
        for (;;) {
          signal?.throwIfAborted();
          const page = await read({ since, limit }, signal);
          if (page.submissions.length || Date.now() >= end) return page;
          since = page.cursor;
          await Bun.sleep(Math.min(250, Math.max(0, end - Date.now())));
        }
      },
      ack: (submissionId) => call({ op: "ack", submissionId }),
    },
    async stop() {
      await rpc(daemon, { op: "stop" });
      for (let n = 0; n < 100; n++) {
        if (discovery(dir)?.key !== daemon.key) return;
        await Bun.sleep(20);
      }
      throw new Error("Peer shutdown timed out.");
    },
  };
}

export const peers = {
  async accept(offer: PeerOffer): Promise<PeerAnswer> {
    const daemon = await ensureDaemon(offer?.peerId);
    return rpc(daemon, { op: "accept", offer });
  },
  open,
};
