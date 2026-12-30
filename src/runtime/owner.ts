import { createLink } from "../link/owner";
import { Hono } from "hono";
import { chmodSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { version } from "../../package.json";
import type { Principal, Review } from "../contracts";
import { Authority } from "../core";
import { mountBrowser } from "../fate/server";
import type { ReviewerInvite } from "./api";
import { mountParticipants } from "./participant";
import { directory, load, lock, store, type Discovery } from "./storage";

type OwnerSecrets = { coordinator: string; reviewer: string; port: number };

function reviewer(input: ReviewerInvite): Principal {
  const { author, access = "decide", expiresAt = Date.now() + 7 * 86400000, itemIds } = input;
  if (!["view", "feedback", "decide"].includes(access)) throw new Error("Invalid reviewer access.");
  return {
    author,
    roles:
      access === "view"
        ? ["view"]
        : access === "feedback"
          ? ["view", "feedback"]
          : ["view", "feedback", "decide"],
    expiresAt,
    itemIds,
  };
}

function startWeb(app: Hono, port: number, touch: () => void) {
  return Bun.serve({
    development: false,
    hostname: "127.0.0.1",
    port,
    idleTimeout: 60,
    fetch(request) {
      touch();
      return app.fetch(request);
    },
  });
}

export function serve(id: string) {
  const dir = directory(id);
  const review = load<Review>(dir, "review.json");
  if (id !== review.id) throw new Error("The review directory does not match the requested ID.");
  const unlock = lock(dir);
  const authority = new Authority(dir, review);
  const app = new Hono();
  const touch = () => {
    lastActive = Date.now();
  };
  let lastActive = Date.now();
  const assets = new Map(
    (Bun.embeddedFiles as File[])
      .filter((f) => f.name.startsWith("web/"))
      .map((f) => ["/" + f.name.slice(4), f]),
  );
  if (!assets.has("/index.html"))
    throw new Error("The web bundle is not embedded. Build the executable first.");
  const notify = mountBrowser(app, authority, dir);
  const peers = createLink(dir, authority, notify);
  const secrets: OwnerSecrets = existsSync(join(dir, "grants.json"))
    ? load(dir, "grants.json")
    : {
        coordinator: authority.issue({
          author: "coordinator",
          roles: ["view", "publish", "coordinate", "admin"],
        }),
        reviewer: authority.issue(reviewer({ author: "reviewer" })),
        port: 0,
      };
  const participants = mountParticipants(app, authority, secrets.coordinator);
  // Serve only the explicit application bundle. User uploads must go through
  // the capability-checked routes mounted above, even if a path resembles JS.
  app.get("*", (c) => {
    const file = assets.get(
      c.req.path === "/" || c.req.path === "/try" ? "/index.html" : c.req.path,
    );
    if (!file) return c.notFound();
    return new Response(file, {
      headers: {
        "cache-control": c.req.path.startsWith("/assets/")
          ? "public,max-age=31536000,immutable"
          : "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        // Keep the frame's own, stricter script policy intact for self-contained bundles.
        "content-security-policy":
          "base-uri 'none'; object-src 'none'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; form-action 'none'",
      },
    });
  });
  let web: ReturnType<typeof startWeb>;
  try {
    web = startWeb(app, secrets.port, touch);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
    web = startWeb(app, 0, touch);
  }
  secrets.port = web.port!;
  store(dir, "grants.json", secrets);
  const origin = "http://127.0.0.1:" + web.port;
  const link = (token: string) => origin + "/#invite=" + encodeURIComponent(token);
  // Keep a usable default invitation on resume. A rotated URL never restores
  // access through a previously revoked or expired token.
  function details() {
    try {
      authority.authenticate(secrets.reviewer);
    } catch (error) {
      if ((error as { code?: string }).code !== "unauthorized") throw error;
      secrets.reviewer = authority.issue(reviewer({ author: "reviewer" }));
      store(dir, "grants.json", secrets);
    }
    return { ...authority.review, origin, url: link(secrets.reviewer) };
  }

  // A local, private socket is never forwarded with the reviewer listener.
  // Use a short Unix path because macOS limits sockaddr_un to 104 bytes.
  const ipc = mkdtempSync("/tmp/wedjat-");
  chmodSync(ipc, 0o700);
  const socket = join(ipc, "control.sock");
  const key = crypto.randomUUID();
  let closing = false;
  const control = Bun.serve({
    unix: socket,
    development: false,
    idleTimeout: 60,
    async fetch(request) {
      if (
        closing ||
        request.method !== "POST" ||
        request.headers.get("authorization") !== "Bearer " + key
      )
        return new Response(null, { status: 403 });
      touch();
      try {
        const body = await request.json();
        switch (body.op) {
          case "peers":
            return Response.json(await peers.handle(body));
          case "details":
            return Response.json(details());
          case "stop":
            setTimeout(() => void shutdown(), 30);
            return Response.json(null);
          case "invite":
            return Response.json(link(authority.issue(reviewer(body.options))));
          case "participant":
            return Response.json(origin + "/try#token=" + participants.issue(body.options));
          case "revoke": {
            const url = new URL(body.invitation);
            const participant = url.pathname === "/try";
            const token = new URLSearchParams(url.hash.slice(1)).get(
              participant ? "token" : "invite",
            );
            if (!token) throw new Error("Expected a reviewer or participant invitation URL.");
            if (participant) {
              participants.revoke(token);
              return Response.json(null);
            }
            authority.revoke(token);
            notify();
            return Response.json(null);
          }
          case "put":
            return Response.json(authority.putAssetFile(secrets.coordinator, body.path, body.mime));
          case "snapshot":
          case "history":
          case "publish":
          case "feedback":
          case "ack": {
            const result = authority.execute(secrets.coordinator, body);
            if (body.op === "publish" || body.op === "ack") notify();
            return Response.json(result);
          }
          default:
            return Response.json({ message: "Unsupported local operation" }, { status: 400 });
        }
      } catch (error) {
        const e = error as Error & { status?: number; code?: string; details?: unknown };
        return Response.json(
          { message: e.message, code: e.code, details: e.details },
          { status: e.status ?? 400 },
        );
      }
    },
  });
  store(dir, "owner.json", { id, pid: process.pid, socket, key, version } satisfies Discovery);
  const idle = Number(process.env.WEDJAT_IDLE_MS ?? 30 * 60 * 1000);
  const timer = setInterval(
    () => {
      if (
        idle > 0 &&
        Date.now() - lastActive > idle &&
        !web.pendingRequests &&
        !control.pendingRequests &&
        !peers.active()
      )
        void shutdown();
    },
    Math.min(Math.max(1000, idle), 30000),
  );
  async function shutdown() {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    try {
      await Promise.all([control.stop(true), web.stop(true), peers.close()]);
    } finally {
      authority.close();
      rmSync(join(dir, "owner.json"), { force: true });
      rmSync(ipc, { recursive: true, force: true });
      unlock();
    }
  }
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  return { ...review, origin };
}
