import { createHash, randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual as same } from "node:util";
import { eq } from "drizzle-orm";
import type {
  Asset,
  Command,
  Draft,
  DraftRef,
  Entry,
  Feedback,
  FeedbackPage,
  Item,
  Principal,
  PublishItem,
  Result,
  Review,
  Submission,
  Target,
  Variant,
} from "../contracts";
import { grants, open } from "./database";
import { Evidence } from "./evidence";
import {
  allowed,
  AuthorityError,
  command,
  conflict,
  fail,
  forbid,
  missing,
  parse,
  principal,
  requireRole,
} from "./validation";
export { AuthorityError };

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const target = (row: Target) => JSON.stringify([row.itemId, row.revision, row.variantId ?? null]);
const fields = ["note", "annotations", "decision", "choices", "request"] as const;
const changed = (next: Feedback, prior?: Feedback) =>
  fields.filter((k) => (k === "request" ? !!next.request : !same(next[k], prior?.[k])));
// A cleared or deferred draft can still withdraw a previously submitted final decision.
function authorizeDecision(actor: Principal, ...states: (Feedback | undefined)[]) {
  if (states.some((state) => state?.decision && state.decision !== "defer"))
    requireRole(actor, "decide");
}
const publisher = (actor: Principal) =>
  actor.roles.includes("coordinate") || actor.roles.includes("publish");
const unique = (items: string[]) => {
  if (items.length !== new Set(items).size) fail("Duplicate identifier.");
};
const previewFormats = new Set([
  "text/html",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/avif",
]);
function checkOverview(item: Item) {
  if (item.suggestion || item.finding || item.sourceId)
    fail("Put suggestions, findings and linked changes on the detail screens.");
  for (const variant of item.variants) {
    if (!variant.description) fail("Describe each overview variant.");
    if (
      (variant.status && variant.status !== "ready") ||
      variant.artifacts.length !== 1 ||
      !previewFormats.has(variant.artifacts[0].mime)
    )
      fail(
        "Each overview variant needs one ready HTML prototype or PNG, JPEG, WebP or AVIF still.",
      );
  }
}
function checkAnnotations(item: Item, { annotations, note = "", variantId }: DraftRef & Feedback) {
  if (!annotations?.length) return;
  unique(annotations.map((a) => a.id));
  let offset = 0;
  for (const mark of annotations) {
    if (mark.offset < offset || mark.offset > note.length)
      fail("Place annotations in order within the note.");
    offset = mark.offset;
    if (variantId && mark.variantId !== variantId)
      fail("The annotation must refer to the current variant.");
    const variant = item.variants.find((v) => v.id === mark.variantId);
    const asset = variant?.artifacts.find((a) => a.id === mark.assetId);
    if (
      !asset ||
      (variant?.status && variant.status !== "ready") ||
      !previewFormats.has(asset.mime)
    )
      fail("Annotate a ready HTML prototype or PNG, JPEG, WebP or AVIF still on this revision.");
  }
}
function ensureScope(actor: Principal, itemId: string) {
  if (!allowed(actor, itemId)) forbid();
}
interface DraftRow {
  body: string;
  previous: string | null;
}
interface Previous {
  id: string;
  entry: Entry;
}
interface ReceiptRow {
  body: string;
  payload: string;
}

/** One instance belongs to a single review owner. The host holds the exclusive owner lock. */
export class Authority {
  readonly review: Review;
  private readonly sql;
  private readonly db;
  private readonly evidence: Evidence;
  constructor(directory: string, init?: Review) {
    const opened = open(directory, init);
    this.review = Object.freeze(opened.review);
    this.sql = opened.sql;
    this.db = opened.db;
    this.evidence = new Evidence(this.sql, directory);
  }
  close() {
    this.sql.close();
  }

