import {
  createFateServerTypes,
  createHonoFateHandler,
  createLiveEventBus,
  dataView,
  type SourceRegistry,
} from "@nkzw/fate/server";
import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { Authority } from "../core";
import { AuthorityError } from "../core/validation";
import { evidenceResponse } from "./assets";
import { topic, type Read, type Reply, type Write } from "./protocol";
import { canReview, ReviewerSessions, type Session } from "./sessions";

type ReviewerAccess = Pick<Authority, "authenticate" | "review" | "execute" | "asset" | "cursor">;
const exchange = z.strictObject({ invite: z.string().min(1).max(2048).optional() });
const view = dataView<{ id: string; cursor: number }>(topic)({ id: true, cursor: true });
const source = { id: "id", view };
const { createFateServer } = createFateServerTypes<Session>();

/** Call the returned function after an out-of-band commit or revocation. */
export function mountBrowser(app: Hono, authority: ReviewerAccess, directory?: string): () => void {
  // The host can serve different reviews on different ports. Cookies ignore ports.
  const cookie =
    "wedjat-" + createHash("sha256").update(authority.review.id).digest("hex").slice(0, 24);
  const sessions = new ReviewerSessions(authority, directory);
  const bus = createLiveEventBus();
  let scheduled = false;

  function lookup(c: Context) {
    const key = getCookie(c, cookie);
    if (key) return sessions.lookup(key);
  }

  function notify() {
    sessions.notify((id) => bus.emit(topic, id));
  }

  function row(session: Session) {
    return { id: session.id, cursor: authority.cursor(session.token) };
  }
  const registry: SourceRegistry<Session> = new Map();
  registry.set(source, {
    byId: async ({ ctx, id }) => (id === ctx.id ? row(ctx) : null),
    byIds: async ({ ctx, ids }) => (ids.includes(ctx.id) ? [row(ctx)] : []),
  });

  function run<C extends Read | Write>(session: Session, command: C): Reply<C> {
    try {
      const value = authority.execute(session.token, command);
      // Fate may dispatch a whole batch of draft saves in one turn. Check each
      // reviewer's cursor once after the batch instead of broadcasting every row.
      if (!scheduled && (command.op === "saveDraft" || command.op === "submit")) {
        scheduled = true;
        setTimeout(() => {
          scheduled = false;
          notify();
        }, 0);
      }
      return { ok: true, value };
    } catch (reason) {
      if (!(reason instanceof AuthorityError)) throw reason;
      const { code, status, message, details } = reason;
      return { ok: false, error: { code, status, message, details } };
    }
  }

  const handler = createHonoFateHandler(
    createFateServer({
      context: ({ adapterContext }: { adapterContext?: { session: Session } }) => {
        if (!adapterContext) throw new Error("Missing reviewer session");
        return adapterContext.session;
      },
      roots: { cursor: view },
      sources: { registry, getSource: () => source },
      // Allow a fully escaped annotated draft or up to 2,000 UTF-16 target pairs.
      maxBodyBytes: 8 * 1024 ** 2,
      maxIds: 8,
      queries: {
        cursor: { resolve: ({ ctx }) => row(ctx) },
        read: {
          resolve: ({ ctx, input }) => {
            const command = input.args;
            if (command?.op !== "snapshot" && command?.op !== "history")
              throw new Error("Invalid read");
            return run(ctx, command as Read);
          },
        },
      },
      mutations: {
        write: {
          type: "__value__",
          resolve: ({ ctx, input }) => {
            if (input?.op !== "saveDraft" && input?.op !== "submit")
              throw new Error("Invalid write");
            return run(ctx, input as Write);
          },
        },
      },
      live: {
        bus,
        maxConnections: 128,
        maxQueueSize: 32,
        maxSubscriptions: 2,
        session: ({ ctx }) => ({ key: ctx.id, signal: ctx.stop.signal, expiresAt: ctx.expiresAt }),
        authorize: ({ ctx, topic: requested }) =>
          requested.kind === "entity" && requested.type === topic && requested.id === ctx.id,
      },
    }),
  );

  app.use("/api/*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    const site = c.req.header("Sec-Fetch-Site");
    if (site && site !== "same-origin" && site !== "none") return c.body(null, 403);
    // Non-simple requests require a preflight across origins. No CORS grants are issued.
    if (
      c.req.method === "POST" &&
      (c.req.header("X-Wedjat") !== "1" ||
        c.req.header("Content-Type")?.split(";")[0] !== "application/json")
    )
      return c.body(null, 403);
    return next();
  });

  app.post("/api/session", bodyLimit({ maxSize: 4096 }), async (c) => {
    const payload = exchange.safeParse(await c.req.json().catch(() => null));
    if (!payload.success) return c.body(null, 400);
    let session = lookup(c);
    const { invite } = payload.data;
    if (invite && session?.token !== invite) {
      try {
        const actor = authority.authenticate(invite);
        if (!canReview(actor)) return c.body(null, 403);
        const cursor = authority.cursor(invite);
        const expiresAt = Math.min(actor.expiresAt ?? Infinity, Date.now() + 86400000);
        const issued = sessions.issue(invite, expiresAt, cursor, getCookie(c, cookie));
        if (!issued) return c.body(null, 503);
        session = issued.session;
        setCookie(c, cookie, issued.cookie, {
          path: "/",
          httpOnly: true,
          sameSite: "Strict",
          expires: new Date(expiresAt),
          secure: c.req.url.startsWith("https:") || c.req.header("X-Forwarded-Proto") === "https",
        });
      } catch (error) {
        return c.body(null, error instanceof AuthorityError ? 401 : 503);
      }
    }
    return session ? c.json({ id: session.id, cursor: session.cursor }) : c.body(null, 401);
  });

  const fate = (c: Context) => {
    const session = lookup(c);
    if (!session || c.req.header("X-Wedjat-Session") !== session.id) return c.body(null, 401);
    return handler({ req: c.req, session });
  };
  app.post("/api/fate", fate);
  app.on(["GET", "POST"], "/api/fate/live", fate);

  app.get("/api/assets/:id", (c) => {
    const session = lookup(c);
    if (!session) return c.body(null, 401);
    try {
      return evidenceResponse(c.req.raw, authority.asset(session.token, c.req.param("id")));
    } catch {
      return c.body(null, 404);
    }
  });
  return notify;
}
