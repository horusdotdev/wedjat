// Run only after completing the reviewer brief in this directory's README.
const { strict: assert } = await import("node:assert");
const { Database } = await import("bun:sqlite");
const { createHash } = await import("node:crypto");
const { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync } =
  await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const { WEDJAT_HOME: home, REVIEW_ID: id } = process.env;
assert(home && id, "Set WEDJAT_HOME and REVIEW_ID to the fixture values.");
const root = join(home, "reviews", id);
const invitation = join(home, "reviewer.url");
const url = readFileSync(invitation, "utf8").trim();
const original = await wedjat.open(id);
assert.equal(original.title, "Wedjat launch review");
const snapshot = await original.inspect();
const page = await original.feedback.read();
assert.equal(snapshot.items.length, 6);
assert.deepEqual(
  page.submissions.map((s) => s.entries.map((e) => e.itemId)),
  [["cover"], ["desktop-dark"]],
);
const [choice, request] = page.submissions.map((s) => s.entries[0]);
assert.equal(choice.decision, "choose");
assert.equal(choice.choices.length, 1);
assert(choice.note?.trim());
assert(request.requestId && request.request?.text.trim());
assert.equal(request.request.count, 2);

function checkDatabase(directory, expectedAcks) {
  const db = new Database(join(directory, "review.sqlite"), { readonly: true });
  try {
    assert.equal(db.query("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.equal(db.query("PRAGMA user_version").get().user_version, 1);
    assert.equal(db.query("SELECT COUNT(*) AS n FROM acknowledgements").get().n, expectedAcks);
    const drafts = db
      .query("SELECT body FROM drafts ORDER BY target")
      .all()
      .map((row) => JSON.parse(row.body));
    assert.deepEqual(drafts.map((draft) => draft.itemId).sort(), ["cover", "desktop-dark"]);
    assert(drafts.every((draft) => !draft.dirty && !draft.request));
    return JSON.stringify(drafts);
  } finally {
    db.close();
  }
}

await original.revoke(url);
await original.stop();
assert(!existsSync(join(root, "owner.json")));
const drafts = checkDatabase(root, 0);
const work = mkdtempSync(join(tmpdir(), "wedjat-restore-"));
try {
  const backup = join(work, "backup");
  const restoredHome = join(work, "restored");
  const copy = join(restoredHome, "reviews", id);
  cpSync(root, backup, { recursive: true });
  cpSync(backup, copy, { recursive: true });
  process.env.WEDJAT_HOME = restoredHome;
  const restored = await wedjat.open(id);
  try {
    assert(
      JSON.stringify(await restored.inspect()) === JSON.stringify(snapshot),
      "Changed snapshot",
    );
    assert(
      JSON.stringify(await restored.feedback.read()) === JSON.stringify(page),
      "Changed receipts",
    );
    async function exchange(link) {
      const invite = new URLSearchParams(new URL(link).hash.slice(1)).get("invite");
      return fetch(restored.origin + "/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Wedjat": "1" },
        body: JSON.stringify({ invite }),
      });
    }
    assert.equal((await exchange(url)).status, 401);
    const session = await exchange(original.url);
    assert.equal(session.status, 200);
    const cookie = session.headers.get("set-cookie").split(";")[0];
    const assets = new Set(
      snapshot.items.flatMap((item) =>
        item.variants.flatMap((variant) => variant.artifacts.map((a) => a.id)),
      ),
    );
    assert.equal(assets.size, 5);
    for (const asset of assets) {
      const image = await fetch(restored.origin + "/api/assets/" + asset, { headers: { cookie } });
      assert.equal(image.status, 200);
      assert.equal(
        createHash("sha256")
          .update(Buffer.from(await image.arrayBuffer()))
          .digest("hex"),
        asset,
      );
    }
    await restored.feedback.ack(page.submissions[0].id);
  } finally {
    await restored.stop();
  }
  assert(checkDatabase(copy, 1) === drafts);
  assert(checkDatabase(backup, 0) === drafts);
  assert(checkDatabase(root, 0) === drafts);
  unlinkSync(invitation);
  console.log(
    "Restored 6 items, 5 images, 2 drafts and 2 submissions. Acknowledgement isolated to the restored copy.",
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
