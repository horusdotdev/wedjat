import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Command, Item, Snapshot } from "../../src/contracts";
import { itemKey, Journal, Review, type Execute, type Reply } from "../../src/web/review";

const first: Item = {
  id: "first",
  title: "First",
  kind: "proposal",
  revision: 1,
  variants: [],
  producer: "builder",
  publishedAt: 1,
  scope: {},
  section: "Review",
};
const second = { ...first, id: "second" };
const full: Snapshot = {
  review: { id: "review", title: "Review" },
  principal: { author: "reader", roles: ["view", "feedback", "decide"] },
  items: [first, second],
  drafts: [],
  submissions: [],
  cursor: 1,
};
const narrow: Snapshot = {
  ...full,
  principal: { ...full.principal, itemIds: [first.id] },
  items: [first],
};
const note = (item: Item): Reply => ({
  itemId: item.id,
  revision: 1,
  version: 1,
  note: "Private " + item.id,
});
const batch = { retryKey: "original", entries: [note(first), note(second)] };
const state = {
  edits: [[itemKey(second), { draft: note(second) }]],
  batch,
} satisfies ReturnType<Journal["load"]>;
const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

test("an excluded offline edit survives opening a narrower invitation in the same tab", async () => {
  const execute = vi.fn(async () => {
    throw Error("offline");
  });
  const original = new Review(full, execute);
  original.edit(second, { note: "Unsaved" });
  await original.flush(itemKey(second));
  expect(new Review(narrow, execute).pending.size).toBe(0);
  const reopened = new Review(full, execute);
  expect(reopened.reply(second).note).toBe("Unsaved");
  reopened.retry();
  expect(execute).toHaveBeenCalledTimes(2);
});

test("narrow and original invitations retain independent edits and intact retry batches", async () => {
  const execute = vi.fn(async (_command: Command) => {
    throw Error("offline");
  });
  new Journal(full).store(state);
  const restricted = new Review(narrow, execute);
  expect(restricted.pending.size).toBe(0);
  expect(restricted.batch).toBeUndefined();
  restricted.retry();
  await restricted.submit([]);
  expect(execute).not.toHaveBeenCalled();

  restricted.edit(first, { note: "From narrow invitation" });
  await restricted.flush(itemKey(first));
  const reopened = new Review(full, execute);
  expect(reopened.reply(second).note).toBe(note(second).note);
  expect(reopened.batch).toEqual(batch);
  await reopened.submit([]);
  expect(execute).toHaveBeenCalledWith({
    op: "submit",
    retryKey: batch.retryKey,
    entries: batch.entries.map(({ itemId, revision, version }) => ({ itemId, revision, version })),
  });
  expect(new Review(narrow, execute).reply(first).note).toBe("From narrow invitation");
});

test("view-only access cannot recover, write, or flush the author's private work", async () => {
  new Journal(full).store(state);
  const before = [...storage];
  const execute = vi.fn(async () => {
    throw Error("unexpected command");
  });
  const reader = new Review({ ...full, principal: { author: "reader", roles: ["view"] } }, execute);
  expect(reader.reply(second).note).toBeUndefined();
  expect(reader.pending.size).toBe(0);
  expect(reader.batch).toBeUndefined();
  reader.edit(second, { note: "overwrite" });
  reader.retry();
  await reader.flush(itemKey(second));
  await reader.submit([]);
  expect(execute).not.toHaveBeenCalled();
  expect([...storage]).toEqual(before);
  expect(new Journal(full).load()).toEqual(state);
});

test("scope follows the allow-list and decision rights across reissues and new items", () => {
  const scoped = { ...full, principal: { ...full.principal, itemIds: [first.id, second.id] } };
  new Journal(scoped).store(state);
  const reordered = { ...scoped.principal, itemIds: [second.id, first.id] };
  expect(new Journal({ ...full, principal: reordered }).load()).toEqual(state);
  expect(
    new Journal({ ...full, principal: { ...reordered, roles: ["view", "feedback"] } }).load(),
  ).toEqual({ edits: [] });
  new Journal(full).store(state);
  expect(
    new Journal({ ...full, items: [...full.items, { ...first, id: "third" }] }).load(),
  ).toEqual(state);
});

