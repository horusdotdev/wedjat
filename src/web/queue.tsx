import { memo } from "react";
import {
  CalendarClock,
  Check,
  ChevronDown,
  CircleAlert,
  Columns2,
  Eye,
  History,
  Image,
  Layers3,
  ListFilter,
  Moon,
  PanelsTopLeft,
  Search,
  Sun,
  WandSparkles,
} from "lucide-react";
import type { Item } from "../contracts";
import { context, describe, dimensions, itemKey, viewport, type Review } from "./review";
import { Press } from "./controls";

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
const isScreen = (item: Item) => item.kind !== "overview";

function value(item: Item, key: (typeof scopeKeys)[number]) {
  if (key === "viewport") return viewport(item.scope);
  if (key === "revision") return "r" + item.revision;
  if (key === "section") return item.section;
  if (key === "severity") return item.finding?.severity;
  return item.scope[key];
}
export const isReviewed = (session: Review, item: Item) => {
  const reply = session.reply(item);
  return reply.decision !== "defer" && (!!describe(reply) || session.requested(item));
};
export const isOpen = (session: Review, item: Item) =>
  !describe(session.reply(item)) && !session.requested(item);
export function filtered(session: Review, filters: Filters): Item[] {
  const query = filters.query?.trim().toLowerCase();
  return session.snapshot.items.filter((item) => {
    // The introduction stays available outside the filtered screen queue.
    if (!isScreen(item)) return false;
    if (
      query &&
      ![item.id, item.title, item.section, item.question, context(item)]
        .join(" ")
        .toLowerCase()
        .includes(query)
    )
      return false;
    if (scopeKeys.some((key) => filters[key] && filters[key] !== value(item, key))) return false;
    const reply = session.reply(item);
    switch (filters.progress) {
      case "Open":
        return isOpen(session, item);
      case "Reviewed":
        return isReviewed(session, item);
      case "Deferred":
        return reply.decision === "defer";
      case "Approved":
        return reply.decision === "approve";
      case "Unsent":
        return ["Saving…", "Saved", "Conflict", "Save failed"].includes(
          session.status(itemKey(item)),
        );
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
  const all = session.snapshot.items.filter(isScreen),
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
            : [...new Set(all.map((i) => value(i, key)).filter(Boolean))].sort();
        if (
          !values.length ||
          (values.length === 1 &&
            !filters[key] &&
            all.every((i) => key !== "progress" && value(i, key)))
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
export function Queue({
  session,
  items,
  current,
  activeFilters,
  openFilters,
  history,
  dark,
  toggle,
  go,
}: {
  session: Review;
  items: Item[];
  current?: Item;
  activeFilters: boolean;
  openFilters: () => void;
  history: () => void;
  dark: boolean;
  toggle: () => void;
  go: (item: Item) => void;
}) {
  const all = session.snapshot.items.filter(isScreen);
  const intro = session.snapshot.items.find((i) => i.kind === "overview");
  const groups = new Map<string, Item[]>();
  const titles = new Map<string, Set<string>>();
  const duplicates = new Set<string>();
  for (const item of items) {
    if (!groups.has(item.section)) {
      groups.set(item.section, []);
      titles.set(item.section, new Set());
    }
    const seen = titles.get(item.section)!;
    if (seen.has(item.title)) duplicates.add(item.title);
    seen.add(item.title);
    groups.get(item.section)!.push(item);
  }
  const reviewed = items.filter((i) => isReviewed(session, i)).length;
  const deferred = items.filter((i) => session.reply(i).decision === "defer").length;
  const total = all.filter((i) => isReviewed(session, i)).length;
  const prior = new Set([...session.drafts.values()].map((d) => d.itemId));
  return (
    <nav className="queue" aria-label="Review items">
      <div className="brand">
        <span>
          <Eye />
        </span>
        Wedjat
      </div>
      <div className="progress">
        <div className="progress-top">
          <h2>{session.snapshot.review.title}</h2>
          {all.length > 0 && (
            <Press
              className={"icon " + (activeFilters ? "accent" : "")}
              label="Filter review"
              onPress={openFilters}
            >
              <ListFilter />
            </Press>
          )}
        </div>
        {all.length > 0 && (
          <>
            <div className="counts">
              <span>
                {reviewed} of {items.length} reviewed
              </span>
              {!!deferred && <span>{deferred} later</span>}
            </div>
            <progress max={items.length || 1} value={reviewed} aria-label="Review progress" />
          </>
        )}
        {activeFilters && (
          <Press onPress={openFilters} className="scope-tag">
            {total}/{all.length} overall · Filtered
            <ChevronDown />
          </Press>
        )}
      </div>
      <div className="queue-groups">
        {intro && (
          <button
            className="queue-item overview-link"
            aria-current={current?.kind === "overview" ? "page" : undefined}
            title={intro.title}
            onClick={() => go(intro)}
          >
            <PanelsTopLeft />
            <span>Overview</span>
          </button>
        )}
        {[...groups].map(([section, rows]) => (
          <section key={section}>
            <h3>{section}</h3>
            {rows.map((item) => {
              const reply = session.reply(item),
                active = item.id === current?.id;
              const status = session.status(itemKey(item));
              const alert = status === "Conflict" || status === "Save failed";
              const text = alert
                ? status
                : describe(reply, item) ||
                  (item.revision > 1 && prior.has(item.id)
                    ? "Changed"
                    : item.finding?.severity || "");
              const duplicate = duplicates.has(item.title);
              const subtitle = [
                duplicate ? context(item) : "",
                text,
                session.requested(item) ? "Request sent" : "",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <QueueItem
                  key={item.id}
                  item={item}
                  go={go}
                  active={active}
                  deferred={reply.decision === "defer"}
                  reviewed={isReviewed(session, item)}
                  subtitle={subtitle}
                  alert={alert}
                />
              );
            })}
          </section>
        ))}
        {!items.length && (activeFilters || !intro) && (
          <p className="muted">
            {activeFilters ? "No matches. Change your filters." : "Waiting for the first screen."}
          </p>
        )}
      </div>
      <div className="queue-footer">
        <Press onPress={history}>
          <History />
          History
        </Press>
        <Press className="icon" onPress={toggle} label={dark ? "Light mode" : "Dark mode"}>
          {dark ? <Sun /> : <Moon />}
        </Press>
      </div>
    </nav>
  );
}

const QueueItem = memo(function QueueItem({
  item,
  go,
  active,
  deferred,
  reviewed,
  subtitle,
  alert,
}: {
  item: Item;
  go: (item: Item) => void;
  active: boolean;
  deferred: boolean;
  reviewed: boolean;
  subtitle: string;
  alert: boolean;
}) {
  const Icon = symbols[item.kind];
  return (
    <button
      className="queue-item"
      aria-current={active ? "page" : undefined}
      onClick={() => go(item)}
      title={item.title + " · " + context(item)}
    >
      <Icon />
      <span>
        {item.title}
        {subtitle && <small className={alert ? "error" : ""}>{subtitle}</small>}
      </span>
      {deferred ? (
        <CalendarClock />
      ) : (
        <span className={"status-dot" + (reviewed ? " done" : "")}>{reviewed && <Check />}</span>
      )}
    </button>
  );
});
