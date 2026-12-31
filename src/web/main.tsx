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
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  Ellipsis,
  GitFork,
  History as HistoryIcon,
  Keyboard,
  Layers,
  ListFilter,
  LoaderCircle,
  LockKeyhole,
  Menu,
  MessageSquare,
  Moon,
  Send,
  Sparkles,
  Sun,
  WifiOff,
  X,
} from "lucide-react";
import type { Finding, Item, Submission } from "../contracts";
import { assetUrl, execute, initialize, subscribe } from "../fate/browser";
import MediaStrip from "../media";
import { useComments } from "./Comments";
import NoteEditor, { FeedbackAccess, type NoteEditorHandle } from "./NoteEditor";
import { Reed } from "./Reed";
import { Press, Sheet } from "./controls";
import {
  Bulk,
  type BulkAction,
  FeedbackSheet,
  Flow,
  History,
  Mix,
  Receipt,
  Recovery,
  Request,
  Revisions,
  SaveNotice,
  Shortcuts,
} from "./dialogs";
import {
  adjacent,
  FilterForm,
  filtered,
  type Filters,
  Queue,
  reviewQueue,
  queueTab,
  type QueueTab,
} from "./queue";
import {
  context,
  decisionLabels,
  describe,
  humanError,
  itemKey,
  ready,
  type Reply,
  Review,
} from "./review";
import "./styles.css";
import "./overlayScrollbars";

type Panel =
  | "queue"
  | "filters"
  | "options"
  | "shortcuts"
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
type FeedbackPanel =
  | { type: "submit"; entries: Reply[] }
  | { type: "recover" }
  | { type: "receipt"; id: string };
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

function initialScreen(session: Review) {
  const { items } = session.snapshot;
  const linked = new URLSearchParams(location.search).get("item");
  const target = items.find((i) => i.id === linked);
  if (target) return session.screenTarget(target);
  let remembered: string | null = null;
  try {
    remembered = sessionStorage.getItem(bookmark(session));
  } catch {}
  const saved = items.find((i) => i.id === remembered);
  const last = saved && session.screenTarget(saved);
  // Restore an unfinished edit, but avoid reopening last round's sent approval.
  if (
    last &&
    (last.kind === "overview" ||
      queueTab(session, last) === "todo" ||
      session.status(itemKey(last)) !== "Sent")
  )
    return last;
  return (
    items.find((i) => i.kind === "overview") ??
    reviewQueue(session, items).todo[0] ??
    last ??
    (items[0] && session.screenTarget(items[0]))
  );
}

