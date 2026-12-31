import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { Authority, AuthorityError } from "../../src/core";
import type {
  Annotation,
  Asset,
  DraftRef,
  Feedback,
  PublishItem,
  Variant,
  WalkthroughStep,
} from "../../src/contracts";

let directory: string, owner: Authority, agent: string, human: string, asset: Asset;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "wedjat-authority-"));
  owner = new Authority(directory, { id: "ridge", title: "Ridge" });
  agent = owner.issue({ author: "studio", roles: ["view", "coordinate", "publish", "admin"] });
  human = owner.issue({ author: "lead", roles: ["view", "feedback", "decide"] });
  asset = owner.putAsset(agent, new TextEncoder().encode("<p>Trail</p>"), "text/html");
});
afterEach(() => {
  owner.close();
  rmSync(directory, { force: true, recursive: true });
});
const option = (id: string): Variant => ({ id, title: id, artifacts: [asset] });
const pin = (id: string): Annotation => ({
  id,
  variantId: "original",
  assetId: asset.id,
  x: 0.25,
  y: 0.5,
  width: 0,
  height: 0,
  text: "Move this label",
  offset: 0,
});
function proposal(id: string): PublishItem {
  return { id, title: id, kind: "proposal", variants: [option("original")] };
}
const publish = (...items: PublishItem[]) => owner.execute(agent, { op: "publish", items });
const snapshot = (token = human) => owner.execute(token, { op: "snapshot" });
const edit = (itemId: string, data: Feedback, version = 0, revision = 1, token = human) =>
  owner.execute(token, { op: "saveDraft", draft: { itemId, version, revision, ...data } });
const submit = (retryKey: string, entries: DraftRef[], token = human) =>
  owner.execute(token, { op: "submit", entries, retryKey });
const feed = (since = 0, limit = 100, token = agent) =>
  owner.execute(token, { op: "feedback", since, limit });
function error(fn: () => unknown, status: number) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AuthorityError);
    expect((e as AuthorityError).status).toBe(status);
    return (e as AuthorityError).details;
  }
  throw new Error("Expected failure");
}

test("finding highlights stay bound to the first screenshot and inside its bounds", () => {
  const image = owner.putAsset(agent, new Uint8Array([1]), "image/png");
  const focus = { x: 0, y: 0.75, width: 1, height: 0.25 };
  const finding = {
    severity: "medium" as const,
    heuristic: "H2",
    evidence: "The label obscures the destination.",
    recommendation: "Name the destination.",
    verify: "Check the last line.",
    focus,
  };
  const item: PublishItem = {
    ...proposal("label"),
    kind: "finding",
    finding,
    variants: [{ ...option("original"), artifacts: [image] }],
  };
  for (const invalid of [{ x: -0.1 }, { y: 0.8 }, { width: 0 }, { height: 0 }, { width: 2 }]) {
    error(
      () => publish({ ...item, finding: { ...finding, focus: { ...focus, ...invalid } } }),
      400,
    );
  }
  error(() => publish({ ...item, kind: "proposal" }), 400);
  error(() => publish({ ...item, variants: [] }), 400);
  error(() => publish({ ...item, variants: [option("html"), ...item.variants] }), 400);
  publish(item);
  expect(snapshot().items[0].finding?.focus).toEqual(focus);
  const other = owner.putAsset(agent, new Uint8Array([2]), "image/png");
  const update = {
    ...proposal("label"),
    kind: item.kind,
    parent: 1,
    variants: [{ ...option("original"), artifacts: [other] }],
  };
  error(() => publish(update), 400);
  publish({ ...update, finding: { ...finding, focus: undefined } });
  expect(snapshot().items[0].finding?.focus).toBeUndefined();
});

