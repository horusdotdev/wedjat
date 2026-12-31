import type { Locator, Page } from "@playwright/test";
import { cart, expect, test } from "./fixtures";
import { note, saved, send } from "./reviewer";

const longText = "Check the total before paying. ".repeat(85).trimEnd();

async function layout(page: Page, input: Locator, action: Locator) {
  const image = page.getByRole("button", { name: /Open image/ });
  await expect(image).toHaveJSProperty("naturalWidth", 390);
  await expect(image).toBeInViewport();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  return {
    preview: await image.boundingBox(),
    action: await action.boundingBox(),
    send: await page.getByRole("button", { name: /^Send feedback/ }).boundingBox(),
    textWidth: await input.evaluate((field) => field.clientWidth),
  };
}

async function dragScrollbar(page: Page, surface: Locator) {
  await surface.evaluate((field) => (field.scrollTop = 0));
  await surface.hover();
  const thumb = page.locator('.overlay-thumb[data-axis="y"][data-active]');
  await expect(thumb).toBeVisible();
  await expect(thumb).toHaveJSProperty("inert", false);
  const box = (await thumb.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 32, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => surface.evaluate((field) => field.scrollTop)).toBeGreaterThan(0);
}

test("the note scrollbar stays draggable in a reopened shortcuts dialog", async ({
  review,
  visit,
}) => {
  await review.publish(cart);
  const page = await visit(review, undefined, { viewport: { width: 980, height: 430 } });
  const field = note(page);
  await field.fill(longText);
  await dragScrollbar(page, field);
  const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  for (let opening = 0; opening < 2; opening++) {
    await page.getByRole("button", { name: "Review options" }).click();
    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    await dragScrollbar(page, page.locator(".sheet").filter({ has: shortcuts }));
    await page.keyboard.press("Escape");
    await expect(shortcuts).toBeHidden();
  }
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`typing and saving notes leave previews and actions in place at ${viewport.width}px`, async ({
    review,
    visit,
  }) => {
    await review.publish([
      {
        id: "intro",
        title: "Checkout overview",
        kind: "overview",
        scope: cart.scope,
        variants: [
          {
            id: "total",
            title: "Summary",
            description: "The order total.",
            artifacts: ["after.png"],
          },
        ],
      },
      { ...cart, variants: [cart.variants[1]] },
    ]);
    const mobile = viewport.width === 390;
    const page = await visit(review, undefined, { viewport, isMobile: mobile, hasTouch: mobile });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const next = button("Review screens");
    const general = page.getByRole("textbox", { name: "General feedback" });
    const title = page.getByRole("heading", { level: 1 });
    const initial = await layout(page, general, next);
    await general.fill("First line");
    const firstLine = await layout(page, general, next);
    await saved(page);
    await page.keyboard.insertText(longText);
    await saved(page);
    expect(await general.evaluate((field) => field.scrollHeight > field.clientHeight)).toBe(true);
    expect(await layout(page, general, next)).toEqual(initial);
    expect(firstLine).toEqual(initial);
    await expect(page.locator("main header").getByRole("status")).toHaveText("Saved");
    await expect(page.locator(".composer").getByRole("status")).toHaveCount(0);
    if (!mobile) await dragScrollbar(page, general);
    await expect(general).toBeFocused();
    await title.click();
    await expect(general).toHaveCSS("height", "24px");
    expect(await layout(page, general, next)).toEqual(initial);
    await next.click();

    await expect(title).toHaveText(cart.title);
    const field = note(page);
    const approve = button("Approve");
    const detail = await layout(page, field, approve);
    await button("Comment").click();
    await page.getByRole("button", { name: /Place a pin/ }).click();
    await page.getByRole("textbox", { name: "Comment", exact: true }).fill("Check this");
    await page.keyboard.press("Enter");
    await expect(button("Edit annotation 1: Check this")).toBeVisible();
    await field.focus();
    await page.keyboard.insertText(longText);
    await saved(page);
    expect(await field.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    if (!mobile) await dragScrollbar(page, field);
    await expect(field).toBeFocused();
    expect(await layout(page, field, approve)).toEqual(detail);
    await title.click();
    await expect(field).toHaveCSS("height", "24px");
    expect(await layout(page, field, approve)).toEqual(detail);
    await button("Edit annotation 1: Check this").click();
    const comment = page.getByRole("textbox", { name: "Comment", exact: true });
    await expect(comment).toHaveValue("Check this");
    await comment.press("Escape");
    await approve.click();
    await expect(button("Approved")).toHaveAttribute("aria-pressed", "true");
    await send(page, 2);
    const [delivery] = (await review.read()).submissions;
    expect(delivery.entries.find((entry) => entry.itemId === cart.id)).toMatchObject({
      note: longText,
      annotations: [{ text: "Check this" }],
      decision: "approve",
    });
  });
}
