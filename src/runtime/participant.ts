import { randomBytes } from "node:crypto";
import type { Hono } from "hono";
import { z } from "zod";
import type { Authority } from "../core";
import { parse } from "../core/validation";
import { evidenceResponse } from "../fate/assets";
import type { ParticipantInvite } from "./api";

const invitation = z.strictObject({
  itemId: z.string().min(1).max(256),
  revision: z.int().positive(),
  variantId: z.string().min(1).max(256),
  artifactIndex: z.int().nonnegative().optional(),
  expiresAt: z.int().positive().optional(),
}) satisfies z.ZodType<ParticipantInvite>;
const formats = new Set(["text/html", "image/png", "image/jpeg", "image/webp", "image/avif"]);
const hour = 3600000;

interface Grant {
  expiresAt: number;
  assetId: string;
  width?: number;
  height?: number;
  theme?: string;
}

// These tokens never enter the review grant store, cookies or peer protocol.
// The private socket selects the immutable artifact. HTTP cannot change it.
export function mountParticipants(app: Hono, authority: Authority, coordinator: string) {
  const grants = new Map<string, Grant>();

  function issue(input: ParticipantInvite) {
    const now = Date.now();
    const {
      itemId,
      revision,
      variantId,
      artifactIndex = 0,
      expiresAt = now + hour,
    } = parse(invitation, input);
    if (expiresAt <= now || expiresAt > now + 24 * hour)
      throw new Error("Participant links must expire within the next 24 hours.");
    const history = authority.execute(coordinator, { op: "history", itemId });
    const item = history.find((entry) => entry.revision === revision);
    if (!item || item.kind === "overview")
      throw new Error("Choose a published detail screen and revision.");
    const variant = item.variants.find((entry) => entry.id === variantId);
    const asset = variant?.artifacts[artifactIndex];
    if (!asset || (variant?.status && variant.status !== "ready") || !formats.has(asset.mime))
      throw new Error("Choose a ready HTML prototype or PNG, JPEG, WebP or AVIF still.");
    authority.asset(coordinator, asset.id);
    for (const [key, grant] of grants) if (grant.expiresAt <= now) grants.delete(key);
    const token = randomBytes(32).toString("base64url");
    const { width, height, theme } = item.scope;
    grants.set(token, { expiresAt, assetId: asset.id, width, height, theme });
    return token;
  }

  // Hono routes HEAD through GET. Preserve the method for evidenceResponse
  // so a validity check never opens a file stream.
  app.get("/api/participant", (c) => {
    const token = /^Bearer ([\w-]+)$/.exec(c.req.header("Authorization") ?? "")?.[1];
    const grant = token && grants.get(token);
    if (!grant || grant.expiresAt <= Date.now()) {
      if (token) grants.delete(token);
      return c.body(null, 403);
    }
    try {
      const file = authority.asset(coordinator, grant.assetId);
      const response = evidenceResponse(c.req.raw, file);
      if (grant.width) response.headers.set("X-Width", String(grant.width));
      if (grant.height) response.headers.set("X-Height", String(grant.height));
      if (grant.theme === "light" || grant.theme === "dark")
        response.headers.set("X-Theme", grant.theme);
      return response;
    } catch {
      return c.body(null, 403);
    }
  });

  return { issue, revoke: (token: string) => grants.delete(token) };
}