  /** Local issuer privilege. Neither command dispatch nor the reviewer route can mint grants. */
  issue(input: Principal): string {
    const grant = parse(principal, input);
    if (
      (publisher(grant) || grant.roles.includes("admin")) &&
      (grant.roles.includes("feedback") || grant.roles.includes("decide"))
    )
      fail("Use separate producer and human grants.");
    const token = randomBytes(32).toString("base64url");
    this.db
      .insert(grants)
      .values({ digest: digest(token), principal: grant })
      .run();
    return token;
  }
  revoke(token: string) {
    this.db
      .delete(grants)
      .where(eq(grants.digest, digest(token)))
      .run();
  }
  authenticate(token: string): Principal {
    const row =
      typeof token === "string" &&
      this.db
        .select()
        .from(grants)
        .where(eq(grants.digest, digest(token)))
        .get();
    if (!row || (row.principal.expiresAt !== undefined && row.principal.expiresAt <= Date.now()))
      throw new AuthorityError(401, "unauthorized", "Missing, expired or revoked grant.");
    return row.principal;
  }
  putAsset(token: string, bytes: Uint8Array, mime: string): Asset {
    return this.evidence.put(this.authenticate(token), bytes, mime);
  }
  putAssetFile(token: string, path: string, mime: string): Asset {
    return this.evidence.put(this.authenticate(token), path, mime);
  }
  asset(token: string, id: string) {
    return this.evidence.resolve(this.authenticate(token), id);
  }
  cursor(token: string) {
    return this.position(this.authenticate(token));
  }

  private position(actor: Principal) {
    const key = actor.roles.includes("feedback") ? actor.author : null;
    return this.sql
      .query<{ seq: number }, [string | null]>(
        "SELECT coalesce(max(seq),0) AS seq FROM events WHERE privateTo IS NULL OR privateTo=?",
      )
      .get(key)!.seq;
  }
  private event(author: string | null = null) {
    return Number(
      this.sql.run("INSERT INTO events(privateTo) VALUES(?)", [author]).lastInsertRowid,
    );
  }
  execute<C extends Command>(token: string, input: C): Result<C> {
    const actor = this.authenticate(token);
    const cmd = parse(command, input);
    return this.dispatch(actor, cmd) as Result<C>;
  }
  private dispatch(actor: Principal, cmd: Command) {
    switch (cmd.op) {
      case "snapshot": {
        requireRole(actor, "view");
        const items = this.sql
          .query<{ body: string }, []>(`
          SELECT r.body FROM revisions r JOIN (SELECT item,max(revision) AS revision,min(rowid) AS pos FROM revisions GROUP BY item) latest
          USING(item,revision) ORDER BY latest.pos`)
          .all()
          .map((row) => JSON.parse(row.body) as Item)
          .filter((item) => allowed(actor, item.id))
          .sort((a, b) => Number(b.kind === "overview") - Number(a.kind === "overview"));
        const drafts = actor.roles.includes("feedback")
          ? this.sql
              .query<{ body: string }, [string]>("SELECT body FROM drafts WHERE author=?")
              .all(actor.author)
              .map((row) => JSON.parse(row.body) as Draft)
              .filter((draft) => allowed(actor, draft.itemId))
          : [];
        const submissions =
          actor.roles.includes("feedback") || publisher(actor)
            ? this.page(actor, 0).submissions
            : [];
        return {
          review: this.review,
          principal: actor,
          items,
          drafts,
          submissions,
          cursor: this.position(actor),
        };
      }
      case "history":
        requireRole(actor, "view");
        ensureScope(actor, cmd.itemId);
        return this.sql
          .query<{ body: string }, [string]>(
            "SELECT body FROM revisions WHERE item=? ORDER BY revision DESC",
          )
          .all(cmd.itemId)
          .map((row) => JSON.parse(row.body) as Item);
      case "publish":
        requireRole(actor, "publish");
        unique(cmd.items.map((item) => item.id));
        return this.sql
          .transaction(() => {
            const items = cmd.items.map((item) => this.publish(actor, item));
            return { items, cursor: this.position(actor) };
          })
          .immediate();
      case "saveDraft":
        requireRole(actor, "feedback");
        return this.sql.transaction(() => this.save(actor, cmd.draft)).immediate();
      case "submit":
        requireRole(actor, "feedback");
        return this.sql
          .transaction(() => this.submit(actor, cmd.retryKey, cmd.entries))
          .immediate();
      case "feedback":
        if (!publisher(actor)) forbid();
        return this.page(actor, cmd.since ?? 0, cmd.limit ?? 100);
      case "ack":
        if (!publisher(actor)) forbid();
        return this.sql
          .transaction(() => {
            const row = this.sql
              .query<ReceiptRow, [string]>("SELECT body,payload FROM submissions WHERE id=?")
              .get(cmd.submissionId);
            if (!row || !this.visible(actor, row)) missing("Submission");
            if (
              this.sql.run("INSERT OR IGNORE INTO acknowledgements VALUES(?,?)", [
                cmd.submissionId,
                actor.author,
              ]).changes
            )
              this.event();
            return this.visible(actor, row)!;
          })
          .immediate();
    }
  }

