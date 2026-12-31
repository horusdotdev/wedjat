import { useEffect, useState } from "react";
import { AlertCircle, Check, ChevronRight, Clock3, Download, RefreshCw, X } from "lucide-react";
import type { Feedback, Item, Submission, Variant } from "../contracts";
import { assetUrl } from "../fate/browser";
import {
  context,
  describe,
  humanError,
  itemKey,
  ready,
  sameFeedback,
  targetKey,
  type Reply,
  type Review,
} from "./review";
import { Press, Sheet } from "./controls";
import { isOpen } from "./queue";
import "./feedback.css";

type DialogProps = { session: Review; close: () => void };
const date = (time: number) =>
  new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Details({ reply, item }: { reply: Feedback; item?: Item }) {
  const { note = "", annotations = [] } = reply;
  return (
    <>
      <strong>{describe(reply, item) || "Cleared"}</strong>
      {!!(note || annotations.length) && (
        <p className="preserve">
          {annotations.map((mark, i) => {
            const variant = item?.variants.find((v) => v.id === mark.variantId);
            const label = [variant?.title ?? mark.variantId, mark.screen, mark.theme]
              .filter(Boolean)
              .join(" · ");
            return (
              <span key={mark.id}>
                {note.slice(annotations[i - 1]?.offset ?? 0, mark.offset)}
                <span className="comment-summary">
                  <b>{i + 1}</b> {mark.text} <small>({label})</small>
                </span>
              </span>
            );
          })}
          {note.slice(annotations.at(-1)?.offset ?? 0)}
        </p>
      )}
      {reply.request && (
        <p className="preserve">
          Request {reply.request.count} {reply.request.count === 1 ? "variant" : "variants"}
          {reply.request.variantId
            ? " of " +
              (item?.variants.find((v) => v.id === reply.request?.variantId)?.title ??
                reply.request.variantId)
            : ""}
          {reply.request.text ? " · " + reply.request.text : ""}
        </p>
      )}
    </>
  );
}
export function Shortcuts({ close }: { close: () => void }) {
  const shortcuts: [string, string[], string?][] = [
    ["Focus the note", ["N"]],
    ["Leave the note editor", ["Esc"]],
    [
      "Send all drafts",
      ["⌘", "Enter", "or", "Ctrl", "Enter"],
      "From the main note or review page, this sends all drafts immediately. It won’t send from other text fields or dialogs.",
    ],
    [
      "Previous or next item",
      ["←", "→"],
      "Click a blank part of the page first. Item arrows only work when no button or field has focus.",
    ],
    ["Try the prototype", ["T"]],
    ["Zoom in, out or fit", ["+", "−", "0"]],
    ["Pan when zoomed", ["Arrows"]],
    ["Select Comment on live prototypes", ["C"]],
    ["Toggle the draw cursor on stills", ["C"]],
    ["Place a pin", ["P"]],
    ["Outline an area", ["A"]],
    ["Adjust the mark from a comment", ["Shift", "Tab"]],
    ["Select an area corner", ["Tab"]],
    ["Move or resize the mark", ["Arrows"]],
    ["Reopen a comment", ["1–9"]],
    ["Approve or discard", ["Y", "X"]],
    ["Request variants", ["V"]],
    ["Close or return to Comment", ["Esc"]],
    ["Show shortcuts", ["?"]],
  ];
  return (
    <Sheet title="Keyboard shortcuts" close={close}>
      <dl className="shortcuts">
        {shortcuts.map(([label, keys, hint]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {keys.map((key, index) =>
                key === "or" ? <span key={index}>or</span> : <kbd key={index}>{key}</kbd>,
              )}
            </dd>
            {hint && <dd className="muted">{hint}</dd>}
          </div>
        ))}
      </dl>
      <p className="muted">
        Shortcuts depend on the screen and your access. Letter shortcuts pause while typing. In Try
        mode, press C to return to Comment.
      </p>
    </Sheet>
  );
}
const itemName = (item: Item) => [item.section, item.title].filter(Boolean).join(" · ");

