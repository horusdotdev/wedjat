import type {
  Command,
  Decision,
  Draft,
  DraftRef,
  Failure,
  Feedback,
  Item,
  Result,
  Scope,
  Snapshot,
  Submission,
  Target,
} from "../contracts";

export type Execute = <
  C extends Extract<Command, { op: "snapshot" | "history" | "saveDraft" | "submit" }>,
>(
  command: C,
) => Promise<Result<C>>;
export type Reply = DraftRef & Feedback;
type Batch = { retryKey: string; entries: Reply[] };
export type Pending = {
  draft: Reply;
  error?: string;
  conflict?: Draft | null;
  manualRetry?: boolean;
};
type SavedState = { edits: [string, Pending][]; batch?: Batch };
type Status = "Saving…" | "Save failed" | "Conflict" | "Saved" | "Sent" | "";
export const targetKey = (target: Target) =>
  JSON.stringify([target.itemId, target.revision, target.variantId ?? null]);
export const itemKey = (item: Item) => targetKey({ itemId: item.id, revision: item.revision });
export const dimensions = [
  "theme",
  "locale",
  "device",
  "orientation",
  "state",
  "sheet",
  "scenario",
] as const;
export const viewport = (scope: Scope) =>
  scope.width && scope.height ? `${scope.width} × ${scope.height}` : "";
export const context = (item: Item) =>
  [
    viewport(item.scope),
    item.scope.device,
    item.scope.orientation,
    item.scope.locale,
    item.scope.theme,
    item.scope.sheet,
    item.scope.state,
    item.scope.scenario,
    `r${item.revision}`,
  ]
    .filter(Boolean)
    .join(" · ");
const labels: Record<Decision, string> = {
  approve: "Approved",
  discard: "Discarded",
  choose: "Chosen",
  defer: "Deferred",
};
export function decisionLabels(item: Item, fix: boolean) {
  if (fix)
    return {
      approve: "Approve fix",
      discard: "Reject fix",
      approved: "Fix approved",
      discarded: "Fix rejected",
    };
  if (item.kind === "finding") {
    return item.finding?.severity === "keep"
      ? { approve: "Keep", discard: "Dismiss", approved: "Kept", discarded: "Dismissed" }
      : {
          approve: "Address issue",
          discard: "Dismiss",
          approved: "Issue accepted",
          discarded: "Dismissed",
        };
  }
  return { approve: "Approve", discard: "Discard", approved: "Approved", discarded: "Discarded" };
}
export function describe(d: Feedback, item?: Item) {
  const choices = d.choices
    ?.map((choice) => item?.variants.find((v) => v.id === choice)?.title ?? choice)
    .join(" + ");
  if (d.decision === "choose" && choices) return choices;
  if (item?.kind === "finding" && (d.decision === "approve" || d.decision === "discard")) {
    const text = decisionLabels(item, false);
    return d.decision === "approve" ? text.approved : text.discarded;
  }
  if (item?.kind === "change" && item.sourceId) {
    if (d.decision === "approve") return "Change approved";
    if (d.decision === "discard") return "Change rejected";
  }
  if (d.decision) return labels[d.decision];
  if (d.request) return "Variants requested";
  return d.note?.trim() || d.annotations?.length ? "Note added" : "";
}
export function ready(item: Item, id: string) {
  return item.variants.some(
    (v) => v.id === id && (!v.status || v.status === "ready") && v.artifacts.length > 0,
  );
}
export const reference = ({ itemId, revision, variantId, version }: DraftRef): DraftRef => ({
  itemId,
  revision,
  ...(variantId ? { variantId } : {}),
  version,
});
const clean = ({ decision, choices, note, annotations, request }: Feedback): Feedback => ({
  ...(decision ? { decision } : {}),
  ...(choices?.length && decision === "choose" ? { choices } : {}),
  ...(note ? { note } : {}),
  ...(annotations?.length ? { annotations } : {}),
  ...(request ? { request } : {}),
});
// The server may return object keys in schema order. Only array order matters.
function feedbackKey(feedback: Feedback) {
  const { annotations, request, ...fields } = clean(feedback);
  return JSON.stringify([
    fields,
    annotations?.map((a) => [
      a.id,
      a.variantId,
      a.assetId,
      a.x,
      a.y,
      a.width,
      a.height,
      a.text,
      a.offset,
      a.screen,
      a.theme,
    ]),
    request && [request.text, request.count, request.variantId],
  ]);
}
export const sameFeedback = (a: Feedback, b: Feedback) => feedbackKey(a) === feedbackKey(b);
// The owner drops whitespace-only notes once their last inline mark is removed.
function matchesSave(saved: Draft, local: Feedback) {
  return sameFeedback(
    saved,
    local.note?.trim() || local.annotations?.length ? local : { ...local, note: undefined },
  );
}
export const humanError = (reason: unknown) =>
  reason && typeof reason === "object" && "message" in reason
    ? String(reason.message)
    : "Connection interrupted.";
