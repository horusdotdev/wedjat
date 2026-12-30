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