describe("review overview", () => {
  function overview(): PublishItem {
    const still = owner.putAsset(agent, new Uint8Array([1]), "image/png");
    const preview = owner.putAsset(
      agent,
      Buffer.from("<button>Try a preset</button>"),
      "text/html",
    );
    return {
      id: "intro",
      title: "From avatar to profile",
      kind: "overview",
      variants: [
        { id: "parts", title: "Parts", description: "Start with a shape.", artifacts: [still] },
        {
          id: "looks",
          title: "Looks",
          description: "Try a preset.",
          status: "ready",
          walkthrough: [{ target: "button", delayMs: 1200 }],
          artifacts: [preview],
        },
      ],
    };
  }

  test("opens first even when added later, retains revisions and delivers general notes independently", () => {
    const intro = overview();
    publish(proposal("editor"), proposal("profile"));
    publish(intro);
    const note = edit("intro", { note: "Keep both approaches" });
    const decision = edit("editor", { decision: "approve" });
    const submission = submit("general", [note]);
    expect(submission.entries).toMatchObject([
      { itemId: "intro", revision: 1, changed: ["note"], note: "Keep both approaches" },
    ]);
    owner.execute(agent, { op: "ack", submissionId: submission.id });
    publish({ ...intro, parent: 1, question: "Compare the two paths.", variants: [] });
    owner.close();
    owner = new Authority(directory);
    const { items, drafts } = snapshot();
    expect(items.map((item) => item.id)).toEqual(["intro", "editor", "profile"]);
    expect(items[0]).toMatchObject({ revision: 2, variants: intro.variants });
    expect(drafts.filter((d) => d.dirty)).toEqual([decision]);
    expect(feed().submissions[0].acknowledgedBy).toEqual(["studio"]);
    expect(edit("intro", { note: "Different note" }, 0, 2).version).toBe(1);
    expect(submit("screen", [decision]).entries[0].decision).toBe("approve");
  });

  test("item grants exclude the overview, its media and its feedback in mixed batches", () => {
    const intro = overview();
    const scoped = owner.issue({
      author: "lead",
      roles: ["view", "feedback"],
      itemIds: ["editor"],
    });
    const producer = owner.issue({
      author: "peer",
      roles: ["view", "publish"],
      itemIds: ["intro"],
    });
    error(() => owner.execute(producer, { op: "publish", items: [intro] }), 403);
    publish(intro, proposal("editor"));
    submit("all", [edit("intro", { note: "General" }), edit("editor", { note: "Specific" })]);
    const { items, drafts, submissions } = snapshot(scoped);
    expect(items.map((item) => item.id)).toEqual(["editor"]);
    expect(drafts.map((d) => d.itemId)).toEqual(["editor"]);
    expect(submissions[0].entries.map((e) => e.itemId)).toEqual(["editor"]);
    for (const variant of intro.variants)
      error(() => owner.asset(scoped, variant.artifacts[0].id), 404);
    error(() => owner.execute(scoped, { op: "history", itemId: "intro" }), 403);
    error(() => edit("intro", { note: "Hidden" }, 1, 1, scoped), 403);
  });

  test("a coordinator can replace a still with HTML without changing earlier revisions", () => {
    const intro = overview();
    const [still, preview] = intro.variants;
    publish({ ...intro, variants: [still] });
    const replacement = {
      ...still,
      artifacts: preview.artifacts,
      walkthrough: preview.walkthrough,
    };
    publish({ ...intro, parent: 1, variants: [replacement] });
    const history = owner.execute(human, { op: "history", itemId: intro.id });
    expect(history[0].variants).toMatchObject([replacement]);
    expect(history[1].variants).toMatchObject([still]);
    const html = owner.asset(human, preview.artifacts[0].id);
    expect(readFileSync(html.path, "utf8")).toBe("<button>Try a preset</button>");
  });

  test("requires bounded walkthroughs only for interactive overview directions", () => {
    const intro = overview();
    const [still, html] = intro.variants;
    const publishHtml = (walkthrough: Variant["walkthrough"]) =>
      publish({ ...intro, variants: [still, { ...html, walkthrough }] });
    expect(() => publishHtml(undefined)).toThrow(/looks.*walkthrough.*target/);
    error(
      () => publish({ ...intro, variants: [{ ...still, walkthrough: html.walkthrough }] }),
      400,
    );
    error(() => publish({ ...proposal("editor"), variants: [html] }), 400);
    for (const invalid of [
      [],
      Array.from({ length: 17 }, () => ({ target: "button" })),
      [{ target: "   " }],
      [{ target: "x".repeat(201) }],
      [{ target: "button", delayMs: 499 }],
      [{ target: "button", delayMs: 500.5 }],
      [{ target: "button", delayMs: 5001 }],
      [{ target: "button", script: "custom action" }],
    ])
      error(() => publishHtml(invalid), 400);
    expect(snapshot().items).toHaveLength(0);
    error(() => owner.asset(human, html.artifacts[0].id), 404);
    const steps = [
      { target: " button " },
      { target: "button", delayMs: 500 },
      { target: "button", delayMs: 5000 },
      ...Array.from({ length: 13 }, () => ({ target: "button" })),
    ];
    const result = publishHtml(steps);
    const saved = result.items[0].variants[1].walkthrough!;
    expect(saved).toHaveLength(16);
    expect(saved[0]).toEqual({ target: "button", delayMs: 1500 });
    expect(saved.slice(1, 3)).toEqual(steps.slice(1, 3));
    const { walkthrough: _steps, ...detail } = html;
    expect(
      publish({ ...proposal("editor"), variants: [detail] }).items[0].variants[0].walkthrough,
    ).toBeUndefined();
  });

  test("reviewers receive mixed clicks, drags and holds with independent timing defaults", () => {
    const intro = overview();
    const steps: WalkthroughStep[] = [
      { target: "button" },
      { target: "button", delayMs: 900, gesture: { from: [0, 0.5], to: [1, 0.5] } },
      { target: "button", gesture: { from: [0.2, 1], to: [0.8, 0], durationMs: 200 } },
      { target: "button", gesture: { from: [0.5, 0.5], to: [0.5, 0.5], durationMs: 3000 } },
    ];
    intro.variants[1].walkthrough = steps;
    publish(intro);
    const expected: WalkthroughStep[] = [
      { target: "button", delayMs: 1500 },
      {
        target: "button",
        delayMs: 900,
        gesture: { from: [0, 0.5], to: [1, 0.5], durationMs: 700 },
      },
      { ...steps[2], delayMs: 1500 },
      { ...steps[3], delayMs: 1500 },
    ];
    expect(snapshot().items[0].variants[1].walkthrough).toEqual(expected);
    const history = owner.execute(human, { op: "history", itemId: intro.id });
    expect(history[0].variants[1].walkthrough).toEqual(expected);
  });

  test("rejects malformed or out-of-range gestures before publishing", () => {
    const intro = overview();
    const valid = { from: [0, 0], to: [1, 1] };
    for (const gesture of [
      null,
      { from: [0, 0] },
      { to: [1, 1] },
      { ...valid, from: [0] },
      { ...valid, to: [1, 1, 1] },
      { ...valid, from: [-0.01, 0] },
      { ...valid, to: [1, 1.01] },
      { ...valid, from: [0, NaN] },
      { ...valid, to: ["1", 1] },
      { ...valid, durationMs: 199 },
      { ...valid, durationMs: 3001 },
      { ...valid, durationMs: 700.5 },
      { ...valid, durationMs: "700" },
      { ...valid, script: "custom action" },
    ]) {
      intro.variants[1].walkthrough = [{ target: "button", gesture } as WalkthroughStep];
      error(() => publish(intro), 400);
    }
    expect(snapshot().items).toHaveLength(0);
  });

  test("legacy HTML remains readable until explicitly replaced with a guided direction", () => {
    const intro = overview();
    const [still, html] = intro.variants;
    publish(intro);
    owner.close();
    const db = new Database(join(directory, "review.sqlite"));
    db.run(
      "UPDATE revisions SET body=json_remove(body, '$.variants[1].walkthrough') WHERE item='intro'",
    );
    db.close();
    owner = new Authority(directory);
    const legacy = snapshot().items[0].variants[1];
    expect(legacy.walkthrough).toBeUndefined();
    const update = { ...intro, parent: 1, variants: [{ ...still, description: "A new shape." }] };
    expect(publish(update).items[0].variants[1]).toEqual(legacy);
    error(() => publish({ ...intro, parent: 2, variants: [legacy] }), 400);
    publish({ ...intro, parent: 2, variants: [html] });
    const history = owner.execute(human, { op: "history", itemId: "intro" });
    expect(history.map((item) => item.variants[1].walkthrough)).toEqual([
      html.walkthrough,
      undefined,
      undefined,
    ]);
  });

  test("one stable overview per review and one described ready preview per direction", () => {
    const intro = overview();
    const first = intro.variants[0];
    const video = owner.putAsset(agent, new Uint8Array([2]), "video/mp4");
    const second = { ...intro, id: "second" };
    error(() => publish(intro, second), 400);
    error(() => publish({ ...intro, variants: [] }), 400);
    for (const invalid of [
      { description: undefined },
      { description: "   " },
      { artifacts: [] },
      { description: undefined, artifacts: [asset], walkthrough: [{ target: "button" }] },
      { artifacts: [asset, ...first.artifacts] },
      { artifacts: [asset, asset] },
      { status: "pending" as const, artifacts: [asset], walkthrough: [{ target: "button" }] },
      { status: "failed" as const, artifacts: [asset], walkthrough: [{ target: "button" }] },
      { artifacts: [video] },
      { artifacts: [...first.artifacts, ...first.artifacts] },
      { status: "pending" as const },
    ]) {
      error(() => publish({ ...intro, variants: [{ ...first, ...invalid }] }), 400);
    }
    expect(snapshot().items).toHaveLength(0);
    error(() => owner.asset(human, first.artifacts[0].id), 404);
    error(() => owner.asset(human, asset.id), 404);
    publish(intro, proposal("editor"));
    error(() => publish(second), 400);
    error(() => publish({ ...intro, id: "editor", parent: 1 }), 400);
    error(() => publish({ ...proposal("intro"), parent: 1 }), 400);
  });

  test("only item-wide notes are valid, even with full decision access", () => {
    const intro = overview();
    publish(intro);
    const mark = { ...pin("a"), variantId: "parts", assetId: intro.variants[0].artifacts[0].id };
    error(() => edit("intro", { annotations: [mark] }), 400);
    for (const decision of ["approve", "discard", "defer", "choose"] as const) {
      error(() => edit("intro", { decision }), 400);
    }
    error(() => edit("intro", { choices: ["looks"], decision: "choose" }), 400);
    error(() => edit("intro", { request: { count: 1, text: "More" } }), 400);
    error(
      () =>
        owner.execute(human, {
          op: "saveDraft",
          draft: { itemId: "intro", version: 0, revision: 1, variantId: "looks", note: "Specific" },
        }),
      400,
    );
    expect(snapshot().drafts).toEqual([]);
    const writer = owner.issue({ author: "reviewer", roles: ["view", "feedback"] });
    const draft = edit("intro", { note: "One general thought" }, 0, 1, writer);
    expect(edit("intro", {}, draft.version, 1, writer).dirty).toBe(false);
  });
});

