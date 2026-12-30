import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { Command } from "../contracts.ts";
import { Link, type Packet } from "./link.ts";
import { digest, identity, offerHash, read, save, signed, validate } from "./state.ts";
import { chunk, inspect, Stage, type Metadata } from "./transfer.ts";
import {
  check,
  failure,
  type PeerAnswer,
  type PeerOffer,
  type PeerOwnerOptions,
  type PeerStatus,
} from "./types.ts";

interface Grant {
  peerId: string;
  credential: string;
  generation: number;
  publicKey?: string;
  revoked?: boolean;
}
type Session = { link: Link; offer?: PeerOffer };
const commands = new Set([
  "snapshot",
  "history",
  "publish",
  "saveDraft",
  "submit",
  "feedback",
  "ack",
]);

function serve(link: Link, grant: Grant, options: PeerOwnerOptions) {
  const { credential, peerId } = grant;
  const { signal } = link.abort;
  let stage: Stage | undefined;
  let source: { path: string; meta: Metadata; id: string } | undefined;
  // The protocol is stop-and-wait, so a peer cannot advance or replace its
  // staging file while an asynchronous authority call is consuming it.
  let busy = false;
  async function dispatch({ body, bytes }: Packet): Promise<Packet> {
    const req = body as {
      kind: string;
      command: Command;
      meta: Metadata;
      offset: number;
      hash: string;
      id: string;
    };
    check(req && typeof req.kind === "string" && (req.kind === "put" || !bytes?.length));
    await options.authorize?.(credential, signal);
    signal.throwIfAborted();
    switch (req.kind) {
      case "command":
        check(req.command && commands.has(req.command.op), "UNSUPPORTED_COMMAND");
        return { body: await options.handle(credential, req.command, signal) };
      case "begin":
        stage = new Stage(join(options.dir, peerId), req.meta, options.maxBytes);
        return { body: stage.offset };
      case "put":
        check(stage && bytes);
        return { body: stage.append(req.offset, req.hash, bytes) };
      case "finish": {
        check(stage);
        const file = await stage.verify(signal);
        signal.throwIfAborted();
        const asset = await options.receive(credential, file, signal);
        stage = undefined;
        return { body: asset };
      }
      case "read": {
        check(typeof req.id === "string" && req.id.length > 0 && req.id.length <= 512);
        const path = await options.provide(credential, req.id, signal);
        const meta = await inspect(path, "application/octet-stream", signal, options.maxBytes);
        source = { path, id: req.id, meta };
        return { body: meta };
      }
      case "get": {
        check(source);
        const path = await options.provide(credential, source.id, signal);
        signal.throwIfAborted();
        check(path === source.path, "FILE_CHANGED");
        const data = chunk(path, req.offset, source.meta.size);
        return { body: digest(data), bytes: data };
      }
      default:
        check(false, "UNSUPPORTED_COMMAND");
    }
  }
  link.onPacket = (packet) => {
    check(!busy);
    busy = true;
    void dispatch(packet)
      .then(({ body, bytes }) => link.send({ body: { ok: true, value: body }, bytes }))
      .catch((e) => link.send({ body: { ok: false, error: failure(e) } }))
      .catch(() => link.close("failed"))
      .finally(() => {
        busy = false;
      });
  };
}

export class PeerOwner {
  private key;
  private grants: Grant[];
  private sessions = new Map<string, Session>();
  private closed = false;
  constructor(private options: PeerOwnerOptions) {
    this.key = identity(options.dir);
    const saved = read<{ reviewId: string; grants: Grant[] }>(options.dir, "grants.json");
    check(!saved || saved.reviewId === options.reviewId, "REVIEW_MISMATCH");
    this.grants = saved?.grants ?? [];
  }
  private persist() {
    save(this.options.dir, "grants.json", { reviewId: this.options.reviewId, grants: this.grants });
  }
  private grant(peerId: string) {
    check(!this.closed, "PEER_CLOSED");
    const grant = this.grants.find((g) => g.peerId === peerId);
    check(grant, "UNKNOWN_PEER");
    check(!grant.revoked, "PEER_REVOKED");
    return grant;
  }
  async invite(credential: string, ttlMs?: number): Promise<PeerOffer> {
    check(!this.closed && typeof credential === "string" && credential.length > 0, "INVALID_GRANT");
    const peerId = randomUUID();
    this.grants.push({ peerId, credential, generation: 0 });
    try {
      return await this.renew(peerId, ttlMs);
    } catch (error) {
      this.grants = this.grants.filter((g) => g.peerId !== peerId);
      this.sessions.delete(peerId);
      this.persist();
      throw error;
    }
  }
  async renew(peerId: string, ttlMs = 120000): Promise<PeerOffer> {
    check(Number.isSafeInteger(ttlMs) && ttlMs > 0 && ttlMs <= 86400000, "INVALID_TTL");
    const grant = this.grant(peerId);
    const previous = this.sessions.get(peerId);
    const link = new Link(this.options);
    const session: Session = { link };
    this.sessions.set(peerId, session);
    grant.generation++;
    try {
      await previous?.link.close();
      this.persist();
      const sdp = await link.local("offer");
      const offer = signed<PeerOffer>(this.key, {
        type: "offer",
        version: 1,
        peerId,
        reviewId: this.options.reviewId,
        generation: grant.generation,
        nonce: randomUUID(),
        publicKey: this.key.publicKey,
        sdp,
        expiresAt: Date.now() + ttlMs,
        signature: "",
      });
      session.offer = { ...offer };
      link.arm(ttlMs, "offered");
      return offer;
    } catch (e) {
      await link.close("failed");
      throw e;
    }
  }
  async connect(answer: PeerAnswer): Promise<void> {
    const grant = this.grant(answer?.peerId);
    const session = this.sessions.get(grant.peerId);
    check(session?.offer, "INVITE_USED_OR_UNKNOWN");
    const { offer, link } = session;
    validate(answer, "answer", grant.publicKey);
    check(
      offerHash(offer) === answer.offerHash &&
        answer.reviewId === offer.reviewId &&
        offer.generation === answer.generation &&
        offer.expiresAt === answer.expiresAt,
      "SIGNAL_MISMATCH",
    );
    session.offer = undefined;
    grant.publicKey = answer.publicKey;
    this.persist();
    link.arm(this.options.timeoutMs ?? 30000, "connecting");
    serve(link, grant, this.options);
    try {
      await link.pc.setRemoteDescription({ sdp: answer.sdp, type: "answer" });
      await link.ready;
    } catch (e) {
      await link.close("failed");
      throw e;
    }
  }
  status(): PeerStatus[] {
    return this.grants.map(({ peerId, revoked }) => {
      const link = this.sessions.get(peerId)?.link;
      return {
        reviewId: this.options.reviewId,
        peerId,
        state: revoked ? "revoked" : (link?.state ?? "closed"),
        error: link?.error,
      };
    });
  }
  async revoke(peerId: string) {
    const grant = this.grant(peerId);
    grant.revoked = true;
    grant.credential = "";
    try {
      this.persist();
    } finally {
      await this.sessions.get(peerId)?.link.close("revoked");
    }
  }
  async close() {
    this.closed = true;
    await Promise.all([...this.sessions.values()].map((s) => s.link.close()));
  }
}