test("a legacy journal migrates only when every entry is accessible", () => {
  const key = 'wedjat:pending:["review","reader"]';
  storage.set(key, JSON.stringify({ edits: [], batch }));
  const execute = vi.fn(async () => {
    throw Error("offline");
  });
  expect(new Review(narrow, execute).batch).toBeUndefined();
  expect(storage.get(key)).toBe(JSON.stringify({ edits: [], batch }));
  expect(new Review(full, execute).batch).toEqual(batch);
  expect(storage.has(key)).toBe(false);
  expect(new Review(full, execute).batch).toEqual(batch);
});

test("retry rechecks the actual batch and pending targets before dispatch", async () => {
  const execute = vi.fn(async () => {
    throw Error("unexpected command");
  });
  const session = new Review(narrow, execute);
  session.batch = batch;
  session.pending.set(itemKey(second), { draft: note(second) });
  session.retry();
  await session.flush(itemKey(second));
  await session.submit([note(first)]);
  expect(execute).not.toHaveBeenCalled();
});

test("a changed grant on refresh stops automatic retry without losing the journal", async () => {
  new Journal(full).store(state);
  const commands: Command[] = [];
  const session = new Review(full, (async (command: Command) => {
    commands.push(command);
    return narrow;
  }) as Execute);
  await session.refresh();
  expect(commands).toEqual([{ op: "snapshot" }]);
  expect(session.revoked).toBe(true);
  expect(new Journal(full).load()).toEqual(state);
});

const feedback: Snapshot = {
  ...full,
  principal: { author: full.principal.author, roles: ["view", "feedback"] },
};
const approved = {
  ...note(first),
  author: full.principal.author,
  decision: "approve" as const,
  dirty: true,
  updatedAt: 1,
};
const approval: Snapshot["submissions"][number] = {
  author: approved.author,
  entries: [{ ...approved, dirty: false, changed: ["decision"] }],
  retryKey: "approval",
  cursor: 1,
  id: "approval",
  submittedAt: 1,
  acknowledgedBy: [],
};

test("a feedback-only invitation can read a pending approval and send only another item's note", async () => {
  const snapshot = { ...feedback, drafts: [approved] };
  const execute = vi.fn(async (command: Command) => {
    if (command.op !== "saveDraft") throw Error("unexpected command");
    return { ...command.draft, author: approved.author, version: 1, updatedAt: 2, dirty: true };
  });
  const session = new Review(snapshot, execute as Execute);
  expect(session.reply(first).note).toBe(approved.note);
  expect(session.canEdit(first)).toBe(false);
  expect(session.sendable).toEqual([]);
  session.edit(first, { decision: "defer" });
  session.edit(first, { decision: undefined });
  expect(session.pending.size).toBe(0);
  expect(session.canEdit(second)).toBe(true);
  session.edit(second, { note: "Allowed" });
  await session.flush(itemKey(second));
  expect(execute).toHaveBeenCalledTimes(1);
  expect(session.sendable.map((draft) => draft.itemId)).toEqual([second.id]);
});

test.each([undefined, "defer"] as const)(
  "a %s withdrawal still needs decision rights for editing, submission and legacy recovery",
  async (decision) => {
    const withdrawal = { ...approved, version: 2, decision };
    const snapshot = { ...feedback, drafts: [withdrawal], submissions: [approval] };
    const key = 'wedjat:pending:["review","reader"]';
    const legacy = {
      edits: [],
      batch: { retryKey: "withdraw", entries: [note(second), withdrawal] },
    };
    storage.set(key, JSON.stringify(legacy));
    const execute = vi.fn(async () => {
      throw Error("unexpected command");
    });
    const session = new Review(snapshot, execute);
    expect(session.canEdit(first)).toBe(false);
    expect(session.batch).toBeUndefined();
    expect(session.sendable).toEqual([]);
    session.edit(first, { note: "Still needs authority" });
    await session.flush(itemKey(first));
    await session.submit([withdrawal]);
    expect(session.pending.size).toBe(0);
    expect(execute).not.toHaveBeenCalled();
    expect(storage.get(key)).toBe(JSON.stringify(legacy));
    expect(new Review({ ...snapshot, principal: full.principal }, execute).batch).toEqual(
      JSON.parse(JSON.stringify(legacy.batch)),
    );
  },
);