describe("inline notes", () => {
  test("annotation-only submissions survive restart, retries, later decisions, edits and deletion", () => {
    publish(proposal("a"));
    const annotations = [{ ...pin("first"), screen: "Details", theme: "dark" as const }];
    const saved = edit("a", { annotations });
    expect(saved.dirty).toBe(true);
    expect(saved.note).toBeUndefined();
    expect(snapshot(agent).drafts).toEqual([]);
    expect(feed().submissions).toEqual([]);
    const first = submit("first", [saved]);
    const noteOrigin = { revision: 1, version: 1 };
    expect(first.entries[0]).toMatchObject({ annotations, changed: ["annotations"], noteOrigin });
    owner.close();
    owner = new Authority(directory);
    expect(submit("first", [saved])).toEqual(first);
    expect(snapshot().drafts[0]).toMatchObject({ annotations, dirty: false });
    const approved = edit("a", { ...snapshot().drafts[0], decision: "approve" }, 1);
    const second = submit("second", [approved]);
    expect(second.entries[0]).toMatchObject({
      annotations,
      noteOrigin,
      previousSubmissionId: first.id,
      changed: ["decision"],
    });
    const revised = [{ ...annotations[0], text: "Leave it here" }];
    const third = submit("third", [edit("a", { decision: "approve", annotations: revised }, 2)]);
    expect(third.entries[0]).toMatchObject({
      annotations: revised,
      changed: ["annotations"],
      noteOrigin: { revision: 1, version: 3 },
    });
    expect(edit("a", { decision: "approve", annotations: revised }, 3).dirty).toBe(false);
    const cleared = edit("a", { decision: "approve", annotations: [] }, 4);
    expect(cleared.annotations).toBeUndefined();
    const last = submit("deleted", [cleared]);
    expect(last.entries[0].changed).toEqual(["annotations"]);
    expect(last.entries[0].noteOrigin).toBeUndefined();
    expect(feed().submissions).toEqual([first, second, third, last]);
    expect(snapshot().submissions).toEqual([first, second, third, last]);
    expect(edit("a", { decision: "approve" }, 5).dirty).toBe(false);
  });

  test("keeps Unicode offsets, tied positions, whitespace and the exact older revision", () => {
    const still = owner.putAsset(agent, Buffer.from("still"), "image/png");
    const extra = { ...option("extra"), artifacts: [still] };
    publish({ ...proposal("a"), variants: [option("original"), extra] });
    const area = {
      ...pin("z"),
      variantId: extra.id,
      assetId: still.id,
      width: 0.75,
      height: 0.5,
      offset: 2,
    };
    const annotations = [area, { ...pin("a"), offset: 2, x: 1, y: 1 }];
    const request = { text: "Another layout", count: 1 };
    const saved = edit("a", { note: "💡", annotations, request });
    publish({ ...proposal("a"), parent: 1, variants: [option("extra")] });
    error(() => edit("a", { note: "💡", annotations }, 0, 2), 400);
    const entry = submit("old", [saved]).entries[0];
    expect(entry).toMatchObject({ note: "💡", revision: 1, annotations, request });
    expect(snapshot().drafts[0]).toMatchObject({ annotations, version: 2 });
    expect(snapshot().drafts[0].request).toBeUndefined();
    const reordered = edit("a", { note: "💡", annotations: [...annotations].reverse() }, 2);
    expect(reordered.dirty).toBe(true);
    expect(edit("a", { note: " \n", annotations }, 3).note).toBe(" \n");
    const history = owner.execute(agent, { op: "history", itemId: "a" });
    expect(history[1].variants[1].artifacts).toEqual([still]);
  });

  test("rejects malformed or out-of-range tags without changing the saved draft", () => {
    publish(proposal("a"));
    const mark = pin("one");
    for (const invalid of [
      { id: "" },
      { id: "x".repeat(257) },
      { assetId: "not-an-asset" },
      { x: -0.01 },
      { y: 1.01 },
      { x: NaN },
      { y: Infinity },
      { width: 0.25 },
      { height: 0.5 },
      { width: -1, height: 0.25 },
      { width: 0.76, height: 0.2 },
      { width: 0.3, height: 0.51 },
      { offset: -1 },
      { offset: 0.5 },
      { offset: 1 },
      { text: "  " },
      { text: "x".repeat(2001) },
      { screen: "" },
      { screen: "x".repeat(257) },
      { theme: "unknown" },
      { revision: 2 },
    ]) {
      error(() => edit("a", { annotations: [{ ...mark, ...invalid } as Annotation] }), 400);
    }
    error(() => edit("a", { annotations: [mark, { ...mark, id: " one " }] }), 400);
    error(() => edit("a", { note: "A", annotations: [{ ...pin("two"), offset: 1 }, mark] }), 400);
    const many = Array.from({ length: 64 }, (_, i) => pin(String(i)));
    error(() => edit("a", { annotations: [...many, mark] }), 400);
    expect(snapshot().drafts).toHaveLength(0);
    many[0] = { ...mark, text: "x".repeat(2000), screen: "s".repeat(256) };
    expect(edit("a", { annotations: many }).annotations).toEqual(many);
  });

  test("requires supported evidence on the marked ready variant and enforces grants", () => {
    const unsupported = ["video/mp4", "image/gif", "image/svg+xml"].map((mime) =>
      owner.putAsset(agent, Buffer.from(mime), mime),
    );
    publish({
      ...proposal("a"),
      variants: [
        { ...option("original"), producer: "alice" },
        { ...option("other"), producer: "bob", artifacts: unsupported },
        { ...option("pending"), status: "pending" },
        { ...option("failed"), status: "failed" },
      ],
    });
    const mark = pin("a");
    for (const variantId of ["missing", "pending", "failed", "other"])
      error(() => edit("a", { annotations: [{ ...mark, variantId }] }), 400);
    for (const { id } of unsupported)
      error(() => edit("a", { annotations: [{ ...mark, variantId: "other", assetId: id }] }), 400);
    const draft = { itemId: "a", revision: 1, version: 0, annotations: [mark] };
    const save = (variantId: string, token = human) =>
      owner.execute(token, { op: "saveDraft", draft: { ...draft, variantId } });
    const writer = owner.issue({ author: "writer", roles: ["view", "feedback"] });
    const restricted = owner.issue({
      author: "writer",
      roles: ["view", "feedback"],
      itemIds: ["b"],
    });
    const alice = owner.issue({ author: "alice", roles: ["view", "publish"] });
    const bob = owner.issue({ author: "bob", roles: ["view", "publish"] });
    error(() => save("other"), 400);
    error(() => save("original", restricted), 403);
    error(() => save("original", alice), 403);
    const saved = save("original", writer);
    error(() => submit("scoped", [saved], restricted), 403);
    const receipt = submit("scoped", [saved], writer);
    expect(feed(0, 1, alice).submissions).toEqual([receipt]);
    expect(feed(0, 1, bob).submissions).toEqual([]);
    expect(snapshot(restricted).submissions).toEqual([]);
    expect(snapshot().submissions).toEqual([]);
    error(() => owner.execute(bob, { op: "ack", submissionId: receipt.id }), 404);
    // Marks in an item-wide note share that note's audience, even with a
    // variant request that is private to one producer.
    const shared = edit("a", {
      note: "Check both options",
      annotations: [mark],
      request: { variantId: "original", text: "One more", count: 1 },
    });
    const current = edit("a", { ...shared, annotations: [{ ...mark, x: 0.1 }] }, 1);
    error(() => submit("stale", [shared]), 409);
    expect(error(() => edit("a", { annotations: [mark] }, 1), 409)).toEqual({ current });
    submit("shared", [current]);
    const sibling = feed(0, 1, bob).submissions[0].entries[0];
    expect(sibling).toMatchObject({
      note: shared.note,
      annotations: current.annotations,
      changed: ["note", "annotations"],
    });
    expect(sibling.request).toBeUndefined();
  });
});

