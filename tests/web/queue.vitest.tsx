import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { expect, it, vi } from "vitest";
import type { Draft, Item } from "../../src/contracts";
import {
  adjacent,
  filtered,
  isOpen,
  Queue,
  reviewQueue,
  queueTab,
  type QueueTab,
} from "../../src/web/queue";
import { itemKey, Review } from "../../src/web/review";

const items: Item[] = ["cart", "shipping", "payment", "confirmation"].map((id) => ({
  id,
  title: id,
  section: "Checkout",
  kind: "proposal",
  revision: 1,
  scope: {},
  producer: "builder",
  publishedAt: 1,
  variants: [],
}));

function render(session: Review, tab: QueueTab = "todo") {
  const markup = renderToStaticMarkup(
    <Queue
      session={session}
      groups={reviewQueue(session, filtered(session, {}))}
      tab={tab}
      onTab={vi.fn()}
      go={vi.fn()}
      openFilters={vi.fn()}
      activeFilters={false}
      history={vi.fn()}
      dark={false}
      toggle={vi.fn()}
    />,
  );
  return parseHTML(markup).document;
}

it("steps from a pinned older revision in both directions and wraps only to another match", () => {
  const [cart, shipping, payment, confirmation] = items;
  const pinned = { ...shipping, revision: 0 };
  const rows = [cart, payment, confirmation];
  expect(adjacent(items, rows, pinned, 1)).toBe(payment);
  expect(adjacent(items, rows, pinned, -1)).toBe(cart);
  expect(adjacent(items, rows, cart, -1)).toBe(confirmation);
  expect(adjacent(items, [cart], confirmation, 1)).toBe(cart);
  expect(adjacent(items, [cart], cart, 1)).toBeUndefined();
  expect(adjacent(items, [], pinned, 1)).toBeUndefined();
});

it("keeps decisions and progress separate from partial delivery, clean saves, and errors", () => {
  const drafts: Draft[] = items.map(({ id }, index) => ({
    itemId: id,
    revision: 1,
    version: 1,
    author: "reader",
    updatedAt: 1,
    dirty: index === 1 || index === 2,
    decision: index === 3 ? undefined : "approve",
  }));
  const session = new Review(
    {
      review: { id: "review", title: "Test" },
      principal: { author: "reader", roles: ["view", "feedback", "decide"] },
      cursor: 1,
      items,
      drafts,
      submissions: [
        {
          id: "partial",
          author: "reader",
          submittedAt: 1,
          retryKey: "partial",
          cursor: 1,
          entries: [{ ...drafts[0], changed: ["decision"] }],
          acknowledgedBy: [],
        },
      ],
    },
    vi.fn(),
  );
  const doc = render(session);
  expect(doc.querySelector(".counts")?.textContent).toContain("3 of 4 reviewed");
  expect(doc.querySelector(".counts")?.textContent).toContain("1 sent · 2 drafts");
  expect(doc.querySelector(".queue-summary")?.textContent).toContain("1 left");
  expect(doc.querySelector(".queue-footer")?.textContent).toContain("Done 3");
  expect(doc.querySelectorAll(".queue-screen")).toHaveLength(1);
  expect(doc.querySelector("[data-next]")?.getAttribute("aria-label")).toBe("confirmation");
  expect(
    [...render(session, "done").querySelectorAll(".queue-screen")].map((row) =>
      row.getAttribute("aria-label"),
    ),
  ).toEqual(["cart Approved Sent", "shipping Approved Draft", "payment Approved Draft"]);
  expect(filtered(session, { progress: "Unsent" })).toEqual(items.slice(1, 3));
  session.pending.set(itemKey(items[0]), { draft: drafts[0], error: "Offline" });
  session.pending.set(itemKey(items[1]), { draft: drafts[1], conflict: drafts[1] });
  const failed = render(session);
  expect(failed.querySelector(".counts")?.textContent).toContain("1 of 4 reviewed");
  const rows = failed.querySelectorAll(".queue-item");
  expect(rows[0].textContent).toContain("Save failed");
  expect(rows[1].textContent).toContain("Conflict");
  expect(failed.querySelectorAll(".queue-alert")).toHaveLength(2);
  expect(reviewQueue(session, items).done).toEqual([items[2]]);
  expect(filtered(session, { progress: "Open" })).toEqual([items[0], items[1], items[3]]);
});

function draft(item: Item, fields: Partial<Draft>): Draft {
  return {
    itemId: item.id,
    revision: item.revision,
    version: 1,
    author: "reader",
    updatedAt: 1,
    dirty: true,
    ...fields,
  };
}

