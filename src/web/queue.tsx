import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Columns2,
  History,
  Image,
  Inbox,
  Layers3,
  ListFilter,
  Moon,
  PanelsTopLeft,
  Search,
  Sun,
  WandSparkles,
  X,
} from "lucide-react";
import type { Draft, Item } from "../contracts";
import { ReedTile } from "./Reed";
import {
  context,
  decisionLabels,
  describe,
  dimensions,
  itemKey,
  viewport,
  type Review,
} from "./review";
import { Press } from "./controls";
import "./queue.css";

const scopeKeys = [...dimensions, "viewport", "revision", "section", "severity"] as const;
const keys = [...scopeKeys, "progress"] as const;
const labels = {
  viewport: "Viewport",
  theme: "Theme",
  locale: "Language",
  device: "Device",
  orientation: "Orientation",
  state: "State",
  sheet: "Sheet",
  scenario: "Scenario",
  revision: "Revision",
  section: "Section",
  severity: "Priority",
  progress: "Progress",
};
export type Filters = Partial<Record<(typeof keys)[number] | "query", string>>;
const isScreen = (session: Review, item: Item) =>
  item.kind !== "overview" && session.screenTarget(item) === item;
const screens = (session: Review) =>
  session.snapshot.items.filter((item) => isScreen(session, item));

function value(session: Review, item: Item, key: (typeof scopeKeys)[number]) {
  if (key === "viewport") return viewport(item.scope);
  if (key === "revision") return "r" + item.revision;
  if (key === "section") return item.section;
  if (key === "severity") return (session.sourceFinding(item) ?? item).finding?.severity;
  return item.scope[key];
}
// Bulk actions must leave partially answered items alone, even in To review.
export const isOpen = (session: Review, item: Item) =>
  !describe(session.reply(item)) && !session.requested(item);
function matches(session: Review, item: Item, query: string) {
  const source = session.sourceFinding(item);
  const finding = (source ?? item).finding;
  return [
    item.id,
    item.title,
    item.section,
    item.question,
    context(item),
    source?.id,
    source?.title,
    source?.section,
    source?.question,
    finding?.evidence,
    finding?.recommendation,
  ]
    .join(" ")
    .toLowerCase()
    .includes(query);
}

function delivery(session: Review, item: Item) {
  const key = itemKey(item);
  const status = session.status(key);
  // Clearing an unsubmitted reply can leave an empty, clean save.
  if (!status || (status === "Saved" && !session.drafts.get(key)?.dirty)) return "";
  if (status === "Conflict" || status === "Save failed") return status;
  return status === "Sent" ? "Sent" : "Draft";
}

const tabs = { todo: "To review", later: "Later", done: "Done" };
export type QueueTab = keyof typeof tabs;
type Delivery = ReturnType<typeof delivery>;
const failed = (state: Delivery) => state === "Conflict" || state === "Save failed";

export function queueTab(
  session: Review,
  item: Item,
  state: Delivery = delivery(session, item),
): QueueTab {
  if (failed(state)) return "todo";
  const reply = session.reply(item);
  if (reply.decision === "defer") return "later";
  if (reply.decision || reply.request || session.requested(item)) return "done";
  // Feedback-only reviewers can finish with just a note. Decision makers can
  // annotate first without the screen disappearing from their work list.
  return !session.snapshot.principal.roles.includes("decide") && describe(reply) ? "done" : "todo";
}

export function reviewQueue(session: Review, items: Item[]) {
  const alerts: Item[] = [],
    reopened: Item[] = [],
    revised: Item[] = [],
    rest: Item[] = [],
    later: Item[] = [],
    done: Item[] = [];
  const prior = new Map<string, Draft>();
  const states = new Map<Item, Delivery>();
  if (items.some((item) => item.revision > 1)) {
    for (const draft of session.drafts.values()) {
      if (draft.variantId || !draft.decision) continue;
      if (draft.revision > (prior.get(draft.itemId)?.revision ?? 0)) prior.set(draft.itemId, draft);
    }
  }
  for (const item of items) {
    if (!isScreen(session, item)) continue;
    const state = delivery(session, item);
    states.set(item, state);
    const tab = queueTab(session, item, state);
    const previous = prior.get(item.id);
    if (tab === "done") done.push(item);
    else if (tab === "later") later.push(item);
    else if (failed(state)) alerts.push(item);
    else if (previous?.decision === "approve" && previous.revision < item.revision)
      reopened.push(item);
    else if (item.revision > 1) revised.push(item);
    else rest.push(item);
  }
  return {
    todo: [...alerts, ...reopened, ...revised, ...rest],
    later,
    done,
    states,
    reopened: new Set(reopened),
  };
}
export function adjacent(order: Item[], rows: Item[], current: Item, direction: 1 | -1) {
  // The pinned revision can be older than the snapshot, or no longer match the filter.
  const index = order.findIndex((item) => item.id === current.id);
  if (index < 0) return direction === 1 ? rows.at(0) : rows.at(-1);
  const eligible = new Set(rows);
  for (let distance = 1; distance < order.length; distance++) {
    const candidate = order[(index + direction * distance + order.length) % order.length];
    if (eligible.has(candidate)) return candidate;
  }
}

