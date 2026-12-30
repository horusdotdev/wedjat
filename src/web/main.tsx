import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Ellipsis,
  Eye,
  GitFork,
  History as HistoryIcon,
  Layers,
  ListFilter,
  Menu,
  MessageSquare,
  Moon,
  Send,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import type { Item, Submission } from "../contracts";
import { assetUrl, execute, initialize, subscribe } from "../fate/browser";
import MediaStrip from "../media";
import { Press, Sheet } from "./controls";
import {
  Bulk,
  type BulkAction,
  FeedbackSheet,
  Flow,
  History,
  Mix,
  Recovery,
  Request,
  Revisions,
} from "./dialogs";
import { FilterForm, filtered, type Filters, Queue } from "./queue";
import { context, describe, humanError, itemKey, ready, type Reply, Review } from "./review";
import "./styles.css";

type Panel =
  | "queue"
  | "filters"
  | "options"
  | "request"
  | "history"
  | "revisions"
  | "recover"
  | "details"
  | "description"
  | "mix"
  | "flow"
  | "bulk";
type BulkConfig = { action: BulkAction; items: Item[]; choice?: string };
type FeedbackPanel = { type: "submit"; entries: Reply[] } | { type: "recover" };
function initialTheme() {
  try {
    const saved = localStorage.getItem("wedjat:theme");
    if (saved) return saved === "dark";
  } catch {}
  return matchMedia("(prefers-color-scheme: dark)").matches;
}
function bookmark(session: Review) {
  return (
    "wedjat:position:" +
    JSON.stringify([session.snapshot.review.id, session.snapshot.principal.author])
  );
}

function Description({ text, open }: { text: string; open: () => void }) {
  const prompt = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const node = prompt.current!;
    const observer = new ResizeObserver(() =>
      setClipped(node.scrollHeight > node.clientHeight + 1),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className="question">
      <p ref={prompt}>{text}</p>
      {clipped && (
        <Press className="read-more" dialog onPress={open}>
          Read more
        </Press>
      )}
    </div>
  );
}

