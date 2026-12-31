// Shared wire types. All timestamps are epoch milliseconds. Asset bytes travel separately.
export type Role = "view" | "feedback" | "decide" | "publish" | "coordinate" | "admin";
export interface Principal {
  author: string;
  roles: Role[];
  expiresAt?: number;
  /** Optional allow-list, fixed at grant time. */
  itemIds?: string[];
}
export interface Review {
  id: string;
  title: string;
}
export interface Asset {
  id: string;
  mime: string;
  size: number;
}
export interface Scope {
  theme?: string;
  locale?: string;
  device?: string;
  width?: number;
  height?: number;
  orientation?: string;
  state?: string;
  sheet?: string;
  scenario?: string;
}
export interface WalkthroughStep {
  /** CSS selector matching exactly one visible, enabled control inside the isolated preview when the step runs. */
  target: string;
  /** Wait before this action, including the first. Integer milliseconds from 500 to 5000. Default 1500. */
  delayMs?: number;
  /** Omit to click. After the delay, drag linearly between [x, y] points relative to the target (0–1 from its top left). Use identical points to hold. */
  gesture?: {
    from: [number, number];
    to: [number, number];
    /** Integer milliseconds from 200 to 3000. Default 700. */
    durationMs?: number;
  };
}
export interface Variant {
  id: string;
  title: string;
  /** Explain the direction. Each overview variant requires this and exactly one ready HTML prototype or PNG, JPEG, WebP or AVIF still. */
  description?: string;
  /** Required for each published HTML overview variant only. Supply 1–16 steps showing a task and its outcome. */
  walkthrough?: WalkthroughStep[];
  artifacts: Asset[];
  role?: "before" | "after" | "option";
  status?: "pending" | "ready" | "failed";
  producer?: string;
  requestId?: string;
}
export interface Finding {
  severity: "high" | "medium" | "low" | "keep";
  heuristic: string;
  evidence: string;
  recommendation: string;
  verify: string;
  /** Highlight a rectangle on the first variant's first screenshot. Coordinates are fractions from its top left, with positive dimensions entirely inside the image. */
  focus?: { x: number; y: number; width: number; height: number };
}
export interface Suggestion {
  choices: string[];
  reason: string;
  downside?: string;
  dissent?: string;
  coverage?: string;
}
export interface PublishItem {
  /** Stable across revisions. Different device/theme/etc scopes require separate IDs. */
  id: string;
  title: string;
  /** A coordinator can publish one optional overview per review. It opens first and accepts general notes only. */
  kind: "overview" | "concept" | "finding" | "proposal" | "change";
  section?: string;
  scope?: Scope;
  /** Required on updates. Omitted on creation. */
  parent?: number;
  /** Merged by variant ID, preserving omitted siblings. */
  variants: Variant[];
  question?: string;
  finding?: Finding;
  suggestion?: Suggestion;
  /** Item ID of the finding or proposal addressed by this change. */
  sourceId?: string;
}
export interface Item extends PublishItem {
  revision: number;
  section: string;
  scope: Scope;
  publishedAt: number;
  producer: string;
}
export interface Target {
  itemId: string;
  revision: number;
  variantId?: string;
}
export interface DraftRef extends Target {
  version: number;
}
export type Decision = "approve" | "discard" | "defer" | "choose";
export interface VariantRequest {
  text: string;
  count: number;
  variantId?: string;
}
/** On the enclosing item revision, in normalized coordinates from the asset's top left. */
export interface Annotation {
  id: string;
  variantId: string;
  assetId: string;
  x: number;
  y: number;
  /** Both dimensions are zero for a point. */
  width: number;
  height: number;
  /** Nonblank, up to 2,000 UTF-16 code units. */
  text: string;
  /** UTF-16 insertion index in the plain note (default empty). Ties use array order. */
  offset: number;
  screen?: string;
  theme?: "light" | "dark";
}
export interface Feedback {
  decision?: Decision;
  choices?: string[];
  note?: string;
  /** Up to 64 inline comments with distinct IDs, ordered by offset. */
  annotations?: Annotation[];
  request?: VariantRequest;
}
export interface Draft extends DraftRef, Feedback {
  author: string;
  updatedAt: number;
  dirty: boolean;
}
export interface Entry extends Draft {
  changed: (keyof Feedback)[];
  previousSubmissionId?: string;
  requestId?: string;
  /** Last submitted change to the plain note or its annotations. */
  noteOrigin?: { revision: number; version: number };
}
export interface Submission {
  id: string;
  author: string;
  retryKey: string;
  submittedAt: number;
  cursor: number;
  entries: Entry[];
  acknowledgedBy: string[];
}
export interface Snapshot {
  review: Review;
  principal: Principal;
  items: Item[];
  /** Only this author's drafts. Includes drafts targeting older revisions. */
  drafts: Draft[];
  submissions: Submission[];
  cursor: number;
}
export interface FeedbackPage {
  submissions: Submission[];
  cursor: number;
}
export interface PublishResult {
  items: Item[];
  cursor: number;
}
export type Command =
  | { op: "snapshot" }
  | { op: "history"; itemId: string }
  | { op: "publish"; items: PublishItem[] }
  /** Replace the complete draft. Use version 0 for a new target. */
  | { op: "saveDraft"; draft: DraftRef & Feedback }
  | { op: "submit"; retryKey: string; entries: DraftRef[] }
  | { op: "feedback"; since?: number; limit?: number }
  | { op: "ack"; submissionId: string };
export interface Results {
  snapshot: Snapshot;
  history: Item[];
  publish: PublishResult;
  saveDraft: Draft;
  submit: Submission;
  feedback: FeedbackPage;
  ack: Submission;
}
export type Result<C extends Command> = Results[C["op"]];
export interface Failure {
  code: string;
  message: string;
  status: number;
  details?: unknown;
}