  private readItem(id: string, revision?: number): Item | undefined {
    const row =
      revision === undefined
        ? this.sql
            .query<{ body: string }, [string]>(
              "SELECT body FROM revisions WHERE item=? ORDER BY revision DESC LIMIT 1",
            )
            .get(id)
        : this.sql
            .query<{ body: string }, [string, number]>(
              "SELECT body FROM revisions WHERE item=? AND revision=?",
            )
            .get(id, revision);
    if (row) return JSON.parse(row.body);
  }

  private publish(actor: Principal, input: PublishItem): Item {
    ensureScope(actor, input.id);
    if (input.kind === "overview") requireRole(actor, "coordinate");
    const current = this.readItem(input.id);
    if ((input.parent ?? 0) !== (current?.revision ?? 0))
      conflict("The parent revision changed. Refresh and retry.", { current: current ?? null });
    if (
      current &&
      (input.kind !== current.kind || (input.scope && !same(current.scope, input.scope)))
    )
      fail("Use a new item ID for another kind or scope.");
    // Kind is immutable. Check the first revisions inside the publish transaction.
    if (
      input.kind === "overview" &&
      !current &&
      this.sql
        .query(
          "SELECT 1 FROM revisions WHERE revision=1 AND json_extract(body,'$.kind')='overview' LIMIT 1",
        )
        .get()
    )
      fail("A review has one overview. Update the existing overview using its parent revision.");
    if (input.sourceId === input.id) fail("An item cannot be its own source.");
    if (input.sourceId) {
      ensureScope(actor, input.sourceId);
      if (!this.readItem(input.sourceId)) missing("Source item");
    }
    const coordinator = actor.roles.includes("coordinate");
    const variants = new Map(current?.variants.map((v) => [v.id, v]));
    unique(input.variants.map((v) => v.id));
    for (const v of input.variants) {
      const old = variants.get(v.id);
      if (!coordinator && old?.producer && old.producer !== actor.author) forbid();
      if (v.producer && v.producer !== actor.author && !coordinator) forbid();
      // Only supplied variants need new steps. Omitted pre-0.1.5 siblings remain usable.
      const interactiveOverview = input.kind === "overview" && v.artifacts[0]?.mime === "text/html";
      if (interactiveOverview && !v.walkthrough)
        fail(
          `HTML overview variant "${v.id}" needs a walkthrough. Add 1–16 steps targeting real controls, e.g. walkthrough: [{ target: "#open" }].`,
        );
      if (!interactiveOverview && v.walkthrough)
        fail(
          "Use walkthrough steps only on HTML overview variants. Omit them from stills and detail items.",
        );
      if ((!v.status || v.status === "ready") && !v.artifacts.length)
        fail("Ready variants require evidence.");
      for (const asset of v.artifacts) this.evidence.link(actor, input.id, asset);
      const next: Variant = { ...v };
      // A coordinator can reserve an unclaimed slot before its producer joins.
      if (v.producer || v.status !== "pending" || !coordinator)
        next.producer = v.producer ?? actor.author;
      variants.set(v.id, next);
    }
    const next: Item = {
      ...current,
      ...input,
      section: input.section ?? current?.section ?? "Review",
      scope: input.scope ?? current?.scope ?? {},
      variants: [...variants.values()],
      producer: current?.producer ?? actor.author,
      revision: (current?.revision ?? 0) + 1,
      publishedAt: Date.now(),
    };
    if (!next.variants.length && !next.finding) fail("Publish at least one variant or finding.");
    if (next.kind === "overview") checkOverview(next);
    if (next.finding?.focus) {
      const first = next.variants[0];
      const image = first?.artifacts[0];
      if (
        next.kind !== "finding" ||
        !image ||
        (first.status && first.status !== "ready") ||
        image.mime === "text/html" ||
        !previewFormats.has(image.mime)
      )
        fail("Highlight the first screenshot of a finding. Use a ready PNG, JPEG, WebP or AVIF.");
      if (!input.finding && current?.variants[0]?.artifacts[0]?.id !== image.id)
        fail("Supply the finding again to update or remove its highlight for the new screenshot.");
    }
    if (next.suggestion?.choices.some((id) => !variants.has(id)))
      fail("Unknown suggested variant.");
    if (current) {
      const normalize = (item: Item) => ({ ...item, parent: null, revision: 0, publishedAt: 0 });
      if (
        !coordinator &&
        current.producer !== actor.author &&
        !same({ ...normalize(current), variants: [] }, { ...normalize(next), variants: [] })
      )
        forbid();
      if (same(normalize(current), normalize(next))) return current;
    }
    this.sql.run("INSERT INTO revisions VALUES(?,?,?)", [
      next.id,
      next.revision,
      JSON.stringify(next),
    ]);
    this.event();
    return next;
  }

