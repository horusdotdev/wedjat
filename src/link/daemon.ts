import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import { PeerClient, PeerError } from "../peer";
import { lock, store, type Discovery } from "../runtime/storage";
import { networkOptions, peerDirectory } from "./state";

/** One detached process per explicit peer handle. No public listener. */
export async function runPeer([id]: string[]) {
  const dir = peerDirectory(id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const unlock = lock(dir);
  const client = new PeerClient({ dir: join(dir, "transport"), ...networkOptions() });
  const ipc = mkdtempSync("/tmp/wedjat-peer-");
  chmodSync(ipc, 0o700);
  const socket = join(ipc, "control.sock");
  const key = crypto.randomUUID();
  let closing = false;
  let touched = Date.now();

  async function handle(body: any) {
    switch (body.op) {
      case "accept":
        if (body.offer?.peerId !== id) throw new Error("Unexpected peer ID.");
        return client.accept(body.offer);
      case "ready":
        await client.ready();
        return null;
      case "status":
        return client.status();
      case "call":
        return client.call(body.command);
      case "upload":
        return client.upload(body.path, body.mime);
      case "download":
        await client.download(body.id, body.path);
        return null;
      case "stop":
        setTimeout(() => void shutdown(), 30);
        return null;
      default:
        throw new Error("Unsupported local peer operation.");
    }
  }

  const server = Bun.serve({
    unix: socket,
    development: false,
    idleTimeout: 0,
    async fetch(request) {
      if (
        closing ||
        request.method !== "POST" ||
        request.headers.get("authorization") !== "Bearer " + key
      )
        return new Response(null, { status: 403 });
      try {
        return Response.json(await handle(await request.json()));
      } catch (error) {
        if (error instanceof PeerError) {
          const { code, status, message, details } = error;
          return Response.json({ code, status, message, details }, { status });
        }
        // Never include untrusted SDP, local paths or native errors in script output.
        return Response.json(
          { message: "Peer operation failed. Check the signal, connection and local file paths." },
          { status: 400 },
        );
      } finally {
        touched = Date.now();
      }
    },
  });
  store(dir, "daemon.json", { id, socket, key, pid: process.pid, version } satisfies Discovery);
  const idle = Number(process.env.WEDJAT_IDLE_MS ?? 1_800_000);
  const timer = setInterval(
    () => {
      if (
        idle > 0 &&
        !server.pendingRequests &&
        Date.now() - touched > idle &&
        !["connecting", "ready", "offered"].includes(client.status().state)
      )
        void shutdown();
    },
    Math.max(1000, Math.min(idle, 30_000)),
  );

  async function shutdown() {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    try {
      await Promise.all([server.stop(true), client.close()]);
    } finally {
      rmSync(join(dir, "daemon.json"), { force: true });
      rmSync(ipc, { recursive: true, force: true });
      unlock();
    }
  }
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}
