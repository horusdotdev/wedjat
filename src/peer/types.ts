import type { RTCIceServer } from "werift";
import type { Asset, Command, Failure } from "../contracts.ts";

type MaybePromise<T> = T | Promise<T>;
export interface PeerClientOptions {
  /** Private, single-writer directory for one local handle. */
  dir: string;
  iceServers?: RTCIceServer[];
  /** Bind only loopback for local simulations. */
  loopback?: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  onProgress?: (direction: "upload" | "download", verified: number, size: number) => void;
}

export interface PeerFile {
  path: string;
  sha256: string;
  size: number;
  mime: string;
}

export interface PeerOwnerOptions extends PeerClientOptions {
  reviewId: string;
  handle: (credential: string, command: Command, signal: AbortSignal) => MaybePromise<unknown>;
  receive: (credential: string, file: PeerFile, signal: AbortSignal) => MaybePromise<Asset>;
  provide: (credential: string, id: string, signal: AbortSignal) => MaybePromise<string>;
  /** Optional live grant check before every operation, including staging chunks. */
  authorize?: (credential: string, signal: AbortSignal) => MaybePromise<void>;
}

interface Signal {
  version: 1;
  reviewId: string;
  peerId: string;
  generation: number;
  expiresAt: number;
  publicKey: string;
  sdp: string;
  signature: string;
}

export interface PeerOffer extends Signal {
  type: "offer";
  nonce: string;
}
export interface PeerAnswer extends Signal {
  type: "answer";
  offerHash: string;
}
export interface PeerStatus {
  peerId: string;
  reviewId: string;
  state: "idle" | "offered" | "connecting" | "ready" | "closed" | "revoked" | "expired" | "failed";
  error?: string;
}

export class PeerError extends Error implements Failure {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
    this.name = "PeerError";
  }
}

export function check(value: unknown, code = "INVALID_PEER_MESSAGE"): asserts value {
  if (!value) throw new PeerError(code, code.replaceAll("_", " ").toLowerCase());
}

export function failure(e: unknown): Failure {
  // Only deliberately structured domain errors cross the boundary.
  const err = e as Partial<Failure> | null;
  if (
    typeof err?.code === "string" &&
    typeof err.message === "string" &&
    typeof err.status === "number" &&
    err.status >= 400 &&
    err.status < 600
  ) {
    return { code: err.code, message: err.message, status: err.status, details: err.details };
  }
  return { code: "PEER_OPERATION_FAILED", message: "Peer operation failed", status: 500 };
}
