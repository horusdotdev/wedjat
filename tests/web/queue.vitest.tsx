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