export function filtered(session: Review, filters: Filters): Item[] {
  const query = filters.query?.trim().toLowerCase();
  return session.snapshot.items.filter((item) => {
    // The introduction stays available outside the filtered screen queue.
    if (!isScreen(session, item)) return false;
    if (query && !matches(session, item, query)) return false;
    if (scopeKeys.some((key) => filters[key] && filters[key] !== value(session, item, key)))
      return false;
    const reply = session.reply(item);
    switch (filters.progress) {
      case "Open":
        return queueTab(session, item) === "todo";
      case "Reviewed":
        return queueTab(session, item) === "done";
      case "Deferred":
        return queueTab(session, item) === "later";
      case "Approved":
        return reply.decision === "approve";
      case "Unsent":
        return ["Draft", "Conflict", "Save failed"].includes(delivery(session, item));
      default:
        return true;
    }
  });
}
export function FilterForm({
  session,
  filters,
  set,
  apply,
  canEdit,
  canDecide,
}: {
  session: Review;
  filters: Filters;
  set: (filters: Filters) => void;
  apply: (filters: Filters, action?: "defer" | "suggestions") => void;
  canEdit: boolean;
  canDecide: boolean;
}) {
  const all = screens(session),
    items = filtered(session, filters);
  const open = items.filter((i) => isOpen(session, i) && session.canEdit(i));
  const suggested = open.filter((i) => i.kind === "concept" && i.suggestion?.choices.length).length;
  return (
    <>
      <label className="search">
        <Search />
        <input
          type="search"
          value={filters.query || ""}
          placeholder="Find a screen"
          aria-label="Find a screen"
          onChange={(e) => set({ ...filters, query: e.target.value })}
        />
      </label>
      {keys.map((key) => {
        const values =
          key === "progress"
            ? ["Open", "Reviewed", "Deferred", "Approved", "Unsent"]
            : [...new Set(all.map((i) => value(session, i, key)).filter(Boolean))].sort();
        if (
          !values.length ||
          (values.length === 1 &&
            !filters[key] &&
            all.every((i) => key !== "progress" && value(session, i, key)))
        )
          return null;
        return (
          <label key={key} className="field">
            {labels[key]}
            <select
              value={filters[key] || ""}
              onChange={(e) => set({ ...filters, [key]: e.target.value })}
            >
              <option value="">All</option>
              {values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        );
      })}
      <div className="sheet-actions">
        <Press onPress={() => set({})}>Reset</Press>
        <Press className="primary" onPress={() => apply(filters)}>
          Show {items.length} of {all.length}
        </Press>
      </div>
      {canEdit && open.length > 0 && (
        <Press className="line" onPress={() => apply(filters, "defer")}>
          <CalendarClock />
          Defer {open.length} unanswered…
        </Press>
      )}
      {canDecide && suggested > 0 && (
        <Press className="line" onPress={() => apply(filters, "suggestions")}>
          <WandSparkles />
          Review {suggested} suggestions…
        </Press>
      )}
    </>
  );
}

const symbols = {
  concept: Columns2,
  finding: CircleAlert,
  proposal: Image,
  change: Layers3,
  overview: PanelsTopLeft,
};

function useQueuePosition(current: Item | undefined, index: number, query: string, tab: QueueTab) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const port = list.current!;
    function restore() {
      if (!port.clientHeight) return;
      const active = port.querySelector<HTMLElement>("[aria-current]");
      if (query || !active) {
        port.scrollTop = 0;
        return;
      }
      const row = active.getBoundingClientRect();
      const top = Math.max(0, (port.clientHeight - row.height) / 2);
      port.scrollTop += row.top - port.getBoundingClientRect().top - top;
    }
    restore();
    // The desktop queue stays mounted while a narrow viewport hides it.
    const resize = new ResizeObserver(restore);
    resize.observe(port);
    return () => resize.disconnect();
  }, [current?.id, index, query, tab]);
  return list;
}

