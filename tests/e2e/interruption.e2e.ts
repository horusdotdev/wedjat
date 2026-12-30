import { readFile } from "node:fs/promises";
import { cart, expect, test } from "./fixtures";
import { denyStorage, note } from "./reviewer";

test("save a pending note in the same tab after owner restart with browser storage denied", async ({
  review,
  visit,
}) => {
  await review.publish(cart);
  const page = await visit(review);
  await denyStorage(page);
  await review.stop();
  await note(page).fill("Do not lose this edit");
  await expect(page.getByRole("button", { name: /Review pending edits/ })).toBeVisible();
  await page.getByRole("button", { name: /No local backup/ }).click();
  const recovery = page.getByRole("dialog", { name: "Pending edits" });
  await expect(recovery).toContainText("Browser storage unavailable");
  await expect(recovery).toContainText("Do not lose this edit");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    recovery.getByRole("button", { name: "Export pending edits" }).click(),
  ]);
  const backup = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(backup.review).toBe(review.id);
  const [entry] = backup.pending;
  expect(entry.draft).toMatchObject({
    itemId: cart.id,
    revision: 1,
    note: "Do not lose this edit",
  });
  await review.resume();
  const retry = recovery.getByRole("button", { name: "Retry" });
  const done = recovery.getByText("All drafts saved.");
  await expect(retry.or(done)).toBeVisible();
  if (await retry.isVisible()) await retry.click();
  await expect(
    done,
    "The original tab must recover without reloading or pasting the export",
  ).toBeVisible();
  await page.close();
  await review.stop();
  await review.resume();
  const resumed = await visit(review);
  await expect(note(resumed)).toHaveValue("Do not lose this edit");
  expect((await review.read()).submissions).toEqual([]);
});