function useEntryInfo(session: Review, draft: Reply) {
  const { itemId, revision, variantId } = draft;
  const current = session.snapshot.items.find((i) => i.id === itemId);
  const earlier = !!current && current.revision > revision;
  const [past, setPast] = useState<Item>();
  useEffect(() => {
    if (!earlier) return;
    let active = true;
    session.execute({ op: "history", itemId }).then(
      (items) => {
        if (active) setPast(items.find((i) => i.revision === revision));
      },
      () => {}, // The stable item ID and revision still identify an offline entry.
    );
    return () => {
      active = false;
    };
  }, [session, earlier, itemId, revision]);
  const item = earlier
    ? past?.id === itemId && past.revision === revision
      ? past
      : undefined
    : current;
  const name = item ? itemName(item) : itemId;
  const scope = item ? context(item) : "r" + revision;
  const duplicate =
    item &&
    session.snapshot.items.some(
      (i) => i.id !== itemId && itemName(i) === name && context(i) === scope,
    );
  const detail = [
    item?.kind === "overview" && "General feedback",
    scope,
    variantId,
    (duplicate || (item && earlier)) && itemId,
    earlier && "Earlier revision",
  ]
    .filter(Boolean)
    .join(" · ");
  return { item, name, detail };
}

export function SaveNotice({
  session,
  current,
  recover,
}: {
  session: Review;
  current: string;
  recover: () => void;
}) {
  const failures = [...session.pending].filter(([, p]) => p.error || p.conflict !== undefined);
  const failed = failures.find(([key]) => key === current) ?? failures[0];
  const [last, setLast] = useState<Reply>();
  const edit = failed?.[1];
  const retryable = edit && edit.conflict === undefined ? edit.draft : undefined;
  const pending = last && session.pending.has(targetKey(last));
  useEffect(() => {
    if (retryable) setLast(retryable);
    else if (edit) setLast(undefined);
    else if (last && !pending) {
      const timer = setTimeout(() => setLast(undefined), 4200);
      return () => clearTimeout(timer);
    }
  }, [retryable, edit, last, pending]);
  const draft = edit?.draft ?? last;
  if (!draft) return null;
  const key = targetKey(draft);
  const status = session.status(key);
  const saved = status === "Saved";
  if (!edit && !saved && status !== "Saving…") return null;
  const item = session.snapshot.items.find((i) => itemKey(i) === key);
  const name = item
    ? [item.title, item.section].filter(Boolean).join(" · ")
    : draft.itemId + " · r" + draft.revision;
  const conflict = status === "Conflict";
  const label = saved
    ? "Draft saved"
    : conflict
      ? "Resolve conflict"
      : edit
        ? "Needs saving"
        : "Saving…";
  return (
    <div className="save-notice" data-saved={saved} role="status">
      {saved ? <Check /> : <AlertCircle />}
      <div>
        <strong>
          {label}
          {failures.length > 1 && ` (${failures.length})`}
        </strong>
        <small title={name}>
          {saved ? "Still private · " : ""}
          {name}
        </small>
      </div>
      {edit &&
        (conflict || (item && !session.canEdit(item)) ? (
          <Press onPress={recover}>Review</Press>
        ) : (
          <Press key={key} onPress={() => void session.flush(key)}>
            <RefreshCw />
            Retry
          </Press>
        ))}
    </div>
  );
}

export function Receipt({
  session,
  receipt,
  open,
}: {
  session: Review;
  receipt: Submission;
  open: () => void;
}) {
  const { name, detail } = useEntryInfo(session, receipt.entries[0]);
  return (
    <>
      <span className="receipt-copy">
        Sent {receipt.entries.length} · {new Date(receipt.submittedAt).toLocaleTimeString()}
        <small>
          {name} · {detail}
          {receipt.entries.length > 1 && ` + ${receipt.entries.length - 1} more`}
        </small>
      </span>
      <Press onPress={open}>View receipt</Press>
    </>
  );
}

