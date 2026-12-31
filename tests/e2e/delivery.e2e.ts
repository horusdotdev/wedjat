import { cart, expect, payment, proposal, test } from "./fixtures";
import { note, preview, queue, saved, select, send } from "./reviewer";

test("partial review survives reload, lost receipt, restart and acknowledgement", async ({
  review,
  visit,
}) => {
  const result = await review.publish([cart, payment]);
  const page = await visit(review);
  const images = page.getByRole("button", { name: /Open image/ });
  await expect(images).toHaveCount(2);
  for (const image of await images.all()) await expect(image).toHaveJSProperty("naturalWidth", 390);
  await note(page).fill("Keep the price on the button.");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await saved(page);
  const privateState = await review.inspect();
  expect(privateState.drafts).toEqual([]);
  expect(privateState.principal.roles).not.toContain("decide");
  expect((await review.read(result.cursor)).submissions).toEqual([]);
  await page.reload();
  await expect(note(page)).toHaveValue("Keep the price on the button.");
  await expect(queue(page)).toContainText("1 of 2 reviewed");
  await send(page, 1, review);
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Awaiting agent acknowledgement");
  await page.close();
  await review.stop();
  await review.resume();
  const { submissions, cursor } = await review.read(result.cursor);
  expect(submissions).toHaveLength(1);
  const [receipt] = submissions;
  expect(receipt.entries).toMatchObject([
    {
      itemId: cart.id,
      revision: 1,
      decision: "approve",
      note: "Keep the price on the button.",
    },
  ]);
  expect((await review.read(cursor)).submissions).toEqual([]);
  const ack = await review.ack(receipt.id);
  expect(ack.acknowledgedBy).toContain(privateState.principal.author);
  const reopened = await visit(review);
  await expect(queue(reopened)).toContainText("1 of 2 reviewed");
  await select(reopened, payment.title);
  await expect(note(reopened)).toHaveValue("");
  await reopened.getByRole("button", { name: "History", exact: true }).click();
  await expect(reopened.getByRole("dialog")).toContainText(
    "Acknowledged by " + privateState.principal.author,
  );
});

test("two owners keep distinct grants, items, assets and submissions", async ({
  create,
  review,
  visit,
}) => {
  const other = await create("Separate owner");
  expect(other.id).not.toBe(review.id);
  expect(other.origin).not.toBe(review.origin);
  const { items } = await review.publish([cart, payment]);
  await other.publish(proposal("returns", "Return policy"));
  const first = await visit(review);
  const second = await visit(other);
  await expect(queue(first)).toContainText(cart.title);
  await expect(queue(second)).toContainText("Return policy");
  await expect(queue(second)).not.toContainText(cart.title);
  const cross = await first.evaluate(async (fragment) => {
    const invite = new URLSearchParams(fragment).get("invite");
    return (
      await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Wedjat": "1" },
        body: JSON.stringify({ invite }),
      })
    ).status;
  }, new URL(other.url).hash.slice(1));
  expect(cross).toBe(401);
  const link = await review.invite({
    author: "Copy editor",
    access: "feedback",
    itemIds: [cart.id],
  });
  const limited = await visit(review, link);
  await expect(queue(limited)).toContainText(cart.title);
  await expect(queue(limited)).not.toContainText(payment.title);
  await expect(
    limited.getByRole("button", { name: "Approve", exact: true, disabled: false }),
  ).toHaveCount(0);
  await note(limited).fill("Private copy edit");
  await saved(limited);
  await first.reload();
  await expect(note(first)).toHaveValue("");
  const asset = "/api/assets/" + items[0].variants[0].artifacts[0].id;
  const status = () => limited.evaluate(async (path) => (await fetch(path)).status, asset);
  expect(await status()).toBe(200);
  await review.revoke(link);
  expect(await status()).toBe(401);
  await limited.reload();
  await expect(limited.getByRole("status")).toContainText(/invitation/i);
  await expect(note(limited)).toHaveCount(0);
  await review.stop();
  await note(second).fill("Unrelated note");
  await saved(second);
  await send(second, 1);
  expect((await other.read()).submissions[0].entries[0].note).toBe("Unrelated note");
  await review.resume();
  expect((await review.read()).submissions).toEqual([]);
});

async function publishScopes(review: import("./producer").Producer) {
  const items = Array.from({ length: 202 }, (_, index) => {
    const id = String(index + 1).padStart(3, "0");
    const theme = index < 101 ? "dark" : "light";
    return { ...proposal("screen-" + id, "Screen " + id), scope: { theme } };
  });
  // Reuse the published evidence IDs for the remaining items, as a producer would.
  const [first, ...others] = items;
  const published = await review.publish(first);
  const variants = published.items[0].variants;
  await review.publish(others.map((item) => ({ ...item, variants })));
  return items;
}

test("25 decisions in a 202-item review are delivered exactly once", async ({ review, visit }) => {
  test.setTimeout(120_000);
  const items = await publishScopes(review);
  const page = await visit(review);
  for (const item of items.slice(0, 25)) {
    await select(page, item.title);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await saved(page);
  }
  await send(page, 25, review);
  const [receipt] = (await review.read()).submissions;
  expect(receipt.entries.map((e) => e.itemId).sort()).toEqual(items.slice(0, 25).map((i) => i.id));
  expect(receipt.entries.every((e) => e.decision === "approve")).toBe(true);
  await page.reload();
  await expect(queue(page)).toContainText("25 of 202 reviewed");
  await page.getByRole("button", { name: "Filter review" }).click();
  await page.getByRole("combobox", { name: "Progress" }).selectOption("Open");
  await expect(page.getByRole("button", { name: "Show 177 of 202" })).toBeVisible();
});