describe("partial delivery and recovery", () => {
  test("25 of 202, lost response, restart, duplicate submit, independent acknowledgement", () => {
    publish(...Array.from({ length: 202 }, (_, i) => proposal(String(i))));
    const entries = Array.from({ length: 25 }, (_, i) =>
      edit(String(i), { note: "Keep " + i, decision: "approve" }),
    );
    expect(snapshot(agent).drafts).toEqual([]);
    expect(feed().submissions).toEqual([]);
    const first = submit("lost", entries);
    owner.close();
    owner = new Authority(directory);
    expect(submit("lost", entries)).toEqual(first);
    expect(first.entries).toHaveLength(25);
    expect(feed().submissions).toEqual([first]);
    expect(snapshot().drafts.filter((row) => row.dirty)).toHaveLength(0);
    expect(snapshot().items).toHaveLength(202);
    expect(snapshot().drafts).toHaveLength(25);
    error(() => submit("lost", entries.slice(1)), 409);
    error(() => submit("another", entries), 409);
    const update = edit("0", { note: "Updated" }, 1);
    expect(submit("lost", entries)).toEqual(first);
    expect(snapshot().drafts.find((row) => row.itemId === "0")).toEqual(update);
    const second = submit("more", [update]);
    expect(feed(first.cursor).submissions).toEqual([second]);
    expect(feed(0, 1).cursor).toBe(first.cursor);
    expect(feed(second.cursor).submissions).toHaveLength(0);
    for (let i = 0; i < 2; i++) owner.execute(agent, { op: "ack", submissionId: first.id });
    expect(snapshot().submissions[0].acknowledgedBy).toEqual(["studio"]);
    expect(snapshot().submissions[1].acknowledgedBy).toEqual([]);
  });

  test("101 dark approvals, 101 light deferrals and two revised scopes", () => {
    const items = Array.from({ length: 202 }, (_, i) => ({
      ...proposal(String(i)),
      scope: { theme: i < 101 ? "dark" : "light", locale: "en", state: "screen " + (i % 101) },
    }));
    publish(...items);
    const refs = items.map((item, i) => edit(item.id, { decision: i < 101 ? "approve" : "defer" }));
    submit("batch", refs);
    const changed = [0, 101].map((i) => ({ ...items[i], title: "New heading", parent: 1 }));
    publish(...changed);
    owner.close();
    owner = new Authority(directory);
    const { items: latest, drafts } = snapshot();
    const current = drafts.filter(
      (row) => latest.find((item) => item.id === row.itemId)?.revision === row.revision,
    );
    expect(current.filter((d) => d.decision === "approve")).toHaveLength(100);
    expect(current.filter((d) => d.decision === "defer")).toHaveLength(100);
    expect(drafts).toHaveLength(202);
    expect(snapshot().submissions[0].entries).toHaveLength(202);
  });
  test("a stale draft excludes only the affected item after explicit retry", () => {
    const items = Array.from({ length: 6 }, (_, i) => proposal(String(i)));
    publish(...items);
    const entries = items.map(({ id }) => edit(id, { note: "first" }));
    const current = edit("0", { note: "second" }, 1);
    expect(error(() => edit("0", { note: "third" }, 1), 409)).toEqual({ current });
    expect(error(() => submit("raced", entries), 409)).toMatchObject({
      conflicts: [{ itemId: "0", revision: 1, version: 1 }],
    });
    expect(feed().submissions).toHaveLength(0);
    expect(submit("clean", entries.slice(1)).entries).toHaveLength(5);
    expect(snapshot().drafts.filter((d) => d.dirty)).toEqual([current]);
  });
  test("notes, decisions and one-shot requests have independent provenance", () => {
    publish(proposal("a"));
    const saved = edit("a", { note: "move label", request: { count: 2, text: "dense" } });
    const first = submit("1", [saved]);
    expect(first.entries[0].requestId).toBeTruthy();
    expect(first.entries[0].decision).toBeUndefined();
    expect(snapshot().drafts[0].request).toBeUndefined();
    error(() => edit("a", { request: saved.request }, 1), 409);
    const second = submit("2", [edit("a", { decision: "approve", note: "move label" }, 2)]);
    expect(second.entries[0]).toMatchObject({
      decision: "approve",
      changed: ["decision"],
      previousSubmissionId: first.id,
      noteOrigin: { version: 1, revision: 1 },
    });
    expect(second.entries[0].requestId).toBeUndefined();
    const third = submit("3", [edit("a", { decision: "approve" }, 3)]);
    expect(third.entries[0].changed).toEqual(["note"]);
    expect(third.entries[0].note).toBeUndefined();
    expect(edit("a", { decision: "approve" }, 4).dirty).toBe(false);
    expect(edit("a", {}, 5).dirty).toBe(true);
  });
});