function FindingSummary({ finding, open }: { finding: Finding; open: () => void }) {
  const keep = finding.severity === "keep";
  return (
    <button
      className="finding-summary"
      aria-haspopup="dialog"
      aria-label={finding.severity + " · Evidence and recommendation"}
      onClick={open}
    >
      <span className="finding-copy">
        <span>
          <strong>{keep ? "Strength" : "Problem"}</strong>
          {finding.evidence}
        </span>
        <span>
          <strong>{keep ? "Keep" : "Fix"}</strong>
          {finding.recommendation}
        </span>
      </span>
      <span className="finding-more">
        {finding.severity}
        <ChevronRight />
      </span>
    </button>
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

function DraftStatus({
  status,
  session,
  recover,
}: {
  status: ReturnType<Review["status"]> | "Read only";
  session: Review;
  recover: () => void;
}) {
  const unsaved = [...session.pending.values()].some((p) => p.error || p.conflict !== undefined);
  const noBackup = !session.journal.available && session.pending.size > 0;
  const warning = [
    unsaved && "Review pending edits · Retry or resolve",
    noBackup && "No local backup · Export before leaving",
  ]
    .filter(Boolean)
    .join(" · ");
  const retry = session.offline && !warning;
  const action = warning || (retry && "Disconnected · Retry");
  return (
    <div className="draft-status" role="status" title={action || status}>
      <span className="sr-only">{status}</span>
      {action ? (
        <button
          type="button"
          className="warning"
          aria-label={action}
          onClick={retry ? () => void session.refresh() : recover}
        >
          {retry ? <WifiOff /> : <AlertCircle />}
        </button>
      ) : (
        <>
          {status === "Saving…" && <LoaderCircle className="saving" />}
          {status === "Saved" && <CircleCheck />}
          {status === "Sent" && <CheckCheck />}
          {status === "Read only" && <LockKeyhole />}
        </>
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
  const [tab, setTab] = useState<QueueTab>("todo");
  const [editing, setEditing] = useState<Filters>({});
  const [bulk, setBulk] = useState<BulkConfig>();
  const pressedRetry = useRef<string>(undefined);
  const [notice, setNotice] = useState<string | Submission>("");
  const note = useRef<NoteEditorHandle>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [pinned, pin] = useState<Item | undefined>(() => initialScreen(session));
  const [active, setActive] = useState<string | undefined>(
    () => new URLSearchParams(location.search).get("variant") ?? undefined,
  );
  const remembered = useRef(new Map<string, string>());
  const selected = pinned ?? items[0];
  const item = selected && session.screenTarget(selected);
  const rows = filtered(session, filters);
  const groups = reviewQueue(session, rows);
  const visible = groups[tab];
  const canGiveFeedback = principal.roles.includes("feedback");
  const canEdit = !!item && session.canEdit(item);
  const canDecide = canEdit && principal.roles.includes("decide");
  const close = () => (activePanel ? setPanel(undefined) : setFeedback(undefined));
  function announce(message: string | Submission) {
    setNotice(message);
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setNotice(""), 4200);
  }
  const { comments, editTag, popover } = useComments(
    session,
    canGiveFeedback && canEdit && item.kind !== "overview" && !session.revoked ? item : undefined,
    note,
    !!panel,
    announce,
  );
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
  function step(delta: 1 | -1) {
    if (!item) return;
    // Keep the stage pinned for notes and undo. On explicit navigation use
    // the same priority order as the sidebar, even after a row leaves it.
    const outsideOpenFilter =
      filters.progress === "Open" && !visible.some((row) => row.id === item.id);
    const target = adjacent(outsideOpenFilter ? items : visible, visible, item, delta);
    if (target) go(target);
  }
  useEffect(() => {
    document.body.classList.toggle("dark", dark);
    document.title = review.title + " · Wedjat";
  }, [dark, review.title]);
  useEffect(() => {
    if (item && pinned !== item) go(item);
  }, [pinned, item, go]);
  // The initial screen can also have a private draft before the first navigation.
  useEffect(() => {
    if (!item) return;
    try {
      sessionStorage.setItem(bookmark(session), item.id);
    } catch {}
  }, [session, item?.id]);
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
  function overlayOpen() {
    return (
      panel ||
      popover ||
      document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]')
    );
  }
  function sendShortcut(e: KeyboardEvent) {
    if (
      e.key !== "Enter" ||
      !(e.metaKey || e.ctrlKey) ||
      e.altKey ||
      e.shiftKey ||
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat && canGiveFeedback && session.feedbackCount && !session.sending)
      void sendFeedback();
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !item ||
        session.revoked ||
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        !(e.target instanceof Element) ||
        e.target.closest('input, textarea, select, [contenteditable], [role="textbox"], video')
      )
        return;
      if (panel === "shortcuts" && e.key === "?" && !e.repeat && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        return close();
      }
      if (
        overlayOpen() ||
        document.querySelector('.comment-tools [aria-keyshortcuts="T"][aria-pressed="true"]')
      )
        return;
      if (e.target === document.body && !e.metaKey && !e.ctrlKey) {
        if (e.key === "ArrowRight") return step(1);
        if (e.key === "ArrowLeft") return step(-1);
      }
      if (e.repeat) return;
      if (e.metaKey || e.ctrlKey) return sendShortcut(e);
      if (e.key === "?") {
        e.preventDefault();
        return setPanel("shortcuts");
      }
      if (!canEdit || e.shiftKey) return;
      const letter = e.key.toLowerCase();
      const tag = /^[1-9]$/.test(e.key) && comments?.annotations[Number(e.key) - 1];
      if (tag) editTag(tag.id);
      else if (letter === "n") note.current?.focus();
      else if (letter === "v" && !overview) setPanel("request");
      else if (letter === "x" && canDecide && !overview) toggleDecision("discard");
      else if (letter === "y" && canApprove) toggleDecision("approve");
      else return;
      e.preventDefault();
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
      groups={groups}
      tab={tab}
      onTab={setTab}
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
  const sourceFinding = session.sourceFinding(item);
  const finding = sourceFinding?.finding ?? item.finding;
  const heading = session.screenTitle(item);
  const decision = decisionLabels(item, !!sourceFinding);
  const links = items.filter(
    (i) => i.sourceId === item.id || (i.id === item.sourceId && session.screenTarget(i) === i),
  );
  const reply = session.reply(item);
  const votes = reply.choices ?? [];
  const count = session.feedbackCount;
  const sendLabel = session.sending
    ? session.batch
      ? "Sending…"
      : "Saving…"
    : session.batch
      ? "Retry delivery"
      : "Send feedback";
  const collaborators = rows.filter((r) => r.section === item.section && r.kind === "concept");
  const message = item.question;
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
    if (tab === "later" || queueTab(session, item) === "todo") setTab("todo");
  }
  function sent(receipt: Submission) {
    setFeedback(undefined);
    announce(receipt);
  }
  async function sendFeedback(chooseSubset = false) {
    if (session.sending || session.revoked) return;
    if (!chooseSubset && session.sendAllBlocked) return setFeedback({ type: "recover" });
    const entries = await session.prepareFeedback();
    if (session.revoked) return;
    if (!entries && session.pending.size) return setFeedback({ type: "recover" });
    if (entries && !entries.length) return announce("No changes to send");
    if (entries && !chooseSubset && !session.conflictingFix(entries)) {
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
    const scoped = reviewQueue(session, subset);
    const nextTab = scoped.todo.length
      ? "todo"
      : scoped.later.length
        ? "later"
        : scoped.done.length
          ? "done"
          : "todo";
    setTab(nextTab);
    close();
    const matches = scoped[nextTab];
    if (matches.length && !matches.some((i) => i.id === item.id)) go(matches[0]);
    else if (!subset.length) setPanel("queue");
  };
  const available = !!item.variants.length;
  const overview = item.kind === "overview";
  const canApprove =
    canDecide &&
    !overview &&
    item.kind !== "concept" &&
    (!available ||
      item.variants.some(
        (v) => (item.kind === "finding" || v.role !== "before") && ready(item, v.id),
      ));
  function toggleDecision(decision: "approve" | "discard") {
    session.edit(item, { decision: reply.decision === decision ? undefined : decision });
    if (tab === "later" || queueTab(session, item) === "todo") setTab("todo");
  }
  const firstScreen = groups.todo[0] ?? groups.later[0] ?? groups.done[0];
  const canStep = !overview && visible.some((row) => row.id !== item.id);
  return (
    <div className="app">
      <aside className="sidebar">{sidebar}</aside>
      <main className="workspace">
        <header className="review-head" data-overview={overview}>
          <Press className="mobile icon" label="Review queue" onPress={() => setPanel("queue")}>
            <Menu />
          </Press>
          <div className="head-copy">
            <div className="head-title">
              <h1 title={heading + " · " + context(item)}>{heading}</h1>
              {hasUpdate && (
                <button
                  className="revision-update"
                  onClick={() => go(latest)}
                  aria-label={`Revision ${latest.revision} available · Review changes`}
                >
                  <span>New revision</span>
                  <span>r{latest.revision}</span>
                  <ChevronRight />
                </button>
              )}
            </div>
            {!message && !finding && !overview && <small>{context(item)}</small>}
          </div>
          {canGiveFeedback && (
            <SaveNotice session={session} current={key} recover={() => setPanel("recover")} />
          )}
          {canEdit && !overview && (
            <Press className="desktop" onPress={() => setPanel("request")}>
              <GitFork />
              {reply.request ? "Request added" : "Request variants"}
            </Press>
          )}
          {canGiveFeedback && !canEdit && <FeedbackAccess />}
          <DraftStatus
            session={session}
            status={canEdit ? session.status(key) : "Read only"}
            recover={() => setPanel("recover")}
          />
          {canStep && (
            <Press label="Next item" className="icon mobile" onPress={() => step(1)}>
              <ChevronRight />
            </Press>
          )}
          <Press className="icon" label="Review options" onPress={() => setPanel("options")}>
            <Ellipsis />
          </Press>
          {finding ? (
            <FindingSummary finding={finding} open={() => setPanel("details")} />
          ) : (
            message && <Description key={key} text={message} open={() => setPanel("description")} />
          )}
        </header>
        {(item.suggestion || previous || links.length > 0) && (
          <div className="context-actions">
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
                r{previous.revision} · {describe(previous, item) || "Previous feedback"}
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
              sourceFinding={sourceFinding}
              assetUrl={assetUrl}
              choices={votes}
              activeId={active}
              onActive={activate}
              comments={comments}
              onChoose={canDecide && item.kind === "concept" ? choose : undefined}
              overviewAction={
                overview &&
                firstScreen && (
                  <Press
                    className="review-screens"
                    onPress={() => {
                      setTab(queueTab(session, firstScreen));
                      go(firstScreen);
                    }}
                  >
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
          <div
            className="decisions"
            data-finding={!!sourceFinding || item.kind === "finding"}
            role="group"
            aria-label="Decision"
          >
            <Press
              pressed={reply.decision === "approve"}
              className="approve"
              disabled={!canApprove}
              onPress={() => toggleDecision("approve")}
            >
              <Check />
              {reply.decision === "approve" ? decision.approved : decision.approve}
            </Press>
            <Press
              pressed={reply.decision === "discard"}
              className="discard"
              onPress={() => toggleDecision("discard")}
            >
              <X />
              {reply.decision === "discard" ? decision.discarded : decision.discard}
            </Press>
          </div>
        )}
        {canGiveFeedback ? (
          <footer className="composer">
            <div
              className="note"
              onKeyDownCapture={(event) => {
                // Lexical consumes Enter at its root, before the window listener.
                if (
                  canEdit &&
                  event.target instanceof Element &&
                  event.target.matches('.note-input[data-composing="false"]') &&
                  (event.metaKey || event.ctrlKey) &&
                  !overlayOpen()
                )
                  sendShortcut(event.nativeEvent);
              }}
            >
              {canEdit && <MessageSquare />}
              <NoteEditor
                label={overview ? "General feedback" : "Note for " + heading}
                key={key}
                ref={note}
                placeholder={overview ? "General feedback" : "Add a note…"}
                decision={reply.decision}
                disabled={!canEdit}
                note={reply.note ?? ""}
                annotations={reply.annotations ?? []}
                activeId={comments?.active?.id}
                onEdit={editTag}
                onChange={(note, annotations, base) =>
                  session.edit(item, { note, annotations }, base)
                }
                onConflict={announce}
                onBlur={() => {
                  if (!session.pending.get(key)?.error) void session.flush(key);
                }}
              />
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
                disabled={!count || session.sending || session.sendAllBlocked}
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
                <span className="send-label">{sendLabel}</span>
                {count > 0 && <span className="send-count">{count > 99 ? "99+" : count}</span>}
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
      {popover}
      {notice && (
        <div className="receipt" role="status">
          <CircleCheck />
          {typeof notice === "string" ? (
            notice
          ) : (
            <Receipt
              session={session}
              receipt={notice}
              open={() => {
                setFeedback({ type: "receipt", id: notice.id });
                setNotice("");
              }}
            />
          )}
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
                  toggleDecision("discard");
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
                setTab("todo");
                close();
              }}
            >
              <CalendarClock />
              {reply.decision === "defer" ? "Resume item" : "Save for later"}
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
            Feedback history{session.requested(item) && " · Request sent"}
          </Press>
          <Press className="line" onPress={() => setPanel("shortcuts")}>
            <Keyboard />
            Keyboard shortcuts
          </Press>
          <Press className="line" onPress={toggle}>
            {dark ? <Sun /> : <Moon />}
            {dark ? "Light mode" : "Dark mode"}
          </Press>
          {canStep && (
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
        <Sheet title={heading} close={close}>
          {finding && (
            <>
              {sourceFinding && heading !== sourceFinding.title && <h3>{sourceFinding.title}</h3>}
              <h3>
                {finding.severity} · {finding.heuristic}
              </h3>
              <p>{finding.evidence}</p>
              <h3>Recommendation</h3>
              <p>{finding.recommendation}</p>
              <h3>How to verify</h3>
              <p>{finding.verify}</p>
              {sourceFinding && heading !== item.title && <h3>{item.title}</h3>}
              {message && <p>{message}</p>}
              {sourceFinding && describe(session.reply(sourceFinding)) && (
                <p className="muted">
                  Original finding · {describe(session.reply(sourceFinding), sourceFinding)}
                </p>
              )}
            </>
          )}
          {item.suggestion && (
            <>
              <h3>
                Suggested ·{" "}
                {describe({ decision: "choose", choices: item.suggestion.choices }, item)}
              </h3>
              <p>{item.suggestion.reason}</p>
              {item.suggestion.choices.map((id) => {
                const variant = item.variants.find((candidate) => candidate.id === id);
                if (!variant || !ready(item, id)) return null;
                return (
                  <Press
                    key={id}
                    className="line"
                    onPress={() => {
                      comments?.onClose();
                      activate(id);
                      close();
                    }}
                  >
                    <ArrowRight />
                    View {variant.title}
                  </Press>
                );
              })}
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
      {!activePanel && feedback?.type === "receipt" && (
        <History {...tools} receiptId={feedback.id} />
      )}
      {panel === "shortcuts" && <Shortcuts close={close} />}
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
      <Reed />
      <h1>Wedjat</h1>
      <p role="status">{text}</p>
      {retry && <Press onPress={retry}>Retry</Press>}
      {children}
    </main>
  );
}
const root = createRoot(document.getElementById("root")!);
async function start() {
  document.body.classList.toggle("dark", initialTheme());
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