function rowStatus(session: Review, item: Item, state: Delivery, revisedApproval: boolean) {
  if (failed(state)) return state;
  const reply = session.reply(item);
  if (reply.decision === "defer") return "Saved for later";
  const source = session.sourceFinding(item);
  if (source && (reply.decision === "approve" || reply.decision === "discard")) {
    const text = decisionLabels(item, true);
    return reply.decision === "approve" ? text.approved : text.discarded;
  }
  if (reply.decision) return describe(reply, item);
  if (reply.request) return "Variants requested";
  if (session.requested(item)) return "Request sent";
  if (revisedApproval) return "Revised after approval";
  if (describe(reply)) return state === "Draft" ? "Draft note" : "Note added";
  if (item.revision > 1) return "Revised";
  return source
    ? [source.finding?.severity, "Proposed fix"].filter(Boolean).join(" · ")
    : item.finding?.severity || "New";
}

const tabIcons = { todo: Inbox, later: Clock3, done: CheckCheck };

export function Queue({
  session,
  groups,
  tab,
  onTab,
  current,
  activeFilters,
  openFilters,
  history,
  dark,
  toggle,
  go,
}: {
  session: Review;
  groups: ReturnType<typeof reviewQueue>;
  tab: QueueTab;
  onTab: (tab: QueueTab) => void;
  current?: Item;
  activeFilters: boolean;
  openFilters: () => void;
  history: () => void;
  dark: boolean;
  toggle: () => void;
  go: (item: Item) => void;
}) {
  const all = screens(session);
  const intro = session.snapshot.items.find((i) => i.kind === "overview");
  const size = groups.states.size;
  const rows = groups[tab];
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(all.length > 20);
  const input = useRef<HTMLInputElement>(null);
  const query = search.trim().toLowerCase();
  const visible = query ? rows.filter((item) => matches(session, item, query)) : rows;
  const list = useQueuePosition(
    current,
    rows.findIndex((item) => item.id === current?.id),
    query,
    tab,
  );
  useLayoutEffect(() => setSearch(""), [current?.id, tab]);
  const select = useCallback(
    (item: Item) => {
      setSearch("");
      go(item);
    },
    [go],
  );
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  let sent = 0,
    drafts = 0;
  for (const [item, state] of groups.states) {
    const title = session.screenTitle(item);
    if (seen.has(title)) duplicates.add(title);
    seen.add(title);
    if (state === "Sent") sent++;
    if (state === "Draft") drafts++;
  }
  const reviewed = groups.done.length;
  const total = activeFilters
    ? all.filter((i) => queueTab(session, i) === "done").length
    : reviewed;
  const showNext = tab === "todo" && !query;
  const title = tabs[tab];
  const count =
    rows.length + (tab === "todo" ? " left" : rows.length === 1 ? " screen" : " screens");
  const renderRow = (item: Item, next = false) => {
    const state = groups.states.get(item)!;
    const status = rowStatus(session, item, state, groups.reopened.has(item));
    const title = session.screenTitle(item);
    return (
      <QueueItem
        key={item.id}
        item={item}
        title={title}
        go={select}
        active={item.id === current?.id}
        next={next}
        duplicate={duplicates.has(title)}
        status={status}
        state={state}
      />
    );
  };
  return (
    <nav className="queue" aria-label="Review items">
      <div className="queue-head">
        <div className="brand">
          <ReedTile />
          Wedjat
        </div>
        <Press className="icon" label="History" onPress={history}>
          <History />
        </Press>
        <Press className="icon" onPress={toggle} label={dark ? "Light mode" : "Dark mode"}>
          {dark ? <Sun /> : <Moon />}
        </Press>
        <h2>{title}</h2>
        {all.length > 0 && (
          <>
            <Press
              className="icon"
              label={searching ? "Close search" : "Search screens"}
              onPress={() => {
                if (searching) setSearch("");
                else requestAnimationFrame(() => input.current?.focus());
                setSearching(!searching);
              }}
            >
              {searching ? <X /> : <Search />}
            </Press>
            <Press
              className={"icon " + (activeFilters ? "accent" : "")}
              label="Filter review"
              onPress={openFilters}
            >
              <ListFilter />
            </Press>
          </>
        )}
      </div>
      <div className="queue-progress">
        <div className="queue-summary">
          <small title={session.snapshot.review.title}>{session.snapshot.review.title}</small>
          <span>{count}</span>
        </div>
        {all.length > 0 && (
          <>
            <div className="counts sr-only">
              <span>
                {reviewed} of {size} reviewed
              </span>
              {!!groups.later.length && <span>{groups.later.length} later</span>}
              <span>
                {[sent && sent + " sent", drafts && drafts + (drafts === 1 ? " draft" : " drafts")]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            <progress max={size || 1} value={reviewed} aria-label="Review progress" />
          </>
        )}
        {activeFilters && (
          <Press onPress={openFilters} className="scope-tag">
            {total}/{all.length} overall · Filtered
            <ChevronDown />
          </Press>
        )}
      </div>
      {searching && (
        <div className="search queue-search">
          <Search />
          <input
            ref={input}
            type="search"
            autoComplete="off"
            enterKeyHint="go"
            aria-label="Find a screen"
            placeholder={"Search " + title.toLowerCase()}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" && search) {
                event.preventDefault();
                event.stopPropagation();
                setSearch("");
              } else if (event.key === "Enter" && query && visible.length) {
                event.preventDefault();
                select(visible[0]);
              }
            }}
          />
          <span aria-live="polite">
            {query && visible.length + (visible.length === 1 ? " match" : " matches")}
          </span>
          {search && (
            <Press
              className="icon"
              label="Clear search"
              onPress={() => {
                setSearch("");
                input.current?.focus();
              }}
            >
              <X />
            </Press>
          )}
        </div>
      )}
      <div className="queue-groups" ref={list} role="group" aria-label={title} tabIndex={-1}>
        {intro && !query && tab === "todo" && (
          <button
            className="queue-item overview-link"
            aria-current={current?.kind === "overview" ? "page" : undefined}
            title={intro.title}
            onClick={() => select(intro)}
          >
            <PanelsTopLeft />
            <span>Overview</span>
          </button>
        )}
        {showNext && visible.length > 0 && (
          <>
            <h3 className="up-next">Up next</h3>
            {renderRow(visible[0], true)}
            {visible.length > 1 && <h3>Remaining · {visible.length - 1}</h3>}
          </>
        )}
        {(showNext ? visible.slice(1) : visible).map((item) => renderRow(item))}
        {!visible.length && (
          <div className="queue-empty">
            {query ? <Search /> : <CircleCheck />}
            <h3>
              {query
                ? "No matches"
                : !all.length
                  ? "Waiting for the first screen"
                  : !size
                    ? "No matches. Change your filters."
                    : tab === "todo"
                      ? "All caught up"
                      : "Nothing here yet"}
            </h3>
            {!query && !!size && tab === "todo" && <small>Updated screens will return here.</small>}
          </div>
        )}
      </div>
      <div className="queue-footer">
        {(["todo", "later", "done"] as const).map((target) => {
          if (tab === target) return null;
          const Icon = tabIcons[target];
          return (
            <Press
              key={target}
              onPress={() => {
                onTab(target);
                list.current?.focus({ preventScroll: true });
              }}
            >
              <Icon />
              {tabs[target]} {groups[target].length}
            </Press>
          );
        })}
      </div>
    </nav>
  );
}