test("approve 101 dark screens, defer 101 light screens and reopen one changed scope", async ({
  review,
  visit,
}) => {
  test.setTimeout(180_000);
  const items = await publishScopes(review);
  const page = await visit(review);
  for (const item of items.slice(0, 101)) {
    await select(page, item.title);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await saved(page);
  }
  await page.getByRole("button", { name: "Filter review" }).click();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("light");
  await page.getByRole("button", { name: /Defer 101 unanswered/ }).click();
  await page.getByRole("button", { name: "Defer 101", exact: true }).click();
  await send(page, 202);
  const [receipt] = (await review.read()).submissions;
  expect(receipt.entries).toHaveLength(202);
  for (const decision of ["approve", "defer"]) {
    const expected = decision === "approve" ? items.slice(0, 101) : items.slice(101);
    expect(
      receipt.entries
        .filter((e) => e.decision === decision)
        .map((e) => e.itemId)
        .sort(),
    ).toEqual(expected.map((i) => i.id));
  }
  await review.publish({ ...items[0], parent: 1, question: "Does the new amount stand out?" });
  await expect(queue(page)).toContainText("100 of 202 reviewed");
  await expect(queue(page)).toContainText("101 later");
  await page.getByRole("button", { name: "Filter review" }).click();
  await page.getByRole("combobox", { name: "Progress" }).selectOption("Open");
  await page.getByRole("button", { name: "Show 1 of 202" }).click();
  await expect(queue(page)).toContainText(items[0].title);
});

test("send one selected draft and keep the other private through reload", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment]);
  const page = await visit(review);
  await note(page).fill("Send the cart note");
  await saved(page);
  await select(page, payment.title);
  await note(page).fill("Private until confirmed");
  await saved(page);
  const sheet = await preview(page, 2);
  await sheet.getByRole("button", { name: "Clear selection" }).click();
  await expect(sheet.getByRole("button", { name: "Select changes" })).toBeDisabled();
  await sheet.getByRole("button", { name: "Select all" }).click();
  await sheet.getByRole("checkbox", { name: "Include Checkout · Payment details" }).uncheck();
  await sheet.getByRole("button", { name: "Send 1 change", exact: true }).click();
  await expect(sheet).toBeHidden();
  const first = await review.read();
  expect(first.submissions).toHaveLength(1);
  expect(first.submissions[0].entries).toMatchObject([
    { itemId: cart.id, note: "Send the cart note" },
  ]);
  await page.reload();
  await expect(note(page)).toHaveValue("Private until confirmed");
  await send(page, 1);
  const second = await review.read(first.cursor);
  expect(second.submissions).toHaveLength(1);
  expect(second.submissions[0].entries).toMatchObject([
    { itemId: payment.id, note: "Private until confirmed" },
  ]);
});

test("an arriving receipt during a retry press cannot send the unselected draft", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment]);
  const page = await visit(review);
  await note(page).fill("First note");
  await saved(page);
  await select(page, payment.title);
  await note(page).fill("Keep this private");
  await saved(page);
  const sheet = await preview(page, 2);
  await sheet.getByRole("checkbox", { name: "Include Checkout · Payment details" }).uncheck();
  review.proxy.dropNextReceipt();
  await sheet.getByRole("button", { name: "Send 1 change" }).click();
  await expect(sheet.getByRole("button", { name: "Retry delivery" })).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  const retry = page.getByRole("button", { name: "Retry delivery · 1" });
  await retry.hover();
  await page.mouse.down();
  review.proxy.restoreDelivery();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  const send = page.getByRole("button", { name: "Send feedback · 1" });
  await expect(send).toBeEnabled();
  await page.mouse.up();
  await expect(send).toBeEnabled();
  await expect(sheet).toBeHidden();
  await page.reload();
  await expect(send).toBeEnabled();
  const { submissions } = await review.read();
  expect(submissions).toHaveLength(1);
  expect(submissions[0].entries.map((entry) => entry.itemId)).toEqual([cart.id]);
});

test("a delayed send failure waits for the open request dialog to close", async ({
  review,
  visit,
}) => {
  await review.publish(cart);
  const page = await visit(review);
  await note(page).fill("Original note");
  await saved(page);
  const release = Promise.withResolvers<void>();
  await page.route("**/api/fate", async (route) => {
    if (route.request().postData()?.includes("retryKey")) await release.promise;
    await route.continue();
  });
  review.proxy.dropNextReceipt();
  await page.getByRole("button", { name: "Send feedback · 1" }).click();
  await page.getByRole("button", { name: "Request variants" }).click();
  const instructions = page.getByPlaceholder("Optional instructions");
  await instructions.fill("Keep these instructions");
  release.resolve();
  await expect.poll(() => review.proxy.interrupted).toBe(true);
  await expect(
    page.getByRole("button", { name: "Retry delivery · 1", includeHidden: true }),
  ).toBeEnabled();
  await expect(instructions).toHaveValue("Keep these instructions");
  await page.getByRole("button", { name: "Add request" }).click();
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await expect(sheet.getByRole("button", { name: "Retry delivery" })).toBeEnabled();
  review.proxy.restoreDelivery();
  await sheet.getByRole("button", { name: "Retry delivery" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Request added" }).click();
  await expect(instructions).toHaveValue("Keep these instructions");
  expect((await review.read()).submissions).toHaveLength(1);
});
