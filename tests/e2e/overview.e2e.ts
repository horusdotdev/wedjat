import type { Page } from "@playwright/test";
import type { LocalItem } from "../../src/runtime/api";
import { cart, expect, payment, test } from "./fixtures";
import { note, queue, saved, send } from "./reviewer";

const overview = {
  id: "checkout-intro",
  kind: "overview",
  title: "Two ways to present the total",
  question: "What should customers know before they pay?",
  variants: [
    {
      id: "summary",
      title: "Summary first",
      description: "The order summary shows the amount above a simple Pay button.",
      artifacts: ["before.png"],
    },
    {
      id: "amount",
      title: "Amount on the button",
      description: "The button repeats the total at the point of payment.",
      artifacts: ["after.png"],
    },
  ],
} satisfies LocalItem;

const general = (page: Page) => page.getByRole("textbox", { name: "General feedback" });
const back = (page: Page) => queue(page).getByRole("button", { name: "Overview", exact: true });

test("a last-published overview opens first and accepts a note before reviewing screens", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment]);
  const { cursor } = await review.publish(overview);
  const page = await visit(review);
  const intro = page.getByRole("region", { name: "Overview" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(overview.title);
  await expect(page.locator(".question")).toContainText(overview.question);
  await expect(intro.getByRole("heading", { level: 2 })).toHaveText(
    overview.variants.map((variant) => variant.title),
  );
  for (const variant of overview.variants) await expect(intro).toContainText(variant.description);
  const images = intro.getByRole("button", { name: /Open image/ });
  await expect(images).toHaveCount(2);
  for (const image of await images.all()) await expect(image).toHaveJSProperty("naturalWidth", 390);
  await expect(
    page.getByRole("button", { name: /^(Approve|Discard|Request variants)$/ }),
  ).toHaveCount(0);
  await expect(queue(page)).toContainText("0 of 2 reviewed");
  const message = "Always show the currency next to the total.";
  await general(page).fill(message);
  await saved(page);
  await send(page, 1);
  const { submissions } = await review.read(cursor);
  expect(submissions).toHaveLength(1);
  expect(submissions[0].entries).toMatchObject([
    { itemId: overview.id, revision: 1, note: message, changed: ["note"] },
  ]);
  const [entry] = submissions[0].entries;
  for (const field of ["variantId", "choices", "request", "decision"])
    expect(entry).not.toHaveProperty(field);
  await expect(queue(page)).toContainText("0 of 2 reviewed");
});

test("general feedback survives navigation and travels with a screen decision", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment, overview]);
  const author = "Dana";
  const page = await visit(review, await review.invite({ author, access: "decide" }));
  const message = "Use the same amount format throughout checkout.";
  await general(page).fill(message);
  await page.getByRole("button", { name: "Review screens" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(cart.title);
  await expect(note(page)).toHaveValue("");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await saved(page);
  await back(page).click();
  await expect(general(page)).toHaveValue(message);
  await expect(queue(page)).toContainText("1 of 2 reviewed");
  expect((await review.read()).submissions).toEqual([]);
  await send(page, 2);
  const { submissions } = await review.read();
  expect(submissions).toHaveLength(1);
  expect(submissions[0].author).toBe(author);
  expect(submissions[0].entries).toHaveLength(2);
  expect(submissions[0].entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ itemId: overview.id, note: message, changed: ["note"] }),
      expect.objectContaining({ itemId: cart.id, decision: "approve", changed: ["decision"] }),
    ]),
  );
});

test("the overview stays keyboard-accessible but does not count toward bulk actions", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment, overview]);
  const page = await visit(review);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(overview.title);
  await page.keyboard.press("ArrowRight");
  await expect(heading).toHaveText(cart.title);
  await page.keyboard.press("ArrowRight");
  await expect(heading).toHaveText(payment.title);
  await page.keyboard.press("ArrowLeft");
  await expect(heading).toHaveText(cart.title);
  const group = queue(page).getByRole("button", { name: cart.title, exact: true });
  await expect(group).toHaveAccessibleDescription("Checkout");
  await expect(group).toBeVisible();
  await expect(back(page).or(group).first()).toHaveAccessibleName("Overview");
  await back(page).press("Enter");
  await expect(heading).toHaveText(overview.title);
  await page.getByRole("button", { name: "Filter review" }).click();
  await expect(page.getByRole("button", { name: "Show 2 of 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Defer 2 unanswered/ })).toBeVisible();
  await page.getByRole("searchbox", { name: "Find a screen" }).fill(payment.title);
  await page.getByRole("button", { name: "Show 1 of 2" }).click();
  await expect(heading).toHaveText(payment.title);
  await back(page).press("Enter");
  await expect(heading).toHaveText(overview.title);
});

test("a screen-only invitation has no overview or general feedback", async ({ review, visit }) => {
  await review.publish([cart, payment, overview]);
  const link = await review.invite({
    author: "Copy editor",
    access: "feedback",
    itemIds: [payment.id],
  });
  const page = await visit(review, link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(payment.title);
  await expect(queue(page)).toContainText("0 of 1 reviewed");
  await expect(back(page)).toHaveCount(0);
  await expect(general(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Overview" })).toHaveCount(0);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 360, height: 740 },
]) {
  test(`long prompts wrap within the review at ${viewport.width}px`, async ({ review, visit }) => {
    const question = `Compare the button to the order summary for ${"checkout".repeat(32)}. ${cart.question}`;
    await review.publish([
      { ...cart, question },
      { ...overview, question },
    ]);
    const page = await visit(review, undefined, { viewport, isMobile: viewport.width === 360 });
    const documentFits = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    await expect(page.getByRole("region", { name: "Overview" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Read more" })).toBeInViewport();
    await expect.poll(documentFits).toBe(true);
    await page.getByRole("button", { name: "Review screens" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(cart.title);
    const prompt = page.locator(".question");
    await expect(prompt).toContainText(question);
    await expect(prompt).toBeInViewport();
    await expect
      .poll(() => prompt.evaluate((element) => element.scrollWidth <= element.clientWidth))
      .toBe(true);
    await expect.poll(documentFits).toBe(true);
    await expect(note(page)).toBeInViewport();
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeInViewport();
    await prompt.getByRole("button", { name: "Read more" }).click();
    await expect(page.getByRole("dialog", { name: cart.title })).toContainText(question);
    await expect.poll(documentFits).toBe(true);
  });
}
