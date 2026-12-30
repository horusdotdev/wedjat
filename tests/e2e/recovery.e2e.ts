import { cart, expect, payment, proposal, test } from "./fixtures";
import { note, queue, saved, select, send } from "./reviewer";

test("an offline edit survives denied browser storage, retry and subsequent owner restart", async ({
  review,
  visit,
}) => {
  await review.publish(cart);
  const page = await visit(review);
  await page.addInitScript(() => {
    for (const storage of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, storage, {
        get() {
          throw new DOMException("Denied", "SecurityError");
        },
      });
    }
  });
  await page.reload();
  await expect(note(page)).toBeVisible();
  review.proxy.pause();
  await note(page).fill("Do not lose this edit");
  await page.getByRole("button", { name: /Review pending edits/ }).click();
  const recovery = page.getByRole("dialog", { name: "Pending edits" });
  await expect(recovery).toContainText("Browser storage unavailable");
  await expect(recovery).toContainText("Do not lose this edit");
  await expect(recovery.getByRole("button", { name: "Export pending edits" })).toBeVisible();
  review.proxy.connect(review.origin);
  await recovery.getByRole("button", { name: "Retry" }).click();
  await expect(recovery).toContainText("All drafts saved");
  await page.close();
  await review.stop();
  await review.resume();
  const resumed = await visit(review);
  await expect(note(resumed)).toHaveValue("Do not lose this edit");
  expect((await review.read()).submissions).toEqual([]);
});

test("same-author conflict preserves both versions and excludes only that item from delivery", async ({
  review,
  visit,
}) => {
  const unrelated = Array.from({ length: 5 }, (_, i) => proposal("item-" + i, "Other screen " + i));
  await review.publish([cart, ...unrelated]);
  const first = await visit(review);
  const second = await visit(review);
  await expect(note(second)).toBeVisible();
  // Keep the second browser stale until its conflicting edit is pending.
  await second.route("**/api/fate", (route) => route.abort());
  await note(second).fill("My local edit");
  const pending = second.getByRole("button", { name: /Review pending edits/ });
  await expect(pending).toBeVisible();
  await note(first).fill("Another tab saved this");
  await saved(first);
  await second.unroute("**/api/fate");
  await second.context().setOffline(true);
  await second.context().setOffline(false);
  await expect(second.getByRole("main").getByText("Conflict", { exact: true })).toBeVisible();
  await pending.click();
  const recovery = second.getByRole("dialog", { name: "Pending edits" });
  await expect(recovery).toContainText("My local edit");
  await expect(recovery).toContainText("Another tab saved this");
  await recovery.getByRole("button", { name: "Close" }).click();
  for (const item of unrelated) {
    await select(second, item.title);
    await note(second).fill("Review " + item.title);
    await saved(second);
  }
  await send(second, 5);
  const [receipt] = (await review.read()).submissions;
  expect(receipt.entries.map((e) => e.itemId).sort()).toEqual(unrelated.map((item) => item.id));
  await pending.click();
  await recovery.getByRole("button", { name: "Keep mine" }).click();
  await expect(recovery).toContainText("All drafts saved");
  await recovery.getByRole("button", { name: "Close" }).click();
  await select(second, cart.title);
  await second.reload();
  await expect(note(second)).toHaveValue("My local edit");
});

test("a revision published during disconnection leaves drafts pinned until explicit switch", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment]);
  const page = await visit(review);
  await expect(note(page)).toBeVisible();
  review.proxy.pause();
  await note(page).fill("Make the price legible");
  await review.publish({ ...cart, parent: 1, question: "Does the larger price work?" });
  review.proxy.connect(review.origin);
  const revision = page.getByRole("button", { name: /Revision 2 available/ });
  await expect(revision).toBeVisible({ timeout: 15_000 });
  await expect(note(page)).toHaveValue("Make the price legible");
  await saved(page);
  await send(page, 1);
  const initial = await review.read();
  const [original] = initial.submissions;
  expect(original.entries[0]).toMatchObject({ revision: 1, note: "Make the price legible" });
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await saved(page);
  const [next] = await Promise.all([review.wait(initial.cursor), send(page, 1)]);
  expect(next.submissions[0].entries[0]).toMatchObject({
    itemId: cart.id,
    decision: "approve",
    revision: 1,
    changed: ["decision"],
    previousSubmissionId: original.id,
    noteOrigin: { revision: 1, version: original.entries[0].version },
  });
  await revision.click();
  await expect(page.getByText("Does the larger price work?")).toBeVisible();
  await expect(note(page)).toHaveValue("");
  await expect(queue(page)).toContainText("0 of 2 reviewed");
  await page.getByRole("button", { name: /r1 · Approved/ }).click();
  await page.getByRole("button", { name: /Cart total · r1/ }).click();
  await expect(note(page)).toHaveValue("Make the price legible");
  expect((await review.inspect()).items.map((item) => item.revision)).toEqual([2, 1]);
});