describe("stable targets", () => {
  test("new revisions never redirect drafts and stale publishing rolls back atomically", () => {
    const original = proposal("a");
    publish(original);
    const older = edit("a", { note: "prior" });
    publish({ ...original, parent: 1, question: "New question" });
    const newer = edit("a", { decision: "approve" }, 0, 2);
    submit("1", [older]);
    expect(snapshot().drafts).toContainEqual(newer);
    expect(feed().submissions[0].entries[0].revision).toBe(1);
    expect(
      owner.execute(human, { op: "history", itemId: "a" }).map((item) => item.revision),
    ).toEqual([2, 1]);
    error(() => publish(proposal("b"), { ...original, parent: 1 }), 409);
    expect(snapshot().items).toHaveLength(1);
    error(() => publish({ ...original, parent: 2, scope: { theme: "dark" } }), 400);
    expect(publish({ ...original, parent: 2 }).items[0].revision).toBe(2);
  });
  test("sibling variants from different producers, invalid choices and explicit combinations", () => {
    const input: PublishItem = {
      ...proposal("a"),
      kind: "concept",
      variants: [option("01"), { id: "02", title: "02", status: "pending", artifacts: [] }],
    };
    publish(input);
    error(() => edit("a", { decision: "choose", choices: ["02"] }), 400);
    error(() => edit("a", { decision: "approve" }), 400);
    const child = owner.issue({ author: "peer", roles: ["view", "publish"] });
    const update = (v: string) =>
      owner.execute(child, {
        op: "publish",
        items: [{ ...input, parent: 1, variants: [option(v)] }],
      });
    error(() => update("01"), 403);
    expect(update("02").items[0].variants.map((v) => v.producer)).toEqual(["studio", "peer"]);
    const draft = edit("a", { decision: "choose", choices: ["02", "01"], note: "Use both" }, 0, 2);
    submit("two", [draft]);
    expect(feed(0, 1, child).submissions[0].entries[0].choices).toEqual(["02", "01"]);
  });
});