  private load(actor: Principal, key: string) {
    const row = this.sql
      .query<DraftRow, [string, string]>(
        "SELECT body,previous FROM drafts WHERE author=? AND target=?",
      )
      .get(actor.author, key);
    return {
      draft: row ? (JSON.parse(row.body) as Draft) : undefined,
      previous: row?.previous ? (JSON.parse(row.previous) as Previous) : undefined,
    };
  }
  private save(actor: Principal, input: DraftRef & Feedback): Draft {
    ensureScope(actor, input.itemId);
    const item = this.readItem(input.itemId, input.revision);
    if (!item) missing("Revision");
    if (
      item.kind === "overview" &&
      (input.variantId ||
        input.decision ||
        input.choices ||
        input.request ||
        input.annotations?.length)
    )
      fail("An overview only accepts general notes.");
    checkAnnotations(item, input);
    const exists = (id: string) =>
      item.variants.some((v) => v.id === id && (!v.status || v.status === "ready"));
    if (
      (input.variantId && !exists(input.variantId)) ||
      (input.request?.variantId && !exists(input.request.variantId))
    )
      fail("Unknown or unavailable variant.");
    if (input.variantId && input.request?.variantId && input.variantId !== input.request.variantId)
      fail("The request must refer to the current variant.");
    if (input.decision === "choose") {
      if (item.kind !== "concept" || !input.choices?.length || !input.choices.every(exists))
        fail("Choose available concept variants.");
      unique(input.choices);
    } else if (input.choices?.length) fail("Choices require a choose decision.");
    if (input.decision === "approve" && item.kind === "concept")
      fail("Choose a direction for a concept.");
    if (
      input.decision === "approve" &&
      item.variants.length &&
      !item.variants.some((v) => exists(v.id) && (item.kind === "finding" || v.role !== "before"))
    )
      fail("Wait for the proposed evidence before approving.");
    const key = target(input),
      stored = this.load(actor, key),
      current = stored.draft;
    authorizeDecision(actor, input, current, stored.previous?.entry);
    const { choices, note, annotations, ...rest } = input;
    const next: Draft = {
      ...rest,
      ...(choices?.length ? { choices } : {}),
      // Even whitespace can separate inline annotations.
      ...(note && (note.trim() || annotations?.length) ? { note } : {}),
      ...(annotations?.length ? { annotations } : {}),
      author: actor.author,
      updatedAt: Date.now(),
      version: input.version + 1,
      dirty: false,
    };
    if ((current?.version ?? 0) !== input.version)
      conflict("Draft changed in another session.", { current: current ?? null });
    next.dirty = changed(next, stored.previous?.entry).length > 0;
    this.sql.run(
      "INSERT INTO drafts(author,target,body) VALUES(?,?,?) ON CONFLICT(author,target) DO UPDATE SET body=excluded.body",
      [actor.author, key, JSON.stringify(next)],
    );
    this.event(actor.author);
    return next;
  }
  private submit(actor: Principal, retryKey: string, refs: DraftRef[]): Submission {
    unique(refs.map(target));
    for (const ref of refs) ensureScope(actor, ref.itemId);
    const payload = JSON.stringify(refs);
    const retry = this.sql
      .query<ReceiptRow, [string, string]>(
        "SELECT body,payload FROM submissions WHERE author=? AND retry=?",
      )
      .get(actor.author, retryKey);
    if (retry) {
      if (retry.payload !== payload)
        conflict("Retry key is already associated with another submission.");
      return this.visible(actor, retry)!;
    }
    const conflicts: DraftRef[] = [],
      entries: Entry[] = [];
    for (const ref of refs) {
      const { draft, previous } = this.load(actor, target(ref));
      if (!draft || !draft.dirty || ref.version !== draft.version) {
        conflicts.push(ref);
        continue;
      }
      authorizeDecision(actor, draft, previous?.entry);
      const entry: Entry = { ...draft, dirty: false, changed: changed(draft, previous?.entry) };
      if (previous) entry.previousSubmissionId = previous.id;
      if (draft.request) entry.requestId = randomUUID();
      if (draft.note || draft.annotations)
        entry.noteOrigin =
          entry.changed.includes("note") || entry.changed.includes("annotations")
            ? { revision: draft.revision, version: draft.version }
            : previous?.entry.noteOrigin;
      entries.push(entry);
    }
    if (conflicts.length) conflict("Review changed entries before resubmitting.", { conflicts });
    const id = randomUUID(),
      cursor = this.event(),
      body: Submission = {
        id,
        author: actor.author,
        retryKey,
        submittedAt: Date.now(),
        entries,
        cursor,
        acknowledgedBy: [],
      };
    this.sql.run("INSERT INTO submissions VALUES(?,?,?,?,?,?)", [
      id,
      actor.author,
      retryKey,
      payload,
      cursor,
      JSON.stringify(body),
    ]);
    for (const entry of entries) {
      const draft: Draft = {
        author: entry.author,
        itemId: entry.itemId,
        revision: entry.revision,
        variantId: entry.variantId,
        decision: entry.decision,
        note: entry.note,
        annotations: entry.annotations,
        choices: entry.choices,
        dirty: false,
        updatedAt: entry.updatedAt,
        // Clearing a one-shot request invalidates stale drafts in other tabs.
        version: entry.version + (entry.request ? 1 : 0),
      };
      this.sql.run("UPDATE drafts SET body=?,previous=? WHERE author=? AND target=?", [
        JSON.stringify(draft),
        JSON.stringify({ id, entry }),
        actor.author,
        target(entry),
      ]);
    }
    return body;
  }