function Entry({
  session,
  draft,
  include,
}: {
  session: Review;
  draft: Reply;
  include?: { checked: boolean; change: (checked: boolean) => void };
}) {
  const { item, name, detail } = useEntryInfo(session, draft);
  return (
    <>
      {include && (
        <input
          type="checkbox"
          aria-label={`Include ${name} · ${detail} · ${describe(draft, item) || "Cleared"}`}
          checked={include.checked}
          disabled={!!session.batch}
          onChange={(event) => include.change(event.target.checked)}
        />
      )}
      <div className="stack">
        <b>{name}</b>
        <small>{detail}</small>
        <Details reply={draft} item={item} />
      </div>
    </>
  );
}
export function FeedbackSheet({
  session,
  close,
  sent,
  entries,
}: DialogProps & { entries: Reply[]; sent: (receipt: Submission) => void }) {
  const [selected, setSelected] = useState(() => new Set(entries.map(targetKey)));
  const batch = entries.filter((d) => selected.has(targetKey(d)));
  const conflict = session.conflictingFix(batch);
  const blocked = [...session.pending.values()];
  const stale = !session.batch && batch.some((d) => session.stale(d));
  return (
    <Sheet title="Send feedback" close={close} locked={session.sending}>
      {session.deliveryChanged ? (
        <p role="status">A newer edit exists. Retry will only check for a receipt.</p>
      ) : (
        session.batch &&
        !session.sending && <p>Waiting for a receipt. Retry the same batch to check delivery.</p>
      )}
      {blocked.length > 0 && (
        <p className="notice" role="status">
          {blocked.length} pending or conflicting {blocked.length === 1 ? "edit" : "edits"}{" "}
          excluded.
        </p>
      )}
      {conflict && (
        <p className="notice" role="alert">
          You dismissed “{conflict.title}” but approved its fix. Uncheck one decision or send both
          if you meant to do this.
        </p>
      )}
      {entries.length > 1 && !session.batch && (
        <div className="row">
          <Press
            onPress={() =>
              setSelected(
                selected.size === entries.length ? new Set() : new Set(entries.map(targetKey)),
              )
            }
          >
            {selected.size === entries.length ? "Clear selection" : "Select all"}
          </Press>
          <small aria-live="polite">
            {batch.length} of {entries.length} selected
          </small>
        </div>
      )}
      {entries.map((draft) => {
        const key = targetKey(draft);
        return (
          <label className="entry" key={key}>
            <Entry
              session={session}
              draft={draft}
              include={{
                checked: selected.has(key),
                change: (checked) => {
                  const next = new Set(selected);
                  if (checked) next.add(key);
                  else next.delete(key);
                  setSelected(next);
                },
              }}
            />
            {!session.batch && session.stale(draft) && <span className="error">Changed</span>}
          </label>
        );
      })}
      {stale && !session.submitError && (
        <p className="error" role="alert">
          Uncheck changed drafts to send the rest, or reopen to review the updates.
        </p>
      )}
      {session.submitError && (
        <p className="error" role="alert">
          {session.submitError}
        </p>
      )}
      <div className="sheet-actions">
        <Press onPress={close} disabled={session.sending}>
          Cancel
        </Press>
        <Press
          className="primary"
          disabled={!batch.length || session.sending || stale}
          onPress={async () => {
            const receipt = await session.submit(batch);
            if (receipt) sent(receipt);
          }}
        >
          {session.sending
            ? "Sending…"
            : session.batch
              ? "Retry delivery"
              : !batch.length
                ? "Select changes"
                : "Send " + batch.length + (batch.length === 1 ? " change" : " changes")}
        </Press>
      </div>
    </Sheet>
  );
}
export function History({ session, close, receiptId }: DialogProps & { receiptId?: string }) {
  const submissions = session.snapshot.submissions
    .filter(
      (s) => s.author === session.snapshot.principal.author && (!receiptId || s.id === receiptId),
    )
    .sort((a, b) => b.cursor - a.cursor);
  return (
    <Sheet title={receiptId ? "Feedback receipt" : "Feedback history"} close={close}>
      {submissions.length === 0 && <p>Your sent feedback will appear here.</p>}
      {submissions.map((s, i) => (
        <details key={s.id} open={i === 0}>
          <summary>
            {date(s.submittedAt)} · {s.entries.length} sent
          </summary>
          <p className="muted">
            {s.acknowledgedBy.length
              ? "Acknowledged by " + s.acknowledgedBy.join(", ")
              : "Received by Wedjat · Awaiting agent acknowledgement"}
          </p>
          {s.entries.map((entry) => (
            <div key={targetKey(entry)} className="entry">
              <Entry session={session} draft={entry} />
            </div>
          ))}
        </details>
      ))}
    </Sheet>
  );
}
export function Revisions({
  session,
  item,
  close,
  go,
}: DialogProps & { item: Item; go: (item: Item) => void }) {
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let mounted = true;
    session.execute({ op: "history", itemId: item.id }).then(
      (result) => {
        if (mounted) setItems(result);
      },
      (reason) => {
        if (mounted) setError(humanError(reason));
      },
    );
    return () => {
      mounted = false;
    };
  }, [session, item.id]);
  return (
    <Sheet title="Revision history" close={close}>
      {!items && <p>{error || "Loading revisions…"}</p>}
      {items?.map((r) => (
        <Press key={r.revision} className="line entry" onPress={() => go(r)}>
          <span className="stack">
            <b>
              {r.title} · r{r.revision}
            </b>
            <small>
              {date(r.publishedAt)} · {r.producer}
            </small>
            {describe(session.reply(r)) && <Details reply={session.reply(r)} item={r} />}
          </span>
          {r.revision === item.revision ? <Check /> : <ChevronRight />}
        </Press>
      ))}
    </Sheet>
  );
}
// Dialog input belongs to the exact draft the reviewer saw on opening.
// A local save acknowledgement may advance its version without changing it.
function useDialogDraft(session: Review, item: Item) {
  const [base] = useState(() => session.reply(item));
  const changed = () => {
    const current = session.reply(item);
    const conflict = session.pending.get(itemKey(item))?.conflict;
    return (
      !session.canEdit(item) ||
      conflict !== undefined ||
      (current.version !== base.version && !sameFeedback(current, base))
    );
  };
  return {
    base,
    stale: changed(),
    apply: (fields: Feedback) => {
      if (changed()) return false;
      session.edit(item, fields);
      return true;
    },
  };
}
function ChangedDraft() {
  return (
    <p className="error" role="alert">
      This draft changed in another session. Copy any instructions you need, then close and reopen
      to review the latest draft.
    </p>
  );
}

