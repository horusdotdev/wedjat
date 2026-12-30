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

/** Paths resolve against the runner's working directory. String paths infer the MIME type. */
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

export interface Session extends Review {
  /** Plain loopback origin. Forward this port before appending the invite fragment. */
  origin: string;
  /** Private invitation for the default reviewer. Treat as a secret. */
  url: string;
  invite(options: ReviewerInvite): Promise<string>;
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

export interface Wedjat {
  create(input: { title: string; id?: string }): Promise<Session>;
  open(id: string): Promise<Session>;
  resume(id: string): Promise<Session>;
}