  private visible(actor: Principal, row: ReceiptRow): Submission | undefined {
    const submission = JSON.parse(row.body) as Submission;
    const own = actor.roles.includes("feedback") && submission.author === actor.author;
    if (!own && !publisher(actor)) return;
    submission.entries = submission.entries.filter((entry) => {
      if (!allowed(actor, entry.itemId)) return false;
      if (own || actor.roles.includes("coordinate")) return true;
      const item = this.readItem(entry.itemId, entry.revision);
      if (!item) return false;
      if (entry.variantId)
        return item.variants.some((v) => v.producer === actor.author && v.id === entry.variantId);
      const contributes =
        item.producer === actor.author || item.variants.some((v) => v.producer === actor.author);
      if (!contributes) return false;
      // An item-wide submission can also contain a request for one producer.
      // Keep that instruction off the other producers' queues.
      const requested = entry.request?.variantId;
      if (
        requested &&
        !item.variants.some((v) => v.id === requested && v.producer === actor.author)
      ) {
        delete entry.request;
        delete entry.requestId;
        entry.changed = entry.changed.filter((key) => key !== "request");
        if (!entry.changed.length) return false;
      }
      return true;
    });
    if (!submission.entries.length) return;
    submission.acknowledgedBy = this.sql
      .query<{ author: string }, [string]>("SELECT author FROM acknowledgements WHERE submission=?")
      .all(submission.id)
      .map((a) => a.author);
    return submission;
  }
  private page(actor: Principal, since: number, limit = Infinity): FeedbackPage {
    const submissions: Submission[] = [];
    for (const row of this.sql
      .query<ReceiptRow, [number]>(
        "SELECT body,payload FROM submissions WHERE cursor>? ORDER BY cursor",
      )
      .iterate(since)) {
      const submission = this.visible(actor, row);
      if (submission) submissions.push(submission);
      if (submissions.length >= limit) return { submissions, cursor: submissions.at(-1)!.cursor };
    }
    return { submissions, cursor: Math.max(since, this.position(actor)) };
  }
}
