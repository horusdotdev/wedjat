import { expect, proposal, test } from "./fixtures";
import { queue, select, send } from "./reviewer";

test("opening a long queue restores section context and neighbors after search and reload", async ({
  review,
  visit,
}) => {
  const card = (n: number) => ({
    ...proposal("card-" + n, "Travel card " + n),
    section: n <= 160 ? "Ferries" : "Tickets",
  });
  const published = await review.publish(card(1));
  const variants = published.items[0].variants;
  await review.publish(Array.from({ length: 319 }, (_, i) => ({ ...card(i + 2), variants })));
  const page = await visit(review, review.url, { viewport: { width: 390, height: 844 } });
  const open = page.getByRole("button", { name: "Review queue" });
  const nav = queue(page);
  const search = nav.getByRole("searchbox", { name: "Find a screen" });
  const row = (n: number) => nav.getByRole("button", { name: card(n).title, exact: true });
  async function checkPosition(n: number) {
    await expect(search).toHaveValue("");
    await expect(row(n)).toHaveAttribute("aria-current", "page");
    await expect(row(n)).toHaveAccessibleDescription(card(n).section);
    for (const neighbor of [n - 1, n, n + 1])
      await expect(row(neighbor)).toBeInViewport({ ratio: 1 });
  }
  await open.click();
  await search.fill("307");
  await search.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(card(307).title);
  await open.click();
  await checkPosition(307);
  await row(308).click();
  await open.click();
  await checkPosition(308);
  await search.fill("148");
  await expect(nav).toContainText("1 match");
  await row(148).click();
  await open.click();
  await checkPosition(148);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });
  await checkPosition(148);
  await page.reload();
  await checkPosition(148);
  await search.fill("Tickets");
  await row(308).click();
  await checkPosition(308);
});

test("Open keeps the completed screen pinned and navigates to the next remaining match", async ({
  review,
  visit,
}) => {
  await review.publish([1, 2, 3].map((n) => proposal("layout-" + n, "Layout " + n)));
  const page = await visit(review, review.url, { viewport: { width: 390, height: 844 } });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const title = page.getByRole("heading", { level: 1 });
  await button("Review queue").click();
  await button("Filter review").click();
  await page.getByRole("combobox", { name: "Progress" }).selectOption("Open");
  await button("Show 3 of 3").click();
  await button("Next item").click();
  await button("Approve").click();
  await expect(title).toHaveText("Layout 2");
  await button("Next item").click();
  await expect(title).toHaveText("Layout 3");
  await button("Approve").click();
  await expect(title).toHaveText("Layout 3");
  await expect(button("Next item")).toBeVisible();
  await button("Review options").click();
  await expect(button("Previous")).toBeVisible();
  await button("Next").click();
  await expect(title).toHaveText("Layout 1");
  await expect(button("Next item")).toBeHidden();
  await button("Approve").click();
  await expect(button("Next item")).toBeHidden();
});

test("delivery changes row labels without changing decisions or review progress", async ({
  review,
  visit,
}) => {
  await review.publish([1, 2, 3, 4].map((n) => proposal("layout-" + n, "Layout " + n)));
  const page = await visit(review);
  const nav = queue(page);
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.click();
  await send(page, 1);
  for (const n of [2, 3]) {
    await select(page, "Layout " + n);
    await approve.click();
  }
  await expect(nav).toContainText("3 of 4 reviewed");
  await expect(nav).toContainText("1 sent · 2 drafts");
  await expect(nav.getByRole("button", { name: /Approved/ })).toHaveCount(0);
  await nav.getByRole("button", { name: "Done 3" }).click();
  await expect(nav.getByRole("button", { name: /Approved Draft/ })).toHaveCount(2);
  await send(page, 2);
  await expect(nav).toContainText("3 of 4 reviewed");
  await expect(nav.getByRole("button", { name: /Approved Sent/ })).toHaveCount(3);
  await expect(nav.getByText("Draft", { exact: true })).toHaveCount(0);
});

test("the queue separates decisions from notes and puts a revised approval first", async ({
  review,
  visit,
}) => {
  const items = [1, 2, 3].map((n) => proposal("layout-" + n, "Layout " + n));
  await review.publish(items);
  const page = await visit(review);
  const nav = queue(page);
  const title = page.getByRole("heading", { level: 1 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const next = nav.locator('[data-next="true"]');
  await select(page, "Layout 3");
  await button("Approve").click();
  await expect(title).toHaveText("Layout 3");
  await expect(next).toContainText("Layout 1");
  await send(page, 1);
  await page.reload();
  await expect(title).toHaveText("Layout 1");
  await expect(nav).not.toContainText("Layout 3");
  const field = page.getByRole("textbox", { name: "Note for Layout 1" });
  await field.fill("Still deciding");
  await expect(next).toContainText("Layout 1");
  await review.publish({ ...items[2], parent: 1, question: "New delivery step" });
  await expect(next).toContainText("Layout 3", { timeout: 15000 });
  await expect(title).toHaveText("Layout 1");
  await expect(field).toHaveValue("Still deciding");
  await expect(button("Done 0")).toBeVisible();
  await next.click();
  await expect(page.getByText("New delivery step")).toBeVisible();
  await expect(button("Approve")).toHaveAttribute("aria-pressed", "false");
  await button("Approve").click();
  await button("Done 1").click();
  await expect(nav).toContainText("Layout 3");
  await button("Approved").click();
  await expect(next).toContainText("Layout 3");
});

test("Later survives a phone reload and resuming keeps the note", async ({ review, visit }) => {
  await review.publish([proposal("a", "First"), proposal("b", "Second")]);
  const page = await visit(review, review.url, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const tap = (name: string) => page.getByRole("button", { name, exact: true }).tap();
  const field = page.getByRole("textbox", { name: "Note for First" });
  await field.fill("Check with Sam");
  await tap("Review options");
  await tap("Save for later");
  await send(page, 1);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Second");
  await tap("Review queue");
  await expect(queue(page)).not.toContainText("First");
  await tap("Later 1");
  await queue(page).getByRole("button", { name: /First/ }).tap();
  await expect(field).toHaveValue("Check with Sam");
  await tap("Review options");
  await tap("Resume item");
  await tap("Review queue");
  await expect(queue(page)).toContainText("First");
  await expect(queue(page).getByRole("button", { name: "Later 0" })).toBeVisible();
});