function ReviewPage({ session }: { session: Review }) {
  useSyncExternalStore(session.subscribe, session.revision);
  const { review, principal, items } = session.snapshot;
  const [dark, setDark] = useState(initialTheme);
  const [activePanel, setPanel] = useState<Panel>();
  // A slow save or lost receipt can finish while a different dialog owns input.
  const [feedback, setFeedback] = useState<FeedbackPanel>();
  const panel = activePanel ?? feedback?.type;
  const [filters, setFilters] = useState<Filters>({});
  const [editing, setEditing] = useState<Filters>({});
  const [bulk, setBulk] = useState<BulkConfig>();
  const pressedRetry = useRef<string>(undefined);
  const [notice, setNotice] = useState("");
  const note = useRef<HTMLTextAreaElement>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [pinned, pin] = useState<Item | undefined>(() => {
    let remembered = "";
    try {
      remembered = sessionStorage.getItem(bookmark(session)) ?? "";
    } catch {}
    const selected = new URLSearchParams(location.search).get("item") ?? remembered;
    return items.find((i) => i.id === selected) ?? items[0];
  });
  const [active, setActive] = useState<string | undefined>(
    () => new URLSearchParams(location.search).get("variant") ?? undefined,
  );
  const remembered = useRef(new Map<string, string>());
  const item = pinned ?? items[0];
  const rows = filtered(session, filters);
  const canGiveFeedback = principal.roles.includes("feedback");
  const canEdit = !!item && session.canEdit(item);
  const canDecide = canEdit && principal.roles.includes("decide");
  const close = () => (activePanel ? setPanel(undefined) : setFeedback(undefined));
  function announce(message: string) {
    setNotice(message);
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setNotice(""), 4200);
  }
  function toggle() {
    setDark(!dark);
    try {
      localStorage.setItem("wedjat:theme", !dark ? "dark" : "light");
    } catch {}
  }
  const go = useCallback(
    (next: Item, variant?: string) => {
      setPanel(undefined);
      pin(next);
      setActive(
        variant ?? remembered.current.get(itemKey(next)) ?? session.reply(next).choices?.[0],
      );
      try {
        sessionStorage.setItem(bookmark(session), next.id);
      } catch {}
    },
    [session],
  );
  const activate = useCallback(
    (id: string) => {
      setActive(id);
      if (item) remembered.current.set(itemKey(item), id);
    },
    [item],
  );
  function step(delta: number) {
    if (!rows.length) return;
    const index = rows.findIndex((i) => i.id === item?.id);
    go(rows[index === -1 ? 0 : (index + delta + rows.length) % rows.length]);
  }
  useEffect(() => {
    document.body.classList.toggle("dark", dark);
    document.title = review.title + " · Wedjat";
  }, [dark, review.title]);
  useEffect(() => {
    if (!pinned && item) pin(item);
  }, [pinned, item]);
  useEffect(() => {
    session.retry();
    const stop = subscribe(session.refresh, () => void session.refresh());
    const visible = () => {
      if (document.visibilityState === "visible") void session.refresh();
    };
    const refresh = setInterval(() => {
      if (session.offline || session.pending.size || session.batch) visible();
    }, 6000);
    function guard(event: BeforeUnloadEvent) {
      if (session.pending.size || session.batch) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", guard);
    window.addEventListener("online", visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      stop();
      clearInterval(refresh);
      clearTimeout(timeout.current);
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("online", visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [session]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        session.revoked ||
        panel ||
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.target !== document.body
      )
        return;
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "n" && canEdit) {
        e.preventDefault();
        note.current?.focus();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (session.revoked)
    return (
      <>
        <Status text="Reopen your original reviewer invitation. If it has expired, ask the coordinator for a new one.">
          {Boolean(session.pending.size || session.batch) && (
            <>
              <p>Keep this tab open until you have exported your pending edits.</p>
              <Press onPress={() => setPanel("recover")}>Review pending edits</Press>
            </>
          )}
        </Status>
        {panel === "recover" && <Recovery session={session} close={close} />}
      </>
    );
  const openFilters = () => {
    setEditing(filters);
    setPanel("filters");
  };
  const sidebar = (
    <Queue
      session={session}
      current={item}
      items={rows}
      activeFilters={Object.values(filters).some(Boolean)}
      openFilters={openFilters}
      history={() => setPanel("history")}
      dark={dark}
      toggle={toggle}
      go={go}
    />
  );
  if (!item)
    return (
      <Status
        text={"Waiting for screens in " + review.title}
        retry={() => void session.refresh()}
      />
    );
  const latest = items.find((r) => r.id === item.id);
  const key = itemKey(item);
  const hasUpdate = !!latest && latest.revision > item.revision;
  const previous = [...session.drafts.values()]
    .filter((d) => d.itemId === item.id && d.revision < item.revision)
    .sort((a, b) => b.revision - a.revision)[0];
  const links = items.filter((i) => i.sourceId === item.id || i.id === item.sourceId);
  const reply = session.reply(item);
  const votes = reply.choices ?? [];
  const status = session.status(key);
  const unsaved = [...session.pending.values()].some((p) => p.error || p.conflict !== undefined);
  const count = session.feedbackCount;
  const sendLabel = session.sending
    ? session.batch
      ? "Sending…"
      : "Saving…"
    : session.batch
      ? "Retry delivery"
      : "Send feedback";
  const collaborators = rows.filter((r) => r.section === item.section && r.kind === "concept");
  const message = item.question || item.finding?.recommendation;
  const tools = { session, close };
  function choose(id: string) {
    if (!item || !ready(item, id)) return;
    activate(id);
    session.edit(
      item,
      votes.length === 1 && votes[0] === id
        ? { decision: undefined, choices: undefined }
        : { decision: "choose", choices: [id] },
    );
  }
  function sent(receipt: Submission) {
    setFeedback(undefined);
    announce(
      "Sent " + receipt.entries.length + " · " + new Date(receipt.submittedAt).toLocaleTimeString(),
    );
  }
  async function sendFeedback(chooseSubset = false) {
    if (session.sending || session.revoked) return;
    const entries = await session.prepareFeedback();
    if (session.revoked) return;
    if (!entries && session.pending.size) return setFeedback({ type: "recover" });
    if (entries && !entries.length) return announce("No changes to send");
    if (entries && !chooseSubset) {
      const receipt = await session.submit(entries);
      if (receipt) return sent(receipt);
    }
    setFeedback({ type: "submit", entries: entries ?? session.sendable });
  }
  function showBulk(action: BulkAction, subset: Item[], choice?: string) {
    setBulk({ action, items: subset, choice });
    setPanel("bulk");
  }
  const apply = (scope: Filters, action?: "defer" | "suggestions") => {
    const subset = filtered(session, scope);
    if (action) {
      showBulk(action, subset);
      return;
    }
    setFilters(scope);
    close();
    if (subset.length && !subset.find((i) => i.id === item.id)) go(subset[0]);
    else if (!subset.length) setPanel("queue");
  };
  const available = !!item.variants.length;
  const overview = item.kind === "overview";
  const firstScreen = rows[0];
  return (
    <div className="app">
      <aside className="sidebar">{sidebar}</aside>
      <main className="workspace">
        <header className="review-head" data-overview={overview}>
          <Press className="mobile icon" label="Review queue" onPress={() => setPanel("queue")}>
            <Menu />
          </Press>
          <div className="head-copy">
            <h1 title={item.title + " · " + context(item)}>{item.title}</h1>
            {!message && !overview && <small>{context(item)}</small>}
          </div>
          {canEdit && !overview && (
            <Press className="desktop" onPress={() => setPanel("request")}>
              <GitFork />
              {reply.request ? "Request added" : "Request variants"}
            </Press>
          )}
          {!overview && rows.length > 1 && (
            <Press label="Next item" className="icon mobile" onPress={() => step(1)}>
              <ChevronRight />
            </Press>
          )}
          <Press className="icon" label="Review options" onPress={() => setPanel("options")}>
            <Ellipsis />
          </Press>
          {message && <Description key={key} text={message} open={() => setPanel("description")} />}
        </header>
        {session.offline && (
          <button className="banner warning" onClick={() => void session.refresh()}>
            Disconnected · Retry
          </button>
        )}
        {hasUpdate && (
          <button className="banner" onClick={() => go(latest)}>
            Revision {latest.revision} available · Review changes <ChevronRight />
          </button>
        )}
        {(item.finding ||
          item.suggestion ||
          previous ||
          links.length > 0 ||
          session.requested(item)) && (
          <div className="context-actions">
            {session.requested(item) && (
              <button onClick={() => setPanel("history")}>
                <Check /> Request sent
              </button>
            )}
            {item.finding && (
              <button onClick={() => setPanel("details")}>
                {item.finding.severity} · Evidence
              </button>
            )}
            {item.suggestion && (
              <Press dialog className="suggestion" onPress={() => setPanel("details")}>
                <Sparkles />
                <span>
                  Suggested ·{" "}
                  {describe({ decision: "choose", choices: item.suggestion.choices }, item)}
                </span>
                <ChevronRight />
              </Press>
            )}
            {previous && (
              <button onClick={() => setPanel("revisions")}>
                r{previous.revision} · {describe(previous) || "Previous feedback"}
              </button>
            )}
            {links.map((link) => (
              <button key={link.id} onClick={() => go(link)}>
                {link.title} <ChevronRight />
              </button>
            ))}
          </div>
        )}
        <section className="stage" aria-label={overview ? "Overview" : undefined}>
          {available ? (
            <MediaStrip
              key={key}
              item={item}
              assetUrl={assetUrl}
              choices={votes}
              activeId={active}
              onActive={activate}
              onChoose={canDecide && item.kind === "concept" ? choose : undefined}
              overviewAction={
                overview &&
                firstScreen && (
                  <Press className="review-screens" onPress={() => go(firstScreen)}>
                    Review screens <ArrowRight />
                  </Press>
                )
              }
            />
          ) : (
            <p className="muted">No preview attached</p>
          )}
        </section>
        {canDecide && !overview && item.kind !== "concept" && (
          <div className="decisions" role="group" aria-label="Decision">
            <Press
              pressed={reply.decision === "approve"}
              className="approve"
              disabled={
                available && !item.variants.some((v) => v.role !== "before" && ready(item, v.id))
              }
              onPress={() =>
                session.edit(item, {
                  decision: reply.decision === "approve" ? undefined : "approve",
                })
              }
            >
              <Check />
              {reply.decision === "approve" ? "Approved" : "Approve"}
            </Press>
            <Press
              pressed={reply.decision === "discard"}
              className="discard"
              onPress={() =>
                session.edit(item, {
                  decision: reply.decision === "discard" ? undefined : "discard",
                })
              }
            >
              <X />
              {reply.decision === "discard" ? "Discarded" : "Discard"}
            </Press>
          </div>
        )}
        {unsaved && (
          <button className="banner warning" onClick={() => setPanel("recover")}>
            <AlertCircle />
            Review pending edits · Retry or resolve
          </button>
        )}
        {!session.journal.available && session.pending.size > 0 && (
          <button className="banner warning" onClick={() => setPanel("recover")}>
            No local backup · Export before leaving
          </button>
        )}
        {canGiveFeedback ? (
          <footer className="composer">
            <div className="note">
              <MessageSquare />
              <textarea
                aria-label={overview ? "General feedback" : "Note for " + item.title}
                key={key}
                ref={note}
                rows={1}
                placeholder={
                  !canEdit
                    ? "Decision access required"
                    : overview
                      ? "General feedback"
                      : "Add a note…"
                }
                readOnly={!canEdit}
                value={reply.note ?? ""}
                maxLength={65536}
                onChange={(e) => session.edit(item, { note: e.target.value })}
                onBlur={() => {
                  if (!session.pending.get(key)?.error) void session.flush(key);
                }}
              />
              {!canEdit ? <span>Read only</span> : status && <span role="status">{status}</span>}
            </div>
            <div
              className="send-actions"
              title={
                session.batch
                  ? "Retry the same delivery"
                  : "Send all feedback or use the arrow to choose what to send"
              }
            >
              <Press
                className="primary submit"
                label={sendLabel + (count ? " · " + count : "")}
                disabled={!count || session.sending}
                onPressStart={() => {
                  pressedRetry.current = session.batch?.retryKey;
                }}
                onPress={() => {
                  // A receipt that arrives during a retry must not turn it into a new send.
                  if (pressedRetry.current === session.batch?.retryKey) void sendFeedback();
                }}
                onLongPress={() => void sendFeedback(true)}
              >
                <Send />
                <span>{sendLabel}</span>
                {count || null}
              </Press>
              <Press
                className="primary icon send-options"
                label={session.batch ? "Review pending delivery" : "Choose feedback to send"}
                dialog
                disabled={!count || session.sending}
                onPress={() => void sendFeedback(true)}
              >
                <ChevronUp />
              </Press>
            </div>
          </footer>
        ) : (
          <p className="muted readonly">View only</p>
        )}
      </main>
      {notice && (
        <div className="receipt" role="status">
          <CircleCheck />
          {notice}
        </div>
      )}
      {panel === "queue" && (
        <Sheet drawer title="Review queue" close={close}>
          {sidebar}
        </Sheet>
      )}
      {panel === "filters" && (
        <Sheet title="Filter review" close={close}>
          <FilterForm
            session={session}
            filters={editing}
            set={setEditing}
            apply={apply}
            canEdit={canGiveFeedback}
            canDecide={canDecide}
          />
        </Sheet>
      )}
      {panel === "options" && (
        <Sheet title="Review options" close={close}>
          <p className="muted">
            {principal.author} · {context(item)}
          </p>
          {canEdit && !overview && (
            <Press className="line" onPress={() => setPanel("request")}>
              <GitFork />
              {reply.request ? "Edit variant request" : "Request variants"}
            </Press>
          )}
          {item.kind === "concept" && collaborators.length > 1 && (
            <Press className="line" onPress={() => setPanel("flow")}>
              <Layers />
              Compare whole flow
            </Press>
          )}
          {canDecide && item.kind === "concept" && (
            <>
              <Press className="line" onPress={() => setPanel("mix")}>
                <Check />
                Combine designs
              </Press>
              <Press
                className="line"
                onPress={() => {
                  session.edit(item, {
                    decision: reply.decision === "discard" ? undefined : "discard",
                  });
                  close();
                }}
              >
                <X />
                {reply.decision === "discard" ? "Undo discard" : "Discard direction"}
              </Press>
            </>
          )}
          {canEdit && !overview && (
            <Press
              className="line"
              onPress={() => {
                session.edit(item, { decision: reply.decision === "defer" ? undefined : "defer" });
                close();
              }}
            >
              <CalendarClock />
              {reply.decision === "defer" ? "Resume item" : "Defer item"}
            </Press>
          )}
          {items.some((i) => i.kind !== "overview") && (
            <Press className="line" onPress={openFilters}>
              <ListFilter />
              Filter review
            </Press>
          )}
          <Press className="line" onPress={() => setPanel("revisions")}>
            <HistoryIcon />
            Revision history
          </Press>
          <Press className="line" onPress={() => setPanel("history")}>
            <MessageSquare />
            Feedback history
          </Press>
          <Press className="line" onPress={toggle}>
            {dark ? <Sun /> : <Moon />}
            {dark ? "Light mode" : "Dark mode"}
          </Press>
          {!overview && rows.length > 1 && (
            <div className="sheet-actions">
              <Press onPress={() => step(-1)}>
                <ChevronLeft />
                Previous
              </Press>
              <Press onPress={() => step(1)}>
                Next
                <ChevronRight />
              </Press>
            </div>
          )}
        </Sheet>
      )}
      {panel === "description" && (
        <Sheet title={item.title} close={close}>
          <p className="preserve">{message}</p>
        </Sheet>
      )}
      {panel === "details" && (
        <Sheet title={item.title} close={close}>
          {item.finding && (
            <>
              <h3>
                {item.finding.severity} · {item.finding.heuristic}
              </h3>
              <p>{item.finding.evidence}</p>
              <h3>Recommendation</h3>
              <p>{item.finding.recommendation}</p>
              <h3>How to verify</h3>
              <p>{item.finding.verify}</p>
            </>
          )}
          {item.suggestion && (
            <>
              <h3>
                Suggested ·{" "}
                {describe({ decision: "choose", choices: item.suggestion.choices }, item)}
              </h3>
              <p>{item.suggestion.reason}</p>
              {item.suggestion.downside && <p>Trade-off · {item.suggestion.downside}</p>}
              {item.suggestion.dissent && <p>Dissent · {item.suggestion.dissent}</p>}
              {item.suggestion.coverage && <p>Coverage · {item.suggestion.coverage}</p>}
            </>
          )}
        </Sheet>
      )}
      {!activePanel && feedback?.type === "submit" && (
        <FeedbackSheet {...tools} entries={feedback.entries} sent={sent} />
      )}
      {panel === "history" && <History {...tools} />}
      {panel === "recover" && <Recovery {...tools} />}
      {panel === "revisions" && <Revisions {...tools} item={item} go={go} />}
      {panel === "request" && <Request {...tools} item={item} active={active} />}
      {panel === "mix" && <Mix {...tools} item={item} />}
      {panel === "flow" && (
        <Flow
          {...tools}
          items={collaborators}
          go={go}
          choose={canDecide ? (id) => showBulk("flow", collaborators, id) : undefined}
        />
      )}
      {panel === "bulk" && bulk && (
        <Bulk
          {...tools}
          {...bulk}
          accept={(n) => {
            close();
            announce("Updated " + n + " drafts");
          }}
        />
      )}
    </div>
  );
}

function Status({
  text,
  retry,
  children,
}: {
  text: string;
  retry?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <main className="empty">
      <Eye />
      <h1>Wedjat</h1>
      <p role="status">{text}</p>
      {retry && <Press onPress={retry}>Retry</Press>}
      {children}
    </main>
  );
}
const root = createRoot(document.getElementById("root")!);
async function start() {
  root.render(<Status text="Opening review…" />);
  try {
    await initialize();
    const session = new Review(await execute({ op: "snapshot" }), execute);
    root.render(<ReviewPage session={session} />);
  } catch (error) {
    root.render(<Status text={humanError(error)} retry={start} />);
  }
}
void start();
