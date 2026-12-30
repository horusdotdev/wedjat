import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command, Draft, Item, Snapshot, Submission } from "../../src/contracts";
import { itemKey, Review, type Execute } from "../../src/web/review";

const item: Item = {
  id: "checkout",
  title: "Checkout",
  kind: "proposal",
  section: "Review",
  scope: {},
  variants: [],
  revision: 1,
  producer: "builder",
  publishedAt: 1,
};
const other: Item = { ...item, id: "profile" };
const draft: Draft = {
  itemId: item.id,
  revision: 1,
  version: 1,
  author: "reader",
  dirty: true,
  updatedAt: 2,
  note: "Saved earlier",
};
const snapshot: Snapshot = {
  review: { id: "review", title: "Review" },
  items: [item, other],
  drafts: [],
  principal: { author: "reader", roles: ["view", "feedback", "decide"] },
  submissions: [],
  cursor: 1,
};
const primary = itemKey(item);
const secondary = itemKey(other);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("sessionStorage", undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("reviewer queue", () => {
  it("waits for a running save, includes the last edit and leaves later drafts private", async () => {
    const slow = Promise.withResolvers<Draft>();
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op !== "saveDraft") throw Error("not a save");
      if (cmd.draft.itemId === item.id && cmd.draft.version === 0) return slow.promise;
      return { ...draft, ...cmd.draft, version: cmd.draft.version + 1 };
    });
    const session = new Review(snapshot, execute as Execute);
    session.edit(item, { note: "one" });
    void session.flush(primary);
    session.edit(item, { note: "two" });
    expect(session.feedbackCount).toBe(1);
    const preparing = session.prepareFeedback();
    expect(session.sending).toBe(true);
    expect(await session.prepareFeedback()).toBeUndefined();
    session.edit(other, { note: "later" });
    await session.flush(secondary);
    slow.resolve({ ...draft, note: "one" });
    expect(await preparing).toMatchObject([{ itemId: item.id, version: 2, note: "two" }]);
    expect(session.feedbackCount).toBe(2);
    expect(session.sending).toBe(false);
  });

  it("stops a send when a pending save conflicts and keeps the remaining draft eligible", async () => {
    const execute = vi.fn(async () => {
      throw { status: 409, details: { current: draft } };
    });
    const second = { ...draft, itemId: other.id };
    const session = new Review({ ...snapshot, drafts: [second] }, execute as Execute);
    session.edit(item, { note: "Local edit" });
    expect(session.feedbackCount).toBe(2);
    expect(await session.prepareFeedback()).toBeUndefined();
    expect(session.submitError).toContain("could not be saved");
    expect(session.status(primary)).toBe("Conflict");
    expect(session.feedbackCount).toBe(1);
    expect(await session.prepareFeedback()).toEqual([second]);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("serializes saves for one target while other items can complete", async () => {
    const slow = Promise.withResolvers<Draft>();
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op !== "saveDraft") throw Error("not a save");
      if (cmd.draft.itemId === item.id && cmd.draft.version === 0) return slow.promise;
      return { ...draft, ...cmd.draft, version: cmd.draft.version + 1 };
    });
    const session = new Review(snapshot, execute as Execute);
    session.edit(item, { note: "one" });
    await vi.advanceTimersByTimeAsync(200);
    session.edit(item, { decision: "approve" });
    session.edit(item, { note: "two" });
    session.edit(other, { note: "elsewhere" });
    await vi.advanceTimersByTimeAsync(200);
    expect(session.status(primary)).toBe("Saving…");
    expect(session.status(secondary)).toBe("Saved");
    slow.resolve({ ...draft, note: "one" });
    await vi.advanceTimersByTimeAsync(10);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(execute).toHaveBeenLastCalledWith({
      op: "saveDraft",
      draft: { itemId: item.id, revision: 1, version: 1, note: "two", decision: "approve" },
    });
    expect(session.status(primary)).toBe("Saved");
  });

  it("restores local saves after a reload and requires a conflict choice", async () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => memory.get(key),
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    const execute = vi.fn(async () => ({ ...draft, version: 2, note: "Local" })) as Execute;
    const first = new Review(snapshot, execute);
    first.edit(item, { note: "Local" });
    vi.clearAllTimers();
    const next = new Review({ ...snapshot, drafts: [draft] }, execute);
    expect(next.reply(item).note).toBe("Local");
    expect(next.pending.get(primary)?.conflict?.note).toBe(draft.note);
    expect(next.sendable).toEqual([]);
    next.resolve(primary, true);
    await vi.advanceTimersByTimeAsync(1);
    expect(execute).toHaveBeenCalledWith({
      op: "saveDraft",
      draft: { itemId: item.id, revision: 1, version: 1, note: "Local" },
    });
    expect(memory.size).toBe(0);
  });

  it("consumes a variant request once and retains the original note on the next edit", async () => {
    const requested = { ...draft, request: { text: "Two more", count: 2 } };
    const receipt: Submission = {
      id: "one",
      submittedAt: 3,
      author: draft.author,
      acknowledgedBy: [],
      cursor: 2,
      retryKey: "key",
      entries: [{ ...requested, changed: ["request", "note"] }],
    };
    const stalled = Promise.withResolvers<Snapshot>();
    const execute = vi.fn(async (cmd: Command) =>
      cmd.op === "submit" ? receipt : stalled.promise,
    );
    const session = new Review({ ...snapshot, drafts: [requested] }, execute as Execute);
    await session.submit(session.sendable);
    expect(session.sendable).toEqual([]);
    session.edit(item, { decision: "approve" });
    expect(session.reply(item)).toEqual({
      itemId: item.id,
      revision: 1,
      version: 2,
      note: draft.note,
      decision: "approve",
    });
    expect(receipt.entries[0].request?.count).toBe(2);
  });

  it("rejects a stale confirmed batch and identifies the still-sendable entry", async () => {
    const second = { ...draft, itemId: other.id };
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op === "snapshot") return { ...snapshot, drafts: [draft, second] };
      throw { status: 409, code: "conflict", details: { conflicts: [draft] } };
    });
    const session = new Review({ ...snapshot, drafts: [draft, second] }, execute as Execute);
    await session.submit(session.sendable);
    expect(session.batch).toBeUndefined();
    expect(session.stale(draft)).toBe(true);
    expect(session.stale(second)).toBe(false);
    expect(session.submitError).toContain("Uncheck");
  });
});
