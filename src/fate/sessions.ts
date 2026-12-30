import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Principal } from "../contracts";
import type { Authority } from "../core";
import { AuthorityError } from "../core/validation";
import type { SessionInfo } from "./protocol";

export interface Session extends SessionInfo {
  token: string;
  expiresAt: number;
  stop: AbortController;
}

const record = z.strictObject({
  id: z.uuid(),
  expiresAt: z.int().positive(),
  nonce: z.base64url().length(16),
  tag: z.base64url().length(22),
  ciphertext: z.base64url().max(4096),
});
type Saved = z.infer<typeof record>;
type Entry = {
  saved: Saved;
  timer: ReturnType<typeof setTimeout>;
  active?: Session;
};

const digest = (cookie: string) => createHash("sha256").update(cookie).digest("hex");
export const canReview = (actor: Principal) =>
  actor.roles.includes("view") &&
  actor.roles.every((role) => role === "view" || role === "feedback" || role === "decide");

// Each random cookie is the key for exactly one record. The session cache
// alone contains neither a usable session cookie nor a raw invitation.
export class ReviewerSessions {
  private entries = new Map<string, Entry>();
  private folder?: string;

  constructor(
    private authority: Pick<Authority, "authenticate" | "cursor" | "review">,
    directory?: string,
  ) {
    if (!directory) return;
    this.folder = join(directory, "browser-sessions");
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    for (const name of readdirSync(this.folder)) {
      if (!/^[a-f0-9]{64}$/.test(name)) continue;
      const path = join(this.folder, name);
      try {
        const saved = record.parse(JSON.parse(readFileSync(path, "utf8")));
        if (saved.expiresAt > Date.now() && saved.expiresAt <= Date.now() + 86400000) {
          this.track(name, saved);
          continue;
        }
      } catch {
        // A partial write cannot represent a valid session.
      }
      rmSync(path, { force: true });
    }
  }

  private track(name: string, saved: Saved, active?: Session) {
    const timer = setTimeout(() => this.drop(name), saved.expiresAt - Date.now());
    timer.unref();
    this.entries.set(name, { saved, timer, active });
  }

  private drop(name: string) {
    const entry = this.entries.get(name);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.active?.stop.abort();
    this.entries.delete(name);
    if (this.folder) {
      try {
        rmSync(join(this.folder, name), { force: true });
      } catch {
        // Expiry and grant checks still apply on restart even if cleanup failed.
        console.warn("Could not remove a retired reviewer session file.");
      }
    }
  }

  private metadata({ id, expiresAt }: Pick<Saved, "id" | "expiresAt">) {
    return Buffer.from(JSON.stringify([this.authority.review.id, id, expiresAt]));
  }

  issue(token: string, expiresAt: number, cursor: number, previous?: string) {
    if (previous) this.drop(digest(previous));
    if (this.entries.size >= 256) return;
    const session = { id: randomUUID(), token, expiresAt, cursor, stop: new AbortController() };
    const key = randomBytes(32);
    const cookie = key.toString("base64url");
    const name = digest(cookie);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(this.metadata(session));
    const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    const saved = {
      id: session.id,
      expiresAt,
      nonce: nonce.toString("base64url"),
      tag: cipher.getAuthTag().toString("base64url"),
      ciphertext: ciphertext.toString("base64url"),
    };
    if (this.folder) {
      writeFileSync(join(this.folder, name), JSON.stringify(saved), { flag: "wx", mode: 0o600 });
    }
    this.track(name, saved, session);
    return { cookie, session };
  }

  private restore(cookie: string, saved: Saved): Session {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(cookie, "base64url"),
      Buffer.from(saved.nonce, "base64url"),
      { authTagLength: 16 },
    );
    decipher.setAAD(this.metadata(saved));
    decipher.setAuthTag(Buffer.from(saved.tag, "base64url"));
    const token = Buffer.concat([
      decipher.update(Buffer.from(saved.ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    return {
      id: saved.id,
      expiresAt: saved.expiresAt,
      token,
      cursor: 0,
      stop: new AbortController(),
    };
  }

  lookup(cookie: string) {
    const name = digest(cookie);
    const entry = this.entries.get(name);
    if (!entry) return;
    if (entry.saved.expiresAt > Date.now()) {
      try {
        const session = entry.active ?? this.restore(cookie, entry.saved);
        const actor = this.authority.authenticate(session.token);
        if (canReview(actor)) {
          if (!entry.active) session.cursor = this.authority.cursor(session.token);
          entry.active = session;
          return session;
        }
      } catch {
        // Revoked grants and unreadable records lose access to every route.
      }
    }
    this.drop(name);
  }

  notify(emit: (id: string) => void) {
    for (const [name, { active }] of this.entries) {
      if (!active) continue;
      if (active.expiresAt <= Date.now()) {
        this.drop(name);
        continue;
      }
      try {
        const next = this.authority.cursor(active.token);
        if (next > active.cursor) {
          active.cursor = next;
          emit(active.id);
        }
      } catch (error) {
        // A scheduled notification can race owner shutdown. A closed database
        // does not invalidate a previously issued reviewer session.
        if (error instanceof AuthorityError && error.status === 401) this.drop(name);
      }
    }
  }
}