const revoked = (reason: unknown) => (reason as Failure)?.status === 401;
function uuid() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

const finalDecision = (draft: Feedback) => !!draft.decision && draft.decision !== "defer";

// Match the owner's decision checks. Clearing or deferring can withdraw a final
// decision, even when the current draft no longer contains that decision.
function writeAccess({ principal, items, drafts, submissions }: Snapshot) {
  if (!principal.roles.includes("feedback")) return () => false;
  const allowed = principal.itemIds && new Set(principal.itemIds);
  const visible = new Set(items.map((item) => item.id).filter((id) => !allowed || allowed.has(id)));
  if (principal.roles.includes("decide")) return (draft: Reply) => visible.has(draft.itemId);

  const latest = new Map<string, Draft>();
  for (const submission of submissions) {
    if (submission.author !== principal.author) continue;
    for (const entry of submission.entries) {
      const key = targetKey(entry);
      if (entry.version > (latest.get(key)?.version ?? 0)) latest.set(key, entry);
    }
  }
  const locked = new Set<string>();
  for (const draft of drafts) {
    if (draft.author === principal.author && finalDecision(draft)) locked.add(targetKey(draft));
  }
  for (const [key, entry] of latest) if (finalDecision(entry)) locked.add(key);
  return (draft: Reply) =>
    visible.has(draft.itemId) && !finalDecision(draft) && !locked.has(targetKey(draft));
}

// Use the fixed grant scope. Publishing new items must not change the journal.
function journalKey({ review, principal }: Snapshot) {
  const ids = principal.itemIds && [...new Set(principal.itemIds)].sort();
  return (
    "wedjat:pending:" +
    JSON.stringify([
      review.id,
      principal.author,
      principal.roles.includes("feedback"),
      principal.roles.includes("decide"),
      ids,
    ])
  );
}

// A single tab owns its unacknowledged edits. Storage access can be denied on
// private or forwarded routes, in which case recovery still works from the owner.
export class Journal {
  private readonly key: string;
  private migrating?: string;
  private readonly protectedEdits = new Map<string, Pending>();
  private blocked = false;
  available = true;
  constructor(private readonly snapshot: Snapshot) {
    this.key = journalKey(snapshot);
  }
  matches(snapshot: Snapshot) {
    return this.key === journalKey(snapshot);
  }
  load(canWrite = writeAccess(this.snapshot)): SavedState {
    const { review, principal } = this.snapshot;
    if (!principal.roles.includes("feedback")) return { edits: [] };
    try {
      const legacy = "wedjat:pending:" + JSON.stringify([review.id, principal.author]);
      const scoped = sessionStorage.getItem(this.key);
      const raw = scoped ?? sessionStorage.getItem(legacy);
      if (raw) {
        const { edits, batch }: SavedState = JSON.parse(raw);
        // Never trim a retry payload or migrate a partially accessible legacy journal.
        if (
          Array.isArray(edits) &&
          edits.every(
            ([key, p]) =>
              key === targetKey(p.draft) && (!p.conflict || targetKey(p.conflict) === key),
          ) &&
          (!batch || (batch.entries.length > 0 && batch.entries.every(canWrite)))
        ) {
          const active: SavedState["edits"] = [];
          for (const [key, p] of edits) {
            if (canWrite(p.draft)) active.push([key, p]);
            else if (!scoped) return { edits: [] };
            // A decision made while offline can protect just one of several notes.
            else this.protectedEdits.set(key, p);
          }
          if (!scoped) this.migrating = legacy;
          return { edits: active, batch };
        }
        if (scoped) this.blocked = true;
      }
    } catch {
      this.blocked = true;
    }
    this.available = !this.blocked;
    return { edits: [] };
  }
  store(state: SavedState) {
    if (this.blocked || !this.snapshot.principal.roles.includes("feedback")) return;
    try {
      if (this.protectedEdits.size) {
        for (const [key] of state.edits) this.protectedEdits.delete(key);
        state = { ...state, edits: [...this.protectedEdits, ...state.edits] };
      }
      if (!state.batch && !state.edits.length) sessionStorage.removeItem(this.key);
      else sessionStorage.setItem(this.key, JSON.stringify(state));
      if (this.migrating) {
        sessionStorage.removeItem(this.migrating);
        this.migrating = undefined;
      }
      this.available = true;
    } catch {
      this.available = false;
    }
  }
}