export function Request({
  session,
  item,
  active,
  close,
}: DialogProps & { item: Item; active?: string }) {
  const { base: draft, stale, apply } = useDialogDraft(session, item);
  const [text, setText] = useState(draft.request?.text ?? "");
  const [count, setCount] = useState(draft.request?.count ?? 2);
  const available = item.variants.filter((v) => ready(item, v.id));
  const [target, setTarget] = useState(() => {
    // An existing request without a variant explicitly targets the whole screen.
    if (draft.request) return draft.request.variantId ?? "";
    return (
      [
        active,
        item.variants.find((v) => v.role === "after")?.id,
        draft.choices?.[0],
        available[0]?.id,
      ].find((id) => id && ready(item, id)) ?? ""
    );
  });
  return (
    <Sheet title="Request variants" close={close}>
      <div className="stack">
        <h3>{item.title}</h3>
        <small>{context(item)}</small>
      </div>
      {item.variants.length > 0 && (
        <label className="field">
          Based on
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Entire screen</option>
            {item.variants.map((v) => (
              <option key={v.id} value={v.id} disabled={!ready(item, v.id)}>
                {v.role && v.role !== "option" && v.title.toLowerCase() !== v.role
                  ? v.role === "before"
                    ? "Before · "
                    : "After · "
                  : ""}
                {v.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        Alternatives
        <input
          type="number"
          value={count || ""}
          min={1}
          max={100}
          onChange={(e) => setCount(e.target.valueAsNumber)}
        />
      </label>
      <label>
        What should the agent try?
        <textarea
          className="brief"
          placeholder="Optional instructions"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={65536}
        />
      </label>
      <p className="muted">
        Included with your next feedback. Your current decision stays in place.
      </p>
      {stale && <ChangedDraft />}
      <div className="sheet-actions">
        {draft.request && !stale ? (
          <Press
            onPress={() => {
              if (apply({ request: undefined })) close();
            }}
          >
            Remove request
          </Press>
        ) : (
          <Press onPress={close}>Cancel</Press>
        )}
        <Press
          className="primary"
          disabled={stale || !Number.isInteger(count) || count < 1 || count > 100}
          onPress={() => {
            if (apply({ request: { text, count, ...(target ? { variantId: target } : {}) } }))
              close();
          }}
        >
          {draft.request ? "Update request" : "Add request"}
        </Press>
      </div>
    </Sheet>
  );
}
function exportPending(session: Review) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          {
            review: session.snapshot.review.id,
            pending: [...session.pending.values()],
            batch: session.batch,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  link.download = "wedjat-unsaved-feedback.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function Recovery({ session, close }: DialogProps) {
  return (
    <Sheet title="Pending edits" close={close}>
      {session.revoked && (
        <p role="status">
          Export your pending edits before leaving. Reopen your original reviewer invitation or ask
          for a new one.
        </p>
      )}
      {!session.journal.available && (
        <p className="error">
          Browser storage unavailable. Keep this tab open or export pending edits before leaving.
        </p>
      )}
      {!session.pending.size && <p>All drafts saved.</p>}
      {[...session.pending].map(([key, p]) => (
        <div className="recovery" key={key}>
          <Entry session={session} draft={p.draft} />
          {session.revoked ? null : p.conflict !== undefined ? (
            <>
              <p>Another session changed this draft.</p>
              <div className="entry">
                <div className="stack">
                  <small>Other session</small>
                  <Details reply={p.conflict ?? {}} />
                </div>
              </div>
              <div className="row">
                <Press onPress={() => session.resolve(key, false)}>Use other</Press>
                <Press onPress={() => session.resolve(key, true)}>Keep mine</Press>
              </div>
            </>
          ) : (
            <>
              <p>{p.error || "Saving…"}</p>
              {p.error && (
                <Press onPress={() => void session.flush(key)}>
                  <RefreshCw />
                  Retry
                </Press>
              )}
            </>
          )}
        </div>
      ))}
      {(session.pending.size > 0 || session.batch) && (
        <Press className="line" onPress={() => exportPending(session)}>
          <Download />
          Export pending edits
        </Press>
      )}
    </Sheet>
  );
}

export type BulkAction = "defer" | "suggestions" | "flow";
function planned(item: Item, action: BulkAction, choice: string): Feedback | undefined {
  if (action === "defer") return { decision: "defer" };
  const choices = action === "flow" ? [choice] : item.suggestion?.choices;
  if (item.kind === "concept" && choices?.length && choices.every((id) => ready(item, id)))
    return { decision: "choose", choices };
}
export function Bulk({
  session,
  close,
  items,
  action,
  choice = "",
  accept,
}: DialogProps & {
  items: Item[];
  action: BulkAction;
  choice?: string;
  accept: (n: number) => void;
}) {
  const eligible = items.filter(
    (i) =>
      session.canEdit(i) &&
      isOpen(session, i) &&
      planned(i, action, choice) &&
      session.snapshot.items.some((current) => itemKey(current) === itemKey(i)),
  );
  const verb =
    action === "defer" ? "Defer" : action === "flow" ? "Choose for" : "Apply suggestions to";
  return (
    <Sheet title={action === "defer" ? "Defer unanswered items" : "Confirm choices"} close={close}>
      <p>
        {eligible.length} of {items.length} items are eligible. Existing choices and notes stay
        unchanged.
      </p>
      {eligible.map((i) => (
        <div className="entry" key={i.id}>
          <div className="stack">
            <b>{itemName(i)}</b>
            <small>{context(i)}</small>
            <Details reply={planned(i, action, choice)!} item={i} />
          </div>
        </div>
      ))}
      <div className="sheet-actions">
        <Press onPress={close}>Cancel</Press>
        <Press
          className="primary"
          disabled={!eligible.length}
          onPress={() => {
            let count = 0;
            for (const i of eligible) {
              if (
                session.canEdit(i) &&
                isOpen(session, i) &&
                session.snapshot.items.some((current) => itemKey(current) === itemKey(i))
              ) {
                session.edit(i, planned(i, action, choice)!);
                count++;
              }
            }
            accept(count);
          }}
        >
          {verb} {eligible.length}
        </Press>
      </div>
    </Sheet>
  );
}
function Thumbnail({ variant }: { variant: Variant }) {
  const image = variant.artifacts.find((a) => a.mime.startsWith("image/"));
  return image ? <img loading="lazy" src={assetUrl(image.id)} alt="" /> : <Clock3 />;
}
export function Flow({
  session,
  items,
  go,
  choose,
  close,
}: DialogProps & {
  items: Item[];
  go: (item: Item, variant: string) => void;
  choose?: (variant: string) => void;
}) {
  const names = new Map(items.flatMap((i) => i.variants.map((v) => [v.id, v.title] as const)));
  return (
    <Sheet title="Compare flow" close={close} wide>
      <p>
        {items[0]?.section} · {items.length} screens
      </p>
      {[...names].map(([id, title]) => (
        <section key={id} className="flow">
          <div className="row">
            <h3>{title}</h3>
            {choose && <Press onPress={() => choose(id)}>Choose across flow…</Press>}
          </div>
          <div className="flow-items">
            {items.map((i) => {
              const v = i.variants.find((a) => a.id === id);
              return (
                <Press key={i.id} disabled={!v} onPress={() => go(i, id)}>
                  {v && <Thumbnail variant={v} />}
                  <span>{i.title}</span>
                  <small>
                    {v
                      ? session.reply(i).choices?.includes(id)
                        ? "Chosen"
                        : v.status || "Ready"
                      : "Not supplied"}
                  </small>
                </Press>
              );
            })}
          </div>
        </section>
      ))}
    </Sheet>
  );
}
export function Mix({ session, item, close }: DialogProps & { item: Item }) {
  const { base, stale, apply } = useDialogDraft(session, item);
  const [choices, setChoices] = useState(base.choices ?? []);
  return (
    <Sheet title="Combine designs" close={close}>
      {item.variants.map((v) => (
        <label key={v.id} className="entry">
          <input
            type="checkbox"
            checked={choices.includes(v.id)}
            disabled={!ready(item, v.id)}
            onChange={(e) =>
              setChoices(
                e.target.checked ? [...choices, v.id] : choices.filter((id) => id !== v.id),
              )
            }
          />
          {v.title}
        </label>
      ))}
      <p className="muted">Use your note to describe what to keep from each design.</p>
      {stale && <ChangedDraft />}
      <div className="sheet-actions">
        <Press onPress={close}>
          <X />
          Cancel
        </Press>
        <Press
          className="primary"
          disabled={stale || !choices.length}
          onPress={() => {
            if (apply({ decision: "choose", choices })) close();
          }}
        >
          Choose {choices.length}
        </Press>
      </div>
    </Sheet>
  );
}
