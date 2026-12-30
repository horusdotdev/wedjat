import { constants, copyFileSync, linkSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import type { Asset, Command, Failure, Result } from "../contracts.ts";
import { Link, type Packet } from "./link.ts";
import { digest, identity, offerHash, read, save, signed, validate } from "./state.ts";
import { chunk, inspect, Stage, type Metadata } from "./transfer.ts";
import {
  check,
  PeerError,
  type PeerAnswer,
  type PeerClientOptions,
  type PeerOffer,
  type PeerStatus,
} from "./types.ts";

interface Pair {
  reviewId: string;
  peerId: string;
  generation: number;
  publicKey: string;
}

export class PeerClient {
  private key;
  private pair?: Pair;
  private link?: Link;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private options: PeerClientOptions) {
    this.key = identity(options.dir);
    this.pair = read<Pair>(options.dir, "pair.json");
  }

  async accept(offer: PeerOffer): Promise<PeerAnswer> {
    validate(offer, "offer", this.pair?.publicKey);
    const { peerId, reviewId, generation, expiresAt, publicKey } = offer;
    check(
      !this.pair || (this.pair.peerId === peerId && this.pair.reviewId === reviewId),
      "PEER_MISMATCH",
    );
    check(!this.pair || this.pair.generation < generation, "INVITE_USED");
    this.pair = { peerId, reviewId, generation, publicKey };
    save(this.options.dir, "pair.json", this.pair);
    const previous = this.link;
    const link = (this.link = new Link(this.options));
    link.arm(this.options.timeoutMs ?? 30000, "connecting");
    try {
      await previous?.close();
      await link.pc.setRemoteDescription({ sdp: offer.sdp, type: "offer" });
      const sdp = await link.local("answer");
      check(expiresAt > Date.now(), "INVITE_EXPIRED");
      return signed<PeerAnswer>(this.key, {
        type: "answer",
        version: 1,
        peerId,
        reviewId,
        generation,
        expiresAt,
        sdp,
        publicKey: this.key.publicKey,
        offerHash: offerHash(offer),
        signature: "",
      });
    } catch (e) {
      await link.close("failed");
      throw e;
    }
  }

  status(): PeerStatus {
    return {
      peerId: this.pair?.peerId ?? "",
      reviewId: this.pair?.reviewId ?? "",
      state: this.link?.state ?? (this.pair ? "closed" : "idle"),
      error: this.link?.error,
    };
  }
  async ready() {
    check(this.link, "NOT_PAIRED");
    await this.link.ready;
    this.link.abort.signal.throwIfAborted();
  }
  async close() {
    await this.link?.close();
  }

  private run<T>(fn: (link: Link) => Promise<T>): Promise<T> {
    const link = this.link;
    const task = this.queue.then(async () => {
      check(link, "NOT_PAIRED");
      await link.ready;
      link.abort.signal.throwIfAborted();
      return fn(link);
    });
    this.queue = task.catch(() => {});
    return task;
  }

  private async request(link: Link, body: unknown, bytes?: Buffer): Promise<Packet> {
    const { signal } = link.abort;
    signal.throwIfAborted();
    const timer = setTimeout(() => void link.close("failed"), this.options.timeoutMs ?? 30000);
    let cancel: () => void;
    try {
      return await new Promise<Packet>((resolve, reject) => {
        cancel = () => reject(signal.reason);
        signal.addEventListener("abort", cancel, { once: true });
        link.onPacket = (packet) => {
          const response = packet.body as { ok: boolean; value?: unknown; error: Failure };
          check(response && typeof response.ok === "boolean");
          if (response.ok) resolve({ body: response.value, bytes: packet.bytes });
          else {
            const { code, message, status, details } = response.error;
            reject(new PeerError(code, message, status, details));
          }
        };
        void link.send({ body, bytes }).catch(reject);
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel!);
      link.onPacket = undefined;
    }
  }

  call<C extends Command>(command: C): Promise<Result<C>> {
    return this.run(
      async (link) => (await this.request(link, { kind: "command", command })).body as Result<C>,
    );
  }

  upload(path: string, mime = "application/octet-stream"): Promise<Asset> {
    return this.run(async (link) => {
      const meta = await inspect(path, mime, link.abort.signal, this.options.maxBytes);
      let offset = (await this.request(link, { kind: "begin", meta })).body as number;
      check(Number.isSafeInteger(offset) && offset >= 0 && offset <= meta.size);
      this.options.onProgress?.("upload", offset, meta.size);
      while (offset < meta.size) {
        const bytes = chunk(path, offset, meta.size);
        const ack = await this.request(link, { kind: "put", offset, hash: digest(bytes) }, bytes);
        check(ack.body === offset + bytes.length);
        offset += bytes.length;
        this.options.onProgress?.("upload", offset, meta.size);
      }
      return (await this.request(link, { kind: "finish" })).body as Asset;
    });
  }

  download(id: string, destination: string): Promise<void> {
    return this.run(async (link) => {
      const meta = (await this.request(link, { kind: "read", id })).body as Metadata;
      const stage = new Stage(join(this.options.dir, "download"), meta, this.options.maxBytes);
      this.options.onProgress?.("download", stage.offset, meta.size);
      while (stage.offset < meta.size) {
        const { body, bytes } = await this.request(link, { kind: "get", offset: stage.offset });
        check(bytes && typeof body === "string");
        stage.append(stage.offset, body, bytes);
        this.options.onProgress?.("download", stage.offset, meta.size);
      }
      const file = await stage.verify(link.abort.signal);
      // Even across filesystems a crash cannot leave a partial destination.
      // Link a complete private copy without replacing an existing local file.
      const temp = join(dirname(destination), ".wedjat-" + randomUUID());
      copyFileSync(file.path, temp, constants.COPYFILE_EXCL);
      try {
        linkSync(temp, destination);
      } finally {
        unlinkSync(temp);
      }
    });
  }
}