// The server is authoritative for versions, dirty flags and receipts. Keep one
// writer per target. Awaiting a slow acknowledgement never locks another item.
export class Review {
  snapshot: Snapshot;
  private readonly sources = new Map<string, Item>();
  private readonly fixes = new Map<string, Item[]>();
  private canWrite: (draft: Reply) => boolean;
  readonly drafts = new Map<string, Draft>();
  readonly pending = new Map<string, Pending>();
  private readonly writing = new Map<string, Promise<void>>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private epoch = 0;
  private fetching = false;
  private missed = false;
  private sent = new Map<string, number>();
  private requests = new Set<string>();
  readonly changedEntries = new Set<string>();
  readonly journal: Journal;
  batch?: Batch;
  offline = false;
  revoked = false;
  sending = false;
  submitError = "";
  constructor(
    snapshot: Snapshot,
    readonly execute: Execute,
    journal?: Journal,
  ) {
    this.snapshot = snapshot;
    this.canWrite = writeAccess(snapshot);
    this.journal = journal?.matches(snapshot) ? journal : new Journal(snapshot);
    const saved = this.journal.load(this.canWrite);
    this.batch = saved.batch;
    for (const [key, p] of saved.edits) this.pending.set(key, p);
    this.accept(snapshot);
  }
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  revision = () => this.epoch;
  private emit() {
    ++this.epoch;
    for (const listener of this.listeners) listener();
  }
  private persist() {
    this.journal.store({ edits: [...this.pending], batch: this.batch });
  }
  private record(draft: Draft) {
    const key = targetKey(draft);
    const previous = this.drafts.get(key);
    if (
      previous &&
      (previous.version > draft.version || (previous.version === draft.version && !previous.dirty))
    )
      return;
    this.drafts.set(key, draft);
  }
  private accept(snapshot: Snapshot) {
    if (snapshot.cursor < this.snapshot.cursor) return;
    if (snapshot !== this.snapshot) this.canWrite = writeAccess(snapshot);
    this.snapshot = snapshot;
    this.indexFindings(snapshot.items);
    for (const draft of snapshot.drafts) this.record(draft);
    for (const submission of snapshot.submissions) {
      if (submission.author !== snapshot.principal.author) continue;
      this.markSent(submission);
      if (submission.retryKey === this.batch?.retryKey) {
        this.batch = undefined;
        this.submitError = "";
      }
    }
    for (const [key, p] of this.pending) {
      const remote = this.drafts.get(key);
      if (!remote || this.writing.has(key) || remote.version <= p.draft.version) continue;
      if (matchesSave(remote, p.draft)) this.pending.delete(key);
      else p.conflict = remote;
    }
    this.offline = false;
    this.persist();
    this.emit();
  }
  // Only join items from this grant's snapshot. A change targets an ID, not
  // a revision, so a newer finding must remain actionable in its own right.
  private indexFindings(items: Item[]) {
    this.sources.clear();
    this.fixes.clear();
    const findings = new Map(items.filter((i) => i.kind === "finding").map((i) => [i.id, i]));
    for (const change of items) {
      if (change.kind !== "change" || !change.sourceId) continue;
      const source = findings.get(change.sourceId);
      if (!source || (source.revision > 1 && source.publishedAt >= change.publishedAt)) continue;
      this.sources.set(change.id, source);
      const linked = this.fixes.get(source.id) ?? [];
      linked.push(change);
      this.fixes.set(source.id, linked);
    }
  }
  sourceFinding(item: Item) {
    const source = this.sources.get(item.id);
    if (
      source &&
      source.id === item.sourceId &&
      (source.revision === 1 || source.publishedAt < item.publishedAt)
    )
      return source;
  }
  // Keep the original target editable until existing work there is resolved.
  // Never copy, merge or resubmit feedback under a different item ID.
  screenTarget(item: Item): Item {
    const changes = this.fixes.get(item.id);
    if (!changes || this.sources.get(changes[0].id)?.revision !== item.revision) return item;
    const key = itemKey(item);
    const draft = this.drafts.get(key);
    if (
      this.pending.has(key) ||
      (draft && this.unsent(draft)) ||
      this.batch?.entries.some((entry) => targetKey(entry) === key)
    )
      return item;
    return (
      changes.find((change) => !this.reply(change).decision && !this.requested(change)) ??
      changes[0]
    );
  }
  screenTitle(item: Item) {
    const source = this.sourceFinding(item);
    return source && this.fixes.get(source.id)?.length === 1 && this.screenTarget(source) !== source
      ? source.title
      : item.title;
  }
  // An existing triage draft can predate the proposed change. Ask the
  // reviewer to check both decisions before sending them together.
  conflictingFix(entries: Reply[]) {
    if (this.batch || !this.sources.size) return;
    const dismissed = new Set(entries.filter((d) => d.decision === "discard").map(targetKey));
    if (!dismissed.size) return;
    for (const entry of entries) {
      if (entry.decision !== "approve" || entry.variantId) continue;
      const source = this.sources.get(entry.itemId);
      if (
        source &&
        dismissed.has(itemKey(source)) &&
        this.fixes
          .get(source.id)
          ?.some((change) => change.id === entry.itemId && change.revision === entry.revision)
      )
        return source;
    }
  }
  private markSent(receipt: Submission) {
    for (const entry of receipt.entries) {
      const key = targetKey(entry);
      if (entry.request) this.requests.add(key);
      this.sent.set(key, Math.max(entry.version, this.sent.get(key) ?? 0));
      // The owner consumes each variant request once and advances that draft.
      // An immediate edit before the next snapshot must not reissue the request.
      const current = this.drafts.get(key);
      if (current?.version === entry.version && current.dirty) {
        const sent = { ...current, dirty: false, version: entry.version + (entry.request ? 1 : 0) };
        delete sent.request;
        this.drafts.set(key, sent);
      }
    }
  }
  refresh = async () => {
    if (this.revoked) return;
    if (this.fetching) {
      this.missed = true;
      return;
    }
    this.fetching = true;
    try {
      const snapshot = await this.execute({ op: "snapshot" });
      if (!this.journal.matches(snapshot)) {
        this.revoked = true;
        this.emit();
        return;
      }
      this.accept(snapshot);
      this.retry();
    } catch (reason) {
      if (revoked(reason) || (reason as Failure)?.status === 403) this.revoked = true;
      this.offline = true;
      this.emit();
    } finally {
      this.fetching = false;
      if (this.missed) {
        this.missed = false;
        void this.refresh();
      }
    }
  };
  retry() {
    for (const [key, p] of this.pending) {
      if (
        !p.manualRetry &&
        p.conflict === undefined &&
        !this.writing.has(key) &&
        !this.timers.has(key)
      )
        void this.flush(key);
    }
  }
  reply(item: Item): Reply {
    const key = itemKey(item);
    return (
      this.pending.get(key)?.draft ??
      this.drafts.get(key) ?? { itemId: item.id, revision: item.revision, version: 0 }
    );
  }
  canEdit(item: Item): boolean {
    return this.canWrite(this.reply(item));
  }
  requested(item: Item) {
    return this.requests.has(itemKey(item));
  }
  status(key: string): Status {
    const p = this.pending.get(key);
    if (p) return p.conflict !== undefined ? "Conflict" : p.error ? "Save failed" : "Saving…";
    const d = this.drafts.get(key);
    return !d ? "" : this.unsent(d) || !this.sent.has(key) ? "Saved" : "Sent";
  }
  private unsent(d: Draft) {
    return d.dirty && d.version > (this.sent.get(targetKey(d)) ?? 0);
  }
  get sendable() {
    return [...this.drafts.values()].filter(
      (d) => this.unsent(d) && this.canWrite(d) && !this.pending.has(targetKey(d)),
    );
  }
  private get saving() {
    return [...this.pending.values()].filter(
      (p) => !p.error && p.conflict === undefined && this.canWrite(p.draft),
    );
  }
  get feedbackCount() {
    return this.batch?.entries.length ?? this.sendable.length + this.saving.length;
  }
  // An unacknowledged delivery is immutable. A newer local edit can leave its
  // old version valid on the owner until we save or resolve it.
  get deliveryChanged() {
    return (
      this.batch?.entries.some((entry) => {
        const key = targetKey(entry);
        const local = this.pending.get(key);
        return (
          (this.drafts.get(key)?.version ?? 0) > entry.version ||
          (local &&
            (local.conflict !== undefined ||
              local.draft.version !== entry.version ||
              !sameFeedback(local.draft, entry)))
        );
      }) ?? false
    );
  }
  get sendAllBlocked() {
    if (this.batch) return false;
    return [...this.pending.values()].some((p) => p.error && p.conflict === undefined);
  }
  // Freeze the scope at the time of the press. Wait for older writes on the
  // same targets, but never silently add edits made while we were waiting.
  async prepareFeedback(): Promise<Reply[] | undefined> {
    if (this.sending || this.revoked) return;
    this.submitError = "";
    this.changedEntries.clear();
    if (this.batch) return this.batch.entries;
    const entries = this.sendable;
    const saving = this.saving;
    if (!saving.length) return entries;
    this.sending = true;
    this.emit();
    try {
      await Promise.all(
        saving.map(async (edit) => {
          const key = targetKey(edit.draft);
          const writing = this.writing.get(key);
          if (writing) await writing;
          if (this.pending.get(key) === edit && !edit.error) await this.flush(key);
        }),
      );
      for (const edit of saving) {
        const key = targetKey(edit.draft);
        const saved = this.drafts.get(key);
        if (this.pending.has(key) || !saved || !matchesSave(saved, edit.draft)) {
          this.submitError =
            "Feedback changed or could not be saved. Review your drafts before sending.";
          return;
        }
        if (this.unsent(saved)) entries.push(saved);
      }
      return entries;
    } finally {
      this.sending = false;
      this.emit();
    }
  }
  edit(item: Item, fields: Feedback, noteBase?: Pick<Feedback, "note" | "annotations">) {
    const key = itemKey(item),
      prior = this.reply(item);
    // Text and its inline positions form one edit. Other changes carry both forward.
    const updated = { ...prior, ...fields };
    if ("note" in fields) updated.annotations = fields.annotations;
    const draft = { ...reference(prior), ...clean(updated) };
    if (!this.canWrite(draft) || sameFeedback(prior, draft)) return;
    // The IME may have started before a refresh. Compare only what the
    // editor saw, so an unrelated decision or version bump is harmless.
    const pending = this.pending.get(key);
    let conflict = pending?.conflict;
    if (noteBase && !sameFeedback(noteBase, { note: prior.note, annotations: prior.annotations }))
      conflict = this.drafts.get(key) ?? null;
    // Keep the failure visible while typing. Retry (or reconnect) will save
    // the latest edit, without briefly making the old version sendable.
    const error = pending?.error;
    this.pending.set(key, { draft, conflict, error, manualRetry: pending?.manualRetry });
    this.persist();
    if (conflict === undefined && !error)
      this.schedule(key, "note" in fields || "annotations" in fields ? 200 : 0);
    this.emit();
  }
  private schedule(key: string, delay: number) {
    clearTimeout(this.timers.get(key));
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        void this.flush(key);
      }, delay),
    );
  }
  async flush(key: string) {
    const writing = this.writing.get(key);
    if (writing) return writing;
    const pending = this.pending.get(key);
    if (!pending || pending.conflict !== undefined || this.revoked || !this.canWrite(pending.draft))
      return;
    const save = this.write(key, pending);
    this.writing.set(key, save);
    try {
      await save;
    } finally {
      this.writing.delete(key);
      this.persist();
      this.emit();
      const current = this.pending.get(key);
      if (current && !current.error && current.conflict === undefined && !this.timers.has(key))
        this.schedule(key, 0);
    }
  }
  private async write(key: string, pending: Pending) {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    if (pending.error) {
      delete pending.error;
      this.emit();
    }
    try {
      const saved = await this.execute({ op: "saveDraft", draft: pending.draft });
      this.record(saved);
      const current = this.pending.get(key);
      if (current === pending) this.pending.delete(key);
      else if (current) current.draft = { ...current.draft, version: saved.version };
    } catch (reason) {
      const current = this.pending.get(key);
      const error = reason as Failure;
      if (revoked(error)) this.revoked = true;
      if (!current) return;
      if (error.status === 409 || error.code === "conflict") {
        const remote = (error.details as { current?: Draft })?.current ?? null;
        if (remote) this.record(remote);
        if (remote && matchesSave(remote, current.draft)) this.pending.delete(key);
        else if (remote && matchesSave(remote, pending.draft) && current !== pending)
          current.draft = { ...current.draft, version: remote.version };
        else current.conflict = remote;
      } else {
        current.error = humanError(reason);
        // A forbidden write does not invalidate the session. Keep the edit for
        // export or explicit retry without replaying it on every refresh.
        if (error.status === 403) current.manualRetry = true;
      }
    }
  }
  resolve(key: string, local: boolean) {
    const p = this.pending.get(key);
    if (p?.conflict === undefined) return;
    if (local) {
      this.pending.set(key, { draft: { ...p.draft, version: p.conflict?.version ?? 0 } });
      this.schedule(key, 0);
    } else this.pending.delete(key);
    this.persist();
    this.emit();
  }
  stale(d: Reply) {
    const key = targetKey(d),
      saved = this.drafts.get(key);
    return (
      this.pending.has(key) ||
      this.changedEntries.has(key) ||
      !saved ||
      !this.unsent(saved) ||
      saved.version !== d.version
    );
  }
  async submit(entries: Reply[]): Promise<Submission | undefined> {
    if (this.sending || this.revoked) return;
    const selected = this.batch?.entries ?? entries;
    if (
      !selected.length ||
      !selected.every(this.canWrite) ||
      (!this.batch && entries.some((d) => this.stale(d)))
    ) {
      this.submitError = "Your selection changed. Close this sheet and review the latest drafts.";
      this.emit();
      return;
    }
    this.sending = true;
    this.submitError = "";
    const batch = this.batch ?? { retryKey: uuid(), entries };
    this.batch = batch;
    this.persist();
    this.emit();
    try {
      if (this.deliveryChanged) {
        // Check for a lost receipt without dispatching a superseded draft.
        // Only retire the key if the owner has advanced past that version.
        await this.refresh();
        const receipt = this.snapshot.submissions.find(
          (s) => s.author === this.snapshot.principal.author && s.retryKey === batch.retryKey,
        );
        if (receipt) return receipt;
        if (
          batch.entries.some((d) =>
            this.snapshot.drafts.some(
              (remote) => targetKey(remote) === targetKey(d) && remote.version > d.version,
            ),
          )
        ) {
          this.batch = undefined;
          this.submitError = "Drafts changed. Close and review the updated drafts.";
        } else {
          this.submitError = "Receipt unavailable. Save or resolve the newer edit before retrying.";
        }
        return;
      }
      const receipt = await this.execute({
        op: "submit",
        retryKey: batch.retryKey,
        entries: batch.entries.map(reference),
      });
      this.markSent(receipt);
      this.batch = undefined;
      if (!this.snapshot.submissions.some((s) => s.id === receipt.id)) {
        this.snapshot = { ...this.snapshot, submissions: [receipt, ...this.snapshot.submissions] };
      }
      void this.refresh();
      return receipt;
    } catch (reason) {
      if (revoked(reason)) this.revoked = true;
      const status = (reason as Failure)?.status;
      if (status >= 400 && status < 500 && status !== 408) {
        this.batch = undefined;
        const conflicts = ((reason as Failure).details as { conflicts?: DraftRef[] })?.conflicts;
        for (const entry of conflicts ?? []) this.changedEntries.add(targetKey(entry));
        this.submitError = conflicts?.length
          ? "The marked drafts changed. Uncheck them to send the rest, or reopen to review the updates."
          : humanError(reason) + " Close and review the updated drafts.";
      } else this.submitError = "Receipt unavailable. Retry this batch to check delivery.";
      void this.refresh();
    } finally {
      this.sending = false;
      this.persist();
      this.emit();
    }
  }
}