function review(rows: Item[], drafts: Draft[], decide = true) {
  return new Review(
    {
      review: { id: "review", title: "Test" },
      principal: {
        author: "reader",
        roles: decide ? ["view", "feedback", "decide"] : ["view", "feedback"],
      },
      cursor: 1,
      items: rows,
      drafts,
      submissions: [],
    },
    vi.fn(),
  );
}

it("puts failures and revised approvals ahead of new work, preserving order within each group", () => {
  const [cart, shipping, payment, confirmation] = items;
  const intro: Item = { ...cart, id: "overview", kind: "overview" };
  const revised = { ...shipping, revision: 2 };
  const reopened = { ...confirmation, revision: 2 };
  const screens = [intro, cart, revised, payment, reopened];
  const session = review(screens, [draft(confirmation, { decision: "approve" })]);
  session.pending.set(itemKey(payment), {
    draft: draft(payment, { decision: "defer" }),
    error: "Offline",
  });
  expect(reviewQueue(session, screens).todo).toEqual([payment, reopened, revised, cart]);
  expect(reviewQueue(session, screens).later).toEqual([]);
  const doc = render(session);
  expect(doc.querySelector(".overview-link")?.textContent).toBe("Overview");
  expect(doc.querySelector(".up-next")?.textContent).toBe("Up next");
  expect(doc.querySelector("[data-next]")?.textContent).toContain("Save failed");
  expect(doc.querySelector(".queue-groups")?.textContent).toContain("Remaining · 3");
  expect(doc.querySelectorAll(".queue-screen")[1].textContent).toContain(
    "Checkout · Revised after approval",
  );
  session.pending.clear();
  expect(reviewQueue(session, screens).todo).toEqual([reopened, revised, cart, payment]);
});

it("keeps notes open for decisions, protects bulk edits, and separates Later from Done", () => {
  const [cart, shipping, payment, confirmation] = items;
  const drafts = [
    draft(cart, { note: "Check spacing" }),
    draft(shipping, { decision: "defer" }),
    draft(payment, { decision: "discard" }),
    draft(confirmation, { request: { text: "One more", count: 1 } }),
  ];
  const session = review(items, drafts);
  expect(reviewQueue(session, items).todo).toEqual([cart]);
  expect(reviewQueue(session, items).later).toEqual([shipping]);
  expect(reviewQueue(session, items).done).toEqual([payment, confirmation]);
  expect(filtered(session, { progress: "Open" })).toEqual([cart]);
  expect(filtered(session, { progress: "Deferred" })).toEqual([shipping]);
  expect(isOpen(session, cart)).toBe(false);
  expect(queueTab(review(items, drafts, false), cart)).toBe("done");
  const doc = render(session, "later");
  expect(doc.querySelector(".queue-screen")?.textContent).toContain("Saved for later");
  expect(doc.querySelector(".queue-footer")?.textContent).toContain("To review 1");
  expect(doc.querySelector(".queue-footer")?.textContent).toContain("Done 2");
  expect(render(session).querySelector(".queue-screen")?.textContent).toContain("Draft note");
  session.pending.set(itemKey(cart), {
    draft: draft(cart, { decision: "choose", choices: ["default"] }),
  });
  expect(render(session).querySelector(".queue-empty")?.textContent).toContain("All caught up");
});

const issue: Item = {
  ...items[0],
  title: "Cómo jugar",
  kind: "finding",
  finding: {
    severity: "high",
    heuristic: "Visibility",
    evidence: "Instructions obscure the start button.",
    recommendation: "Move instructions above the control.",
    verify: "Start a game.",
  },
};
const fix: Item = {
  ...items[1],
  title: "Cómo jugar · Comparación",
  kind: "change",
  sourceId: issue.id,
  publishedAt: 2,
};

it("uses the fix as the only target and retains the finding title, priority and searchable evidence", () => {
  const session = review([issue, fix], []);
  expect(session.screenTarget(issue)).toBe(fix);
  expect(session.sourceFinding(fix)).toBe(issue);
  expect(reviewQueue(session, session.snapshot.items).todo).toEqual([fix]);
  for (const query of ["start button", "Comparación", issue.id, "Cómo jugar"]) {
    expect(filtered(session, { query, severity: "high" })).toEqual([fix]);
  }
  expect(filtered(session, { severity: "low" })).toEqual([]);
  const doc = render(session);
  expect(doc.querySelectorAll(".queue-screen")).toHaveLength(1);
  expect(doc.querySelector(".queue-screen strong")?.textContent).toBe(issue.title);
  expect(doc.querySelector(".counts")?.textContent).toContain("0 of 1 reviewed");
  expect(doc.querySelector(".queue-screen")?.textContent).toContain("high · Proposed fix");
});

