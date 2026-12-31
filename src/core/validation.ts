import { z } from "zod";
import type { Command, Failure, Principal, Review, Role } from "../contracts";

export class AuthorityError extends Error implements Failure {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "AuthorityError";
  }
}

export function fail(message: string): never {
  throw new AuthorityError(400, "invalid", message);
}
export function forbid(): never {
  throw new AuthorityError(403, "forbidden", "This operation is outside your grant.");
}
export function missing(entity: string): never {
  throw new AuthorityError(404, "not_found", entity + " not found.");
}
export function conflict(message: string, details?: unknown): never {
  throw new AuthorityError(409, "conflict", message, details);
}
export function requireRole(actor: Principal, role: Role) {
  if (!actor.roles.includes(role)) forbid();
}
export function allowed(actor: Principal, id: string) {
  return !actor.itemIds || actor.itemIds.includes(id);
}

const id = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .refine((s) => [...s].every((c) => c.charCodeAt(0) >= 32));
const title = z.string().trim().min(1).max(1024);
const text = z.string().max(65536);
const natural = z.int().nonnegative();
const positive = z.int().positive();
export const review = z.strictObject({ id, title }) satisfies z.ZodType<Review>;
export const principal = z.strictObject({
  author: id,
  roles: z
    .array(z.enum(["view", "feedback", "decide", "publish", "coordinate", "admin"]))
    .min(1)
    .max(6),
  expiresAt: positive.optional(),
  itemIds: z.array(id).max(20000).optional(),
}) satisfies z.ZodType<Principal>;
export const mimeType = z.enum([
  "text/html",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/jpeg",
  "image/svg+xml",
  "video/webm",
  "video/mp4",
  "video/quicktime",
]);
const scope = z.strictObject({
  theme: id.optional(),
  locale: id.optional(),
  device: id.optional(),
  width: positive.max(32768).optional(),
  height: positive.max(32768).optional(),
  orientation: id.optional(),
  state: id.optional(),
  sheet: id.optional(),
  scenario: title.optional(),
});
const assetId = z.string().regex(/^[0-9a-f]{64}$/);
const asset = z.strictObject({
  id: assetId,
  mime: mimeType,
  size: natural,
});
const coordinate = z.number().min(0).max(1);
const nonblank = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !!value.trim(), "Cannot be blank.");
const annotation = z
  .strictObject({
    id,
    variantId: id,
    assetId,
    x: coordinate,
    y: coordinate,
    width: coordinate,
    height: coordinate,
    text: nonblank(2000),
    offset: natural,
    screen: nonblank(256).optional(),
    theme: z.enum(["light", "dark"]).optional(),
  })
  .refine(
    ({ x, y, width, height }) =>
      (width === 0) === (height === 0) && x + width <= 1 && y + height <= 1,
    "Mark a point or a rectangle entirely inside the evidence.",
  );
const point = z.tuple([coordinate, coordinate]);
const walkthroughStep = z.strictObject({
  target: z.string().trim().min(1, "Provide a CSS selector for one control.").max(200),
  delayMs: z.int().min(500).max(5000).default(1500),
  gesture: z
    .strictObject({
      from: point,
      to: point,
      durationMs: z.int().min(200).max(3000).default(700),
    })
    .optional(),
});
const variant = z.strictObject({
  id,
  title,
  description: text.trim().min(1).optional(),
  walkthrough: z
    .array(walkthroughStep)
    .min(1, "Add at least one walkthrough step targeting a real control.")
    .max(16)
    .optional(),
  artifacts: z.array(asset).max(256),
  role: z.enum(["before", "after", "option"]).optional(),
  status: z.enum(["pending", "ready", "failed"]).optional(),
  producer: id.optional(),
  requestId: id.optional(),
});
const finding = z.strictObject({
  severity: z.enum(["high", "medium", "low", "keep"]),
  heuristic: title,
  evidence: text,
  recommendation: text,
  verify: text,
  focus: z
    .strictObject({
      x: coordinate,
      y: coordinate,
      width: coordinate.positive(),
      height: coordinate.positive(),
    })
    .refine(
      ({ x, y, width, height }) => x + width <= 1 && y + height <= 1,
      "Keep the highlighted area inside the screenshot.",
    )
    .optional(),
});
const suggestion = z.strictObject({
  choices: z.array(id).min(1).max(128),
  reason: text,
  downside: text.optional(),
  dissent: text.optional(),
  coverage: text.optional(),
});
const publishItem = z.strictObject({
  id,
  title,
  kind: z.enum(["overview", "concept", "proposal", "finding", "change"]),
  section: title.optional(),
  scope: scope.optional(),
  parent: natural.optional(),
  variants: z.array(variant).max(128),
  question: text.optional(),
  finding: finding.optional(),
  suggestion: suggestion.optional(),
  sourceId: id.optional(),
});
const target = { itemId: id, revision: positive, variantId: id.optional(), version: natural };
const request = z.strictObject({ text, count: positive.max(100), variantId: id.optional() });
export const command = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("snapshot") }),
  z.strictObject({ op: z.literal("history"), itemId: id }),
  z.strictObject({ op: z.literal("publish"), items: z.array(publishItem).min(1).max(2000) }),
  z.strictObject({
    op: z.literal("saveDraft"),
    draft: z.object({
      ...target,
      decision: z.enum(["approve", "discard", "choose", "defer"]).optional(),
      choices: z.array(id).max(128).optional(),
      note: text.optional(),
      annotations: z.array(annotation).max(64).optional(),
      request: request.optional(),
    }),
  }),
  z.strictObject({
    op: z.literal("submit"),
    retryKey: id,
    entries: z.array(z.object(target)).min(1).max(2000),
  }),
  z.strictObject({
    op: z.literal("feedback"),
    since: natural.optional(),
    limit: positive.max(2000).optional(),
  }),
  z.strictObject({ op: z.literal("ack"), submissionId: id }),
]) satisfies z.ZodType<Command>;
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  let result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    fail(issue.path.join(".") + " " + issue.message);
  }
  return result.data;
}