describe("credentials and assets", () => {
  test("a downgraded author cannot send a saved withdrawal or deferral of a final decision", () => {
    publish(proposal("a"), proposal("b"), proposal("c"));
    const first = submit("approve", [
      edit("a", { decision: "approve" }),
      edit("b", { decision: "discard" }),
    ]);
    const cleared = edit("a", {}, 1);
    const deferred = edit("b", { decision: "defer" }, 1);
    owner.revoke(human);
    owner.close();
    owner = new Authority(directory);
    const feedback = owner.issue({ author: "lead", roles: ["view", "feedback"] });
    const unrelated = edit("c", { decision: "defer", note: "later" }, 0, 1, feedback);
    error(() => submit("clear", [unrelated, cleared], feedback), 403);
    error(() => submit("defer", [deferred], feedback), 403);
    error(() => edit("a", { note: "edit after clearing" }, 2, 1, feedback), 403);
    error(() => edit("b", {}, 2, 1, feedback), 403);
    expect(feed().submissions).toEqual([first]);
    expect(submit("ok", [unrelated], feedback).entries[0].decision).toBe("defer");
    const decider = owner.issue({ author: "lead", roles: ["view", "feedback", "decide"] });
    const authorized = submit("clear", [cleared, deferred], decider);
    expect(authorized.entries.map((entry) => entry.decision)).toEqual([undefined, "defer"]);
    expect(authorized.entries.map((entry) => entry.changed)).toEqual([["decision"], ["decision"]]);
  });

  test("authors, limited grants and producer roles stay separate", () => {
    publish(proposal("a"), proposal("b"));
    const scoped = owner.issue({ author: "visitor", roles: ["view", "feedback"], itemIds: ["b"] });
    const reader = owner.issue({ author: "lead", roles: ["view"] });
    const cursor = owner.cursor(agent);
    const a = edit("a", { decision: "approve" });
    edit("b", { decision: "discard" });
    expect(owner.cursor(agent)).toBe(cursor);
    expect(snapshot(scoped).items.map((i) => i.id)).toEqual(["b"]);
    expect(snapshot(scoped).drafts).toEqual([]);
    expect(snapshot(reader).drafts).toEqual([]);
    error(() => edit("b", { decision: "approve" }, 0, 1, scoped), 403);
    error(() => edit("a", { note: "no" }, 0, 1, scoped), 403);
    error(() => edit("a", { decision: "approve" }, 0, 1, agent), 403);
    error(() => submit("theft", [a], agent), 403);
    error(() => owner.execute(scoped, { op: "history", itemId: "a" }), 403);
    error(() => owner.execute(human, { op: "publish", items: [proposal("x")] }), 403);
    const b = edit("b", { note: "hello" }, 0, 1, scoped);
    submit("same", [a]);
    submit("same", [b], scoped);
    expect(snapshot(scoped).submissions[0].author).toBe("visitor");
    expect(snapshot().submissions).toHaveLength(1);
    expect(feed().submissions).toHaveLength(2);
    expect(snapshot(reader).submissions).toHaveLength(0);
    const revoked = owner.issue({ author: "old", roles: ["view"], expiresAt: 1 });
    error(() => snapshot(revoked), 401);
    owner.revoke(human);
    error(() => snapshot(human), 401);
    error(() => owner.cursor(human), 401);
    error(() => owner.asset(human, asset.id), 401);
  });
  test("staging is private, file and memory deduplicate and inaccessible refs cannot publish", () => {
    const file = join(directory, "sample.html");
    writeFileSync(file, "<p>Trail</p>");
    expect(owner.putAssetFile(agent, file, "text/html")).toEqual(asset);
    error(() => owner.putAsset(agent, new Uint8Array([0]), "text/plain"), 400);
    error(() => owner.putAssetFile(human, file, "text/html"), 403);
    error(() => owner.asset(human, asset.id), 404);
    error(() => owner.asset(agent, "../review.sqlite"), 404);
    const fake = { ...asset, size: 3 };
    error(
      () => publish({ ...proposal("a"), variants: [{ ...option("01"), artifacts: [fake] }] }),
      400,
    );
    expect(snapshot().items).toEqual([]);
    publish(proposal("a"));
    const stored = owner.asset(human, asset.id);
    expect(existsSync(stored.path)).toBe(true);
    expect(readFileSync(stored.path, "utf8")).toBe("<p>Trail</p>");
    const scoped = owner.issue({ author: "visitor", roles: ["view"], itemIds: ["b"] });
    error(() => owner.asset(scoped, asset.id), 404);
  });
  test("refuses a database written by a future version", () => {
    const other = join(directory, "future");
    new Authority(other, { id: "r", title: "future" }).close();
    const raw = new Database(join(other, "review.sqlite"));
    raw.exec("PRAGMA user_version=999");
    raw.close();
    error(() => new Authority(other), 409);
  });
});

