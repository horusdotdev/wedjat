import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Authority } from "../core";
import { fail, forbid, parse } from "../core/validation";
import { networkOptions } from "./state";
import { PeerOwner } from "../peer";
import { load, store } from "../runtime/storage";

const invite = z.strictObject({
  author: z.string().trim().min(1).max(200),
  itemIds: z.array(z.string()).min(1).max(20_000),
  expiresAt: z.int().positive().optional(),
  ttlMs: z.int().positive().optional(),
});

type Grant = { token: string; expiresAt: number };

/** This side of the link lives behind the owner's private control socket. */
export function createLink(dir: string, authority: Authority, notify: () => void) {
  const file = "peer-grants.json";
  const grants = new Map<string, Grant>(existsSync(join(dir, file)) ? load(dir, file) : []);
  const save = () => store(dir, file, [...grants]);
  const transport = new PeerOwner({
    ...networkOptions(),
    dir: join(dir, "transport"),
    reviewId: authority.review.id,
    authorize(token, signal) {
      signal.throwIfAborted();
      authority.authenticate(token);
    },
    handle(token, command, signal) {
      signal.throwIfAborted();
      switch (command.op) {
        case "snapshot":
        case "history":
        case "publish":
        case "feedback":
        case "ack": {
          const value = authority.execute(token, command);
          if (command.op === "publish" || command.op === "ack") notify();
          return value;
        }
        default:
          return forbid();
      }
    },
    receive(token, file, signal) {
      signal.throwIfAborted();
      return authority.putAssetFile(token, file.path, file.mime);
    },
    provide(token, id, signal) {
      signal.throwIfAborted();
      return authority.asset(token, id).path;
    },
  });

  function authorize(id: string) {
    const grant = grants.get(id);
    if (!grant) forbid();
    authority.authenticate(grant.token);
  }

  async function revoke(id: string) {
    const grant = grants.get(id);
    if (!grant) forbid();
    // Deny the next command immediately, even if closing the channel fails.
    authority.revoke(grant.token);
    await transport.revoke(id);
    grants.delete(id);
    save();
  }

  // Recheck on startup and close expired channels even during an otherwise idle
  // transfer. Authority methods independently enforce expiry on every request.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  function scheduleExpiry() {
    clearTimeout(timer);
    if (closed || !grants.size) return;
    let next = Infinity;
    for (const grant of grants.values()) next = Math.min(next, grant.expiresAt);
    timer = setTimeout(
      async () => {
        for (const [id, grant] of grants) {
          if (closed) return;
          if (grant.expiresAt <= Date.now()) await revoke(id).catch(() => {});
        }
        scheduleExpiry();
      },
      Math.max(100, Math.min(next - Date.now(), 2_147_483_647)),
    );
    timer.unref();
  }
  scheduleExpiry();

  async function handle(body: any) {
    if (closed) fail("The review is closing.");
    switch (body.action) {
      case "invite": {
        const options = parse(invite, body.options);
        const now = Date.now();
        const expiresAt = options.expiresAt ?? now + 86_400_000;
        if (expiresAt <= now) fail("Choose a future producer grant expiry.");
        // Asset ownership and delivery are keyed by author. Reusing a display
        // name must never inherit someone else's variants, feedback or files.
        const token = authority.issue({
          author: options.author + " (peer " + crypto.randomUUID() + ")",
          itemIds: options.itemIds,
          roles: ["view", "publish"],
          expiresAt,
        });
        try {
          const offer = await transport.invite(
            token,
            Math.min(options.ttlMs ?? 120_000, expiresAt - now),
          );
          grants.set(offer.peerId, { token, expiresAt });
          save();
          scheduleExpiry();
          return offer;
        } catch (error) {
          authority.revoke(token);
          throw error;
        }
      }
      case "status":
        return transport.status();
      case "renew":
        authorize(body.peerId);
        return transport.renew(body.peerId);
      case "connect":
        authorize(body.answer?.peerId);
        await transport.connect(body.answer);
        return null;
      case "revoke":
        await revoke(body.peerId);
        scheduleExpiry();
        return null;
      default:
        return fail("Unknown peer operation.");
    }
  }

  return {
    handle,
    active: () =>
      transport
        .status()
        .some(
          (peer) =>
            peer.state === "ready" || peer.state === "offered" || peer.state === "connecting",
        ),
    async close() {
      closed = true;
      clearTimeout(timer);
      await transport.close();
    },
  };
}