const QueueItem = memo(function QueueItem({
  item,
  title,
  go,
  active,
  next,
  duplicate,
  status,
  state,
}: {
  item: Item;
  title: string;
  go: (item: Item) => void;
  active: boolean;
  next: boolean;
  duplicate: boolean;
  status: string;
  state: Delivery;
}) {
  const Icon = symbols[item.kind];
  const alert = failed(state);
  const contextLine = duplicate ? context(item) : "";
  const deliveryLabel =
    state && !alert && status !== "Draft note" && status !== "Request sent" ? state : "";
  const subtitle = [item.section, contextLine, status, deliveryLabel].filter(Boolean).join(" · ");
  return (
    <button
      className="queue-item queue-screen"
      aria-current={active ? "page" : undefined}
      aria-label={[title, contextLine, status === "New" ? "" : status, deliveryLabel]
        .filter(Boolean)
        .join(" ")}
      aria-description={item.section}
      data-next={next || undefined}
      onClick={() => go(item)}
      title={title + " · " + subtitle}
    >
      <span className="queue-tile">
        <Icon />
      </span>
      <span className="queue-copy">
        <strong>{title}</strong>
        <small className={alert ? "error" : undefined}>{subtitle}</small>
      </span>
      {alert ? <CircleAlert className="queue-alert" /> : next ? <ArrowRight /> : <ChevronRight />}
    </button>
  );
});