test("only the latest submission by this author on the same target controls recovery", async () => {
  const cleared = {
    ...approval,
    id: "cleared",
    cursor: 2,
    entries: [{ ...approval.entries[0], decision: undefined, version: 2 }],
  };
  const snapshot = {
    ...feedback,
    submissions: [
      cleared,
      approval,
      {
        ...approval,
        author: "another",
        entries: [{ ...approval.entries[0], version: 3, author: "another" }],
      },
      { ...approval, entries: [{ ...approval.entries[0], revision: 2, version: 4 }] },
      { ...approval, entries: [{ ...approval.entries[0], variantId: "other", version: 5 }] },
    ],
  };
  const draft = { ...note(first), version: 2, decision: "defer" as const };
  new Journal(snapshot).store({ edits: [[itemKey(first), { draft }]] });
  const execute = vi.fn(async () => ({
    ...draft,
    author: approved.author,
    version: 3,
    updatedAt: 2,
    dirty: true,
  }));
  const session = new Review(snapshot, execute as Execute);
  expect(session.canEdit(first)).toBe(true);
  await session.flush(itemKey(first));
  expect(execute).toHaveBeenCalledWith({ op: "saveDraft", draft });
  expect(session.pending.size).toBe(0);
  expect(session.sendable).toHaveLength(1);
  expect(storage.size).toBe(0);
});

test("a forbidden save stays available for manual recovery without retrying on refresh or reload", async () => {
  const execute = vi.fn(async (command: Command) => {
    if (command.op === "snapshot") return feedback;
    throw { status: 403, code: "forbidden", message: "Outside your grant" };
  });
  const session = new Review(feedback, execute as Execute);
  session.edit(first, { note: "Concurrent edit" });
  await session.flush(itemKey(first));
  expect(session.revoked).toBe(false);
  expect(session.status(itemKey(first))).toBe("Save failed");
  await session.refresh();
  const reopened = new Review(feedback, execute as Execute);
  reopened.retry();
  expect(execute.mock.calls.map(([cmd]) => cmd.op)).toEqual(["saveDraft", "snapshot"]);
  expect(reopened.reply(first).note).toBe("Concurrent edit");
  expect(reopened.canEdit(second)).toBe(true);
});

test("a forbidden submission leaves the session active but an expired session stops writes", async () => {
  const draft = { ...approved, decision: undefined };
  const snapshot = { ...feedback, drafts: [draft] };
  const execute = vi.fn(async (command: Command) => {
    if (command.op === "snapshot") return snapshot;
    throw { status: command.op === "submit" ? 403 : 401, message: "Denied" };
  });
  const session = new Review(snapshot, execute as Execute);
  await session.submit([draft]);
  expect(session.revoked).toBe(false);
  expect(session.batch).toBeUndefined();
  expect(session.submitError).toContain("Denied");
  session.edit(second, { note: "Another note" });
  await session.flush(itemKey(second));
  expect(session.revoked).toBe(true);
});

test("a decision made while offline protects one edit without stranding another", async () => {
  const locked = { ...feedback, submissions: [approval], drafts: [{ ...approved, dirty: false }] };
  const hidden = { draft: { ...note(first), note: "Offline before approval" } };
  new Journal(feedback).store({
    edits: [
      [itemKey(first), hidden],
      [itemKey(second), { draft: note(second) }],
    ],
  });
  const execute = vi.fn(async () => ({
    ...note(second),
    author: approved.author,
    version: 2,
    updatedAt: 2,
    dirty: true,
  }));
  const session = new Review(locked, execute as Execute);
  expect(session.journal.available).toBe(true);
  expect(session.reply(first).note).toBe(approved.note);
  expect([...session.pending.keys()]).toEqual([itemKey(second)]);
  await session.flush(itemKey(second));
  expect(execute).toHaveBeenCalledExactlyOnceWith({ op: "saveDraft", draft: note(second) });
  expect(new Journal(locked).load().edits).toEqual([]);
  expect(new Journal(feedback).load().edits).toEqual([[itemKey(first), hidden]]);
});