it("labels contradictory legacy decisions separately and lets only the change count as done", () => {
  const old = draft(issue, { decision: "discard", dirty: false });
  const approval = draft(fix, { decision: "approve", dirty: false });
  const session = review([issue, fix], [old, approval]);
  const doc = render(session, "done");
  expect(doc.querySelectorAll(".queue-screen")).toHaveLength(1);
  expect(doc.querySelector(".queue-screen")?.textContent).toContain("Fix approved");
  expect(doc.querySelector(".counts")?.textContent).toContain("1 of 1 reviewed");
  expect(session.reply(issue)).toEqual(old);
  expect(session.reply(fix)).toEqual(approval);
  expect(session.sendable).toHaveLength(0);
  expect(reviewQueue(review([issue, fix], [old]), [issue, fix]).todo).toEqual([fix]);
});

it("preserves source drafts, unsent decisions, conflicts and pending delivery without retargeting them", () => {
  const note = draft(issue, { note: "My draft" });
  const session = review([issue, fix], [note]);
  expect(session.screenTarget(issue)).toBe(issue);
  expect(session.sendable).toEqual([note]);
  expect(filtered(session, { progress: "Unsent" })).toEqual([issue]);
  expect(reviewQueue(session, [issue, fix]).todo).toEqual([issue, fix]);
  session.drafts.clear();
  session.pending.set(itemKey(issue), { draft: note, conflict: null });
  expect(reviewQueue(session, [fix, issue]).todo).toEqual([issue, fix]);
  expect(render(session).querySelector(".queue-screen")?.textContent).toContain("Conflict");
  session.pending.clear();
  session.batch = { retryKey: "retry", entries: [note] };
  expect(session.screenTarget(issue)).toBe(issue);
  session.batch = undefined;
  expect(session.screenTarget(issue)).toBe(fix);
  const approved = draft(issue, { decision: "approve" });
  expect(review([issue, fix], [approved]).screenTarget(issue)).toBe(issue);
});

it("does not collapse a revised finding, an unrelated proposal or a grant restricted to one item", () => {
  const revised = { ...issue, revision: 2, publishedAt: 3 };
  const approved = draft(fix, { decision: "approve", dirty: false });
  const session = review([revised, fix], [approved]);
  expect(session.sourceFinding(fix)).toBeUndefined();
  expect(filtered(session, { progress: "Open" })).toEqual([revised]);
  for (const rows of [
    [issue],
    [fix],
    [items[0], fix],
    [issue, { ...fix, sourceId: undefined }],
    [issue, { ...fix, kind: "proposal" as const }],
  ]) {
    const s = review(rows, []);
    expect(filtered(s, {})).toEqual(rows);
    expect(s.sourceFinding(fix)).toBeUndefined();
  }
});

it("keeps every explicitly linked fix actionable, selecting the first unanswered one on a finding link", () => {
  const second = { ...fix, id: "next", title: "Different fix" };
  const session = review([issue, fix, second], [draft(fix, { decision: "discard" })]);
  expect(session.screenTarget(issue)).toBe(second);
  expect(filtered(session, {})).toEqual([fix, second]);
  expect(session.screenTitle(fix)).toBe(fix.title);
  expect(session.screenTitle(second)).toBe(second.title);
  expect(render(session, "done").querySelector(".queue-screen")?.textContent).toContain(
    "Fix rejected",
  );
});

it("flags a pending finding dismissal sent together with the fix approval for confirmation", () => {
  const dismissal = draft(issue, { decision: "discard" });
  const approval = draft(fix, { decision: "approve" });
  const session = review([issue, fix], [dismissal, approval]);
  expect(session.conflictingFix(session.sendable)).toBe(issue);
  expect(session.conflictingFix([approval])).toBeUndefined();
  expect(session.conflictingFix([dismissal, { ...approval, decision: "discard" }])).toBeUndefined();
  expect(session.conflictingFix([dismissal, { ...approval, revision: 0 }])).toBeUndefined();
  session.batch = { retryKey: "retry", entries: [dismissal, approval] };
  expect(session.conflictingFix(session.batch.entries)).toBeUndefined();
});
