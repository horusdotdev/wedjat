import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Command, Draft, Item, Snapshot, Submission } from "../../src/contracts";
import {
  describe as describeFeedback,
  itemKey,
  Review,
  sameFeedback,
  type Execute,
} from "../../src/web/review";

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
const mark = {
  id: "pin",
  variantId: "blue",
  assetId: "a".repeat(64),
  x: 0.3,
  y: 0.2,
  width: 0,
  height: 0,
  text: "More space",
  offset: 0,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("sessionStorage", undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("reviewer queue", () => {
  it("retries the latest offline note privately and never offers the old version", async () => {
    const second = { ...draft, itemId: other.id };
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op !== "saveDraft") throw Error("unexpected command");
      if (cmd.draft.note === "First edit") throw Error("offline");
      return { ...draft, ...cmd.draft, version: 2 };
    });
    const session = new Review({ ...snapshot, drafts: [draft, second] }, execute as Execute);
    session.edit(item, { note: "First edit" });
    await session.flush(primary);
    session.edit(item, { note: "Latest edit", annotations: [mark] });
    await vi.advanceTimersByTimeAsync(500);
    expect(session.status(primary)).toBe("Save failed");
    expect(session.sendAllBlocked).toBe(true);
    expect(await session.prepareFeedback()).toEqual([second]);
    await session.submit([draft]);
    expect(execute).toHaveBeenCalledTimes(1);
    await Promise.all([session.flush(primary), session.flush(primary)]);
    expect(session.sendAllBlocked).toBe(false);
    expect(session.status(primary)).toBe("Saved");
    expect(session.feedbackCount).toBe(2);
    expect(session.sendable).toMatchObject([
      { note: "Latest edit", annotations: [mark], version: 2 },
      second,
    ]);
    expect(execute.mock.calls.map(([command]) => command.op)).toEqual(["saveDraft", "saveDraft"]);
  });

  it("checks a lost receipt without dispatching a superseded local edit", async () => {
    const batch = { retryKey: "original", entries: [draft] };
    const receipt: Submission = {
      id: "receipt",
      submittedAt: 3,
      author: draft.author,
      acknowledgedBy: [],
      cursor: 2,
      retryKey: batch.retryKey,
      entries: [{ ...draft, dirty: false, changed: ["note"] }],
    };
    const initial = { ...snapshot, drafts: [draft] };
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op !== "snapshot") throw Error("unexpected command");
      return initial;
    });
    const session = new Review(initial, execute as Execute);
    session.batch = batch;
    session.edit(item, { note: "Private replacement" });
    expect(await session.submit([])).toBeUndefined();
    expect(session.batch).toBe(batch);
    execute.mockResolvedValueOnce({ ...initial, cursor: 2, submissions: [receipt] });
    expect(await session.submit([])).toEqual(receipt);
    expect(session.batch).toBeUndefined();
    expect(session.reply(item).note).toBe("Private replacement");
    expect(execute.mock.calls.map(([command]) => command.op)).toEqual(["snapshot", "snapshot"]);
  });

  it("retires an undelivered batch only after the owner confirms the newer version", async () => {
    const updated = { ...draft, version: 2, note: "Private replacement" };
    const execute = vi.fn(async () => ({ ...snapshot, drafts: [updated], cursor: 2 }));
    const session = new Review({ ...snapshot, drafts: [updated] }, execute as Execute);
    session.batch = { retryKey: "original", entries: [draft] };
    expect(await session.submit([])).toBeUndefined();
    expect(execute).toHaveBeenCalledExactlyOnceWith({ op: "snapshot" });
    expect(session.batch).toBeUndefined();
    expect(session.sendable).toEqual([updated]);
  });

  it("keeps local typing and a refreshed tag deletion separate until conflict resolution", async () => {
    const base = { note: draft.note, annotations: [mark] };
    const latest = { ...draft, version: 2, decision: "approve" as const };
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op === "snapshot") return { ...snapshot, drafts: [latest], cursor: 2 };
      if (cmd.op === "saveDraft") return { ...latest, ...cmd.draft, version: 3 };
      throw Error("unexpected command");
    });
    const session = new Review(
      { ...snapshot, drafts: [{ ...draft, ...base }] },
      execute as Execute,
    );
    await session.refresh();
    const local = { ...base, note: draft.note + "你" };
    session.edit(item, local, base);
    expect(session.status(primary)).toBe("Conflict");
    expect(session.pending.get(primary)).toMatchObject({
      draft: { ...local, decision: "approve" },
      conflict: latest,
    });
    await session.flush(primary);
    await vi.advanceTimersByTimeAsync(500);
    expect(await session.prepareFeedback()).toEqual([]);
    expect(execute).toHaveBeenCalledTimes(1);
    session.resolve(primary, true);
    await vi.advanceTimersByTimeAsync(1);
    expect(execute).toHaveBeenLastCalledWith({
      op: "saveDraft",
      draft: { itemId: item.id, revision: 1, version: 2, decision: "approve", ...local },
    });
  });

  it("accepts a version bump and decision while the note and tags are unchanged", async () => {
    const latest = { ...draft, version: 2, decision: "approve" as const, annotations: [mark] };
    const execute = vi.fn(async () => ({ ...latest, note: "New", version: 3 }));
    const session = new Review({ ...snapshot, drafts: [latest] }, execute as Execute);
    const { offset, ...fields } = mark;
    const base = { note: draft.note, annotations: [{ offset, ...fields }] };
    session.edit(item, { note: "New", annotations: [mark] }, base);
    await session.flush(primary);
    expect(session.status(primary)).toBe("Saved");
    expect(session.reply(item)).toMatchObject({
      note: "New",
      decision: "approve",
      annotations: [mark],
    });
  });

  it("autosaves a single note with inline positions, including blank text and equal offsets", async () => {
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op !== "saveDraft") throw Error("not a save");
      const { annotations, ...fields } = cmd.draft;
      return {
        ...fields,
        author: "reader",
        dirty: true,
        updatedAt: 1,
        version: fields.version + 1,
        annotations: annotations?.map(({ offset, ...a }) => ({ offset, ...a })),
      };
    });
    const session = new Review(snapshot, execute as Execute);
    const annotations = [
      { ...mark, offset: 1 },
      { ...mark, id: "two", offset: 1 },
    ];
    session.edit(item, { note: " ", annotations });
    const entries = await session.prepareFeedback();
    expect(entries).toMatchObject([{ note: " ", annotations }]);
    expect(describeFeedback({ annotations: [mark] })).toBe("Note added");
    session.edit(item, { note: " ", annotations });
    expect(session.pending.size).toBe(0);
    session.edit(item, { note: " ", annotations: [...annotations].reverse() });
    expect(session.stale(entries![0])).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(session.reply(item).annotations?.map((a) => a.id)).toEqual(["two", "pin"]);
    session.edit(item, { note: "", annotations: [] });
    expect(session.reply(item).annotations).toBeUndefined();
    expect(session.reply(item).note).toBeUndefined();
    expect(sameFeedback({}, { annotations: [] })).toBe(true);
  });

  it("recovers pending annotations, distinguishes conflicts, and carries sent marks into a decision", async () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => memory.get(key),
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    const remote = { ...draft, note: undefined, annotations: [{ ...mark, text: "Less space" }] };
    const stalled = Promise.withResolvers<Snapshot>();
    const execute = vi.fn(async (cmd: Command) => {
      if (cmd.op === "snapshot") return stalled.promise;
      if (cmd.op === "saveDraft") return { ...remote, ...cmd.draft, version: 2 };
      if (cmd.op === "submit")
        return {
          author: draft.author,
          retryKey: cmd.retryKey,
          id: "one",
          entries: [
            { ...remote, annotations: [mark], version: 2, dirty: false, changed: ["annotations"] },
          ],
        };
      throw Error("unexpected command");
    });
    const first = new Review(snapshot, execute as Execute);
    first.edit(item, { note: "", annotations: [mark] });
    vi.clearAllTimers();
    const session = new Review({ ...snapshot, drafts: [remote] }, execute as Execute);
    expect(session.pending.get(primary)?.conflict).toEqual(remote);
    expect(session.reply(item).annotations).toEqual([mark]);
    session.resolve(primary, true);
    const entries = await session.prepareFeedback();
    expect(entries).toMatchObject([{ annotations: [mark], version: 2 }]);
    await session.submit(entries!);
    session.edit(item, { decision: "approve" });
    expect(session.reply(item)).toMatchObject({ decision: "approve", annotations: [mark] });
  });

  it("recognizes a saved deletion after losing the response with only whitespace left", async () => {
    const saved = { ...draft, note: " ", annotations: [mark] };
    const cleared = { ...draft, note: undefined, version: 2 };
    const session = new Review({ ...snapshot, drafts: [saved] }, async () => {
      throw { status: 409, details: { current: cleared } };
    });
    session.edit(item, { note: " ", annotations: [] });
    expect(await session.prepareFeedback()).toEqual([cleared]);
    expect(session.pending.size).toBe(0);
  });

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
