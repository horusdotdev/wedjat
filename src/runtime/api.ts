import type { PeerAnswer, PeerOffer, PeerStatus } from "../peer/types";
import type {
  Asset,
  FeedbackPage,
  Item,
  PublishItem,
  PublishResult,
  Review,
  Snapshot,
  Submission,
  Variant,
} from "../contracts.ts";

/** Paths resolve against the runner's working directory. String paths infer the MIME type. Supply a directory containing a dedicated static index.html export to inline its local resources. */
export type LocalAsset = string | { path: string; mime?: string } | Asset;
export type LocalVariant = Omit<Variant, "artifacts"> & { artifacts: LocalAsset[] };
export type LocalItem = Omit<PublishItem, "variants"> & { variants: LocalVariant[] };
export type FeedbackOptions = { since?: number; limit?: number };

export interface ReviewerInvite {
  author: string;
  /** Default 'decide'. Publish and agent credentials never cross into the browser. */
  access?: "view" | "feedback" | "decide";
  expiresAt?: number;
  itemIds?: string[];
}

/** A private first-use trial scoped to one artifact in one published revision. */
export interface ParticipantInvite {
  itemId: string;
  revision: number;
  variantId: string;
  /** Zero-based. Defaults to the first artifact. */
  artifactIndex?: number;
  /** Epoch milliseconds. Defaults to one hour, at most one day. Stops with the owner. */
  expiresAt?: number;
}

export interface Session extends Review {
  /** Plain loopback origin. Forward this port before appending the invite fragment. */
  origin: string;
  peers: PeerTools;
  /** Private invitation for the default reviewer. Treat as a secret. */
  url: string;
  invite(options: ReviewerInvite): Promise<string>;
  participant(options: ParticipantInvite): Promise<string>;
  revoke(invitationUrl: string): Promise<void>;
  publish(items: LocalItem | LocalItem[]): Promise<PublishResult>;
  inspect(): Promise<Snapshot>;
  history(itemId: string): Promise<Item[]>;
  feedback: {
    read(options?: FeedbackOptions): Promise<FeedbackPage>;
    wait(
      options?: FeedbackOptions & { timeout?: number; signal?: AbortSignal },
    ): Promise<FeedbackPage>;
    ack(submissionId: string): Promise<Submission>;
  };
  stop(): Promise<void>;
}

export interface PeerTools {
  invite(options: {
    author: string;
    itemIds: string[];
    expiresAt?: number;
    ttlMs?: number;
  }): Promise<PeerOffer>;
  renew(peerId: string): Promise<PeerOffer>;
  connect(answer: PeerAnswer): Promise<void>;
  status(): Promise<PeerStatus[]>;
  revoke(peerId: string): Promise<void>;
}
export interface PeerSession extends Pick<
  Session,
  "publish" | "inspect" | "history" | "feedback" | "stop"
> {
  ready(): Promise<void>;
  status(): Promise<PeerStatus>;
  upload(input: LocalAsset): Promise<Asset>;
  download(assetId: string, destination: string): Promise<void>;
}
export interface Wedjat {
  peers: {
    accept(offer: PeerOffer): Promise<PeerAnswer>;
    open(peerId: string): Promise<PeerSession>;
  };
  create(input: { title: string; id?: string }): Promise<Session>;
  /** Connect only to a running owner. Throws if the review is stopped. */
  attach(id: string): Promise<Session>;
  open(id: string): Promise<Session>;
  resume(id: string): Promise<Session>;
}