test("only the intended producer receives a scoped request or can acknowledge it", () => {
  const senders = ["first", "second"].map((author) =>
    owner.issue({ author, roles: ["view", "publish"], itemIds: ["a"] }),
  );
  publish({
    ...proposal("a"),
    kind: "concept",
    variants: [
      { ...option("01"), producer: "first" },
      { ...option("02"), producer: "second" },
    ],
  });
  const request = { variantId: "01", count: 3, text: "Other colors" };
  const submitted = submit("one", [edit("a", { request })]);
  expect(feed(0, 100, senders[0]).submissions[0].entries[0].request).toEqual(request);
  expect(feed(0, 100, senders[1]).submissions).toEqual([]);
  error(() => owner.execute(senders[1], { op: "ack", submissionId: submitted.id }), 404);
  submit("both", [edit("a", { request, decision: "choose", choices: ["01"] }, 2)]);
  const second = feed(0, 100, senders[1]).submissions;
  expect(second).toHaveLength(1);
  expect(second[0].entries[0].decision).toBe("choose");
  expect(second[0].entries[0].request).toBeUndefined();
  expect(feed().submissions.at(-1)?.entries[0].request).toEqual(request);
});

test("incomplete evidence cannot be approved and invalid manifest changes are atomic", () => {
  const pending: PublishItem = {
    ...proposal("a"),
    kind: "change",
    variants: [
      { ...option("initial"), role: "before" },
      { id: "new", title: "New", role: "after", status: "pending", artifacts: [] },
    ],
  };
  publish(pending);
  error(() => edit("a", { decision: "approve" }), 400);
  error(() => publish({ ...pending, parent: 1, sourceId: "a" }), 400);
  publish({ ...pending, parent: 1, variants: [{ ...option("new"), role: "after" }] });
  expect(edit("a", { decision: "approve" }, 0, 2).dirty).toBe(true);
});
