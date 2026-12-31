import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { cart, expect, test } from "./fixtures";
import { note, saved, send } from "./reviewer";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const comment = (page: Page) => page.getByRole("textbox", { name: "Comment", exact: true });
const tag = (page: Page, text: string) => button(page, "Edit annotation 1: " + text);

const checkout = {
  ...cart,
  variants: [{ id: "flow", title: "Checkout", artifacts: ["checkout.html"] }],
};
const prototype = `<!doctype html>
  <meta name="wedjat-screen" content="total" data-label="Total">
  <meta name="wedjat-screen" content="details" data-label="Details">
  <meta name="wedjat-theme" content="light dark">
  <style>button{position:absolute;inset:20%;width:60%;height:60%}</style>
  <button>Pay</button>
  <script>
    const button = document.querySelector("button");
    button.onclick = () => button.textContent = "Paid";
  </script>`;

// Drive the physical coordinates of the fitted, possibly zoomed, evidence.
async function surface(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = (await locator.boundingBox())!;
  return (x: number, y: number) => ({
    x: box.x + x * box.width,
    y: box.y + y * box.height,
  });
}

test("a drawn area stays inline through editing, reload and delivery to the agent", async ({
  review,
  visit,
}) => {
  const { items } = await review.publish(cart);
  const page = await visit(review, undefined, { viewport: { width: 1440, height: 900 } });
  // Long text on both sides of a tag used to create nested scrollbars.
  const before = "Cart 🛒 " + "subtotal ".repeat(100);
  const after = "description".repeat(90);
  const input = note(page);
  await input.fill(before + after);
  await input.evaluate(
    (field: HTMLTextAreaElement, offset) => field.setSelectionRange(offset, offset),
    before.length,
  );
  await page.getByRole("heading", { name: cart.title, exact: true }).click();
  await saved(page);
  const image = page.getByAltText("After", { exact: true });
  await expect(image).toHaveJSProperty("naturalWidth", 390);
  await page.keyboard.press("c");
  const point = await surface(image);
  const from = point(0.25, 0.3);
  const to = point(0.75, 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(comment(page)).toBeFocused();
  await page.keyboard.type("Tighten spacing");
  await expect(tag(page, "Tighten spacing")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(comment(page)).toBeHidden();
  await expect(button(page, "Edit area 1")).toBeVisible();
  await tag(page, "Tighten spacing").click();
  await expect(comment(page)).toBeFocused();
  await comment(page).fill("Align totals");
  await page.keyboard.press("Enter");
  await saved(page);
  expect((await review.read()).submissions).toEqual([]);

  await page.reload();
  await expect(tag(page, "Align totals")).toBeVisible();
  await expect(input).toHaveCSS("line-height", "24px");
  expect((await tag(page, "Align totals").boundingBox())!.height).toBe(24);
  const scrollers = await page
    .locator(".note")
    .evaluate(
      (root) =>
        [root, ...root.querySelectorAll("*")].filter(
          (el) =>
            /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight,
        ).length,
    );
  expect(scrollers).toBe(1);

  // Editing the surrounding rich text moves the tag without serializing its label.
  await input.focus();
  await input.press("ControlOrMeta+a");
  await input.press("ArrowLeft");
  const prefix = "Review ";
  await page.keyboard.type(prefix);
  await saved(page);
  await expect(tag(page, "Align totals")).toBeVisible();
  await send(page, 1);
  const [delivery] = (await review.read()).submissions;
  expect(delivery.entries).toMatchObject([
    {
      itemId: cart.id,
      revision: 1,
      note: prefix + before + after,
      changed: expect.arrayContaining(["note", "annotations"]),
      annotations: [
        {
          id: expect.any(String),
          variantId: "new",
          assetId: items[0].variants[1].artifacts[0].id,
          offset: prefix.length + before.length,
          text: "Align totals",
          x: expect.closeTo(0.25, 2),
          y: expect.closeTo(0.3, 2),
          width: expect.closeTo(0.5, 2),
          height: expect.closeTo(0.2, 2),
        },
      ],
    },
  ]);
});

test("Try preserves interactive state, and a tag restores its preview screen and theme", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "checkout.html"), prototype);
  const { items } = await review.publish(checkout);
  const page = await visit(review);
  const screen = page.getByRole("combobox", { name: "Prototype screen" });
  const guest = page.frameLocator("iframe").getByRole("button");
  await expect(guest).toHaveText("Pay");
  await button(page, "Try").click();
  // Hit-test in fitted page coordinates, not unscaled iframe coordinates.
  const pay = (await surface(guest))(0.5, 0.5);
  await page.mouse.click(pay.x, pay.y);
  await expect(guest).toHaveText("Paid");
  await button(page, "Comment").click();
  await screen.selectOption("details");
  await button(page, "Light prototype").click();
  await page.keyboard.press("p");
  await expect(comment(page)).toBeFocused();
  await button(page, "Rename").click();
  await page.keyboard.press("Escape");
  await expect(guest).toHaveText("Paid");
  await saved(page);
  await page.reload();
  await expect(screen).toHaveValue("total");
  await expect(button(page, "Dark prototype")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Edit pin 1")).toHaveCount(0);
  await tag(page, "Rename").click();
  await expect(screen).toHaveValue("details");
  await expect(button(page, "Light prototype")).toHaveAttribute("aria-pressed", "true");
  await expect(comment(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "Edit pin 1")).toBeVisible();
  await send(page, 1);
  const [delivery] = (await review.read()).submissions;
  expect(delivery.entries[0]).toMatchObject({
    changed: ["annotations"],
    annotations: [
      {
        variantId: "flow",
        assetId: items[0].variants[0].artifacts[0].id,
        text: "Rename",
        offset: 0,
        screen: "details",
        theme: "light",
        x: expect.closeTo(0.5, 2),
        y: expect.closeTo(0.5, 2),
        width: 0,
        height: 0,
      },
    ],
  });

  await tag(page, "Rename").click();
  await button(page, "Delete comment").click();
  await expect(tag(page, "Rename")).toHaveCount(0);
  await expect(button(page, "Edit pin 1")).toHaveCount(0);
  await saved(page);
  await send(page, 1);
  const [cleared] = (await review.read(delivery.cursor)).submissions;
  expect(cleared.entries[0].previousSubmissionId).toBe(delivery.id);
  expect(cleared.entries[0].changed).toEqual(["annotations"]);
  expect(cleared.entries[0].annotations).toBeUndefined();
});

test("inserting an earlier tag in another tab keeps the open comment on its original mark", async ({
  review,
  visit,
}) => {
  await review.publish({ ...cart, variants: [cart.variants[1]] });
  const first = await visit(review);
  await note(first).fill("A new total");
  await note(first).evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(5, 5));
  await first.getByRole("heading", { name: cart.title, exact: true }).click();
  await first.keyboard.press("p");
  await comment(first).fill("Align");
  await first.keyboard.press("Enter");
  await saved(first);
  await tag(first, "Align").click();
  await expect(comment(first)).toBeFocused();

  const second = await visit(review);
  await expect(tag(second, "Align")).toBeVisible();
  await note(second).focus();
  await second.keyboard.press("ControlOrMeta+a");
  await second.keyboard.press("ArrowLeft");
  await second.keyboard.press("ArrowRight");
  await second.getByRole("heading", { name: cart.title, exact: true }).click();
  await second.keyboard.press("a");
  await comment(second).fill("Rename");
  await second.keyboard.press("Enter");
  await saved(second);

  await expect(tag(first, "Rename")).toBeVisible();
  await expect(button(first, "Edit annotation 2: Align")).toBeVisible();
  await expect(comment(first)).toBeFocused();
  await first.keyboard.press("End");
  await first.keyboard.type(" it");
  await first.keyboard.press("Enter");
  await saved(first);
  await send(first, 1);
  const [delivery] = (await review.read()).submissions;
  expect(delivery.entries[0]).toMatchObject({
    note: "A new total",
    annotations: [
      { text: "Rename", offset: 1 },
      { text: "Align it", offset: 5, width: 0, height: 0 },
    ],
  });
});

test("the Comment menu gives the new pin focus and allows keyboard adjustment", async ({
  review,
  visit,
}) => {
  await review.publish({ ...cart, variants: [cart.variants[1]] });
  const page = await visit(review);
  await expect(page.locator(".comment-layer")).toBeVisible();
  await button(page, "Comment").click();
  await page.getByRole("button", { name: /Place a pin/ }).click();
  await expect(comment(page)).toBeFocused();
  await page.keyboard.type("Move this");
  await page.keyboard.press("Shift+Tab");
  await expect(button(page, "Move pin 1 with arrow keys")).toBeFocused();
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(comment(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("1");
  await expect(comment(page)).toBeFocused();
  await expect(comment(page)).toHaveValue("Move this");
  await page.keyboard.press("Escape");
  await saved(page);
  await send(page, 1);
  const [delivery] = (await review.read()).submissions;
  const [pin] = delivery.entries[0].annotations!;
  expect(pin.x).toBeLessThan(0.5);
  expect(pin.y).toBeCloseTo(0.5);
  expect(pin.text).toBe("Move this");
});

for (const live of [false, true]) {
  test(
    live
      ? "first touch hold and drag draws on the prototype without tapping it"
      : "a pinch zooms the screenshot in place and a stationary hold drops a pin",
    async ({ home, review, visit }) => {
      if (live) await writeFile(join(home, "checkout.html"), prototype);
      await review.publish(live ? checkout : { ...cart, variants: [cart.variants[1]] });
      const page = await visit(review, undefined, {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce",
      });
      const preview = page.locator(live ? "iframe" : ".media-surface img");
      if (live) await expect(page.frameLocator("iframe").getByRole("button")).toHaveText("Pay");
      else await expect(preview).toHaveJSProperty("naturalWidth", 390);
      const session = await page.context().newCDPSession(page);
      const touch = (
        type: "touchStart" | "touchMove" | "touchEnd",
        ...points: { x: number; y: number }[]
      ) =>
        session.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: points.map((p, id) => ({ ...p, id })),
        });
      if (!live) {
        const initial = await surface(preview);
        const width = (await preview.boundingBox())!.width;
        await touch("touchStart", initial(0.4, 0.5), initial(0.6, 0.5));
        await touch("touchMove", initial(0.3, 0.5), initial(0.7, 0.5));
        await touch("touchEnd");
        await expect
          .poll(async () => (await preview.boundingBox())!.width)
          .toBeGreaterThan(width * 1.5);
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(comment(page)).toHaveCount(0);
      }
      const point = await surface(preview);
      await touch("touchStart", point(0.4, 0.4));
      await expect(page.locator(".comment-ghost .comment-badge")).toBeVisible();
      if (live) await touch("touchMove", point(0.7, 0.6));
      await touch("touchEnd");
      await expect(comment(page)).toBeFocused();
      await page.keyboard.type("Remove");
      await button(page, "Close comment").tap();
      await tag(page, "Remove").tap();
      await expect(comment(page)).toBeFocused();
      await comment(page).fill("Redesign");
      await button(page, "Close comment").tap();
      await saved(page);
      if (live) await expect(page.frameLocator("iframe").getByRole("button")).toHaveText("Pay");
      expect((await review.read()).submissions).toEqual([]);
      await send(page, 1);
      const [delivery] = (await review.read()).submissions;
      expect(delivery.entries[0].annotations).toMatchObject([
        {
          text: "Redesign",
          variantId: live ? "flow" : "new",
          x: expect.closeTo(0.4, 2),
          y: expect.closeTo(0.4, 2),
          width: live ? expect.closeTo(0.3, 2) : 0,
          height: live ? expect.closeTo(0.2, 2) : 0,
        },
      ]);
    },
  );
}

test("Comment intercepts taps and mouse holds across expansion while Try keeps the live screen", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "checkout.html"), prototype);
  await review.publish(checkout);
  const page = await visit(review);
  const guest = page.frameLocator("iframe").getByRole("button");
  const frame = page.locator("iframe");
  await expect(guest).toHaveText("Pay");
  await expect(page.getByText("Hold to comment", { exact: true })).toBeHidden();
  const hint = page.getByText("Tap Try to interact", { exact: true });
  await expect(hint).toBeHidden();
  const center = (await surface(frame))(0.5, 0.5);
  await page.mouse.click(center.x, center.y);
  await expect(hint).toBeVisible();
  await expect(guest).toHaveText("Pay");
  await expect(comment(page)).toHaveCount(0);

  await button(page, "Expand Checkout").click();
  await expect(button(page, "Comment")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Pan preview")).toHaveCount(0);
  const point = await surface(frame);
  const start = point(0.35, 0.35);
  const end = point(0.65, 0.6);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const ghost = page.locator(".comment-ghost");
  await expect(ghost.locator(".comment-badge")).toBeVisible();
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await expect(ghost).toHaveAttribute("data-point", "false");
  await expect(comment(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(comment(page)).toBeFocused();
  await comment(page).fill("Check this total");
  await comment(page).press("Enter");
  await expect(guest).toHaveText("Pay");
  await button(page, "Try").click();
  await expect(button(page, "Edit area 1")).toHaveCount(0);
  await page.mouse.click(start.x, start.y);
  await expect(guest).toHaveText("Paid");
  await button(page, "Close viewer").click();
  await expect(button(page, "Try")).toHaveAttribute("aria-pressed", "true");
  await expect(guest).toHaveText("Paid");
  await button(page, "Comment").click();
  await button(page, "Edit area 1").click();
  await expect(comment(page)).toHaveValue("Check this total");
  await comment(page).press("Enter");
  await saved(page);
  await send(page, 1);
  const [delivery] = (await review.read()).submissions;
  expect(delivery.entries[0].annotations).toMatchObject([
    {
      text: "Check this total",
      x: expect.closeTo(0.35, 2),
      y: expect.closeTo(0.35, 2),
      width: expect.closeTo(0.3, 2),
      height: expect.closeTo(0.25, 2),
    },
  ]);
});

test("on a small screen expanded touch distinguishes tap, pan, hold and hold then drag", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "checkout.html"), prototype);
  await review.publish(checkout);
  const page = await visit(review, undefined, {
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const guest = page.frameLocator("iframe").getByRole("button");
  const frame = page.locator("iframe");
  await expect(guest).toHaveText("Pay");
  await button(page, "Expand Checkout").tap();
  for (const name of ["Comment", "Try", "Zoom in"])
    await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  const point = (await surface(frame))(0.5, 0.5);
  await page.touchscreen.tap(point.x, point.y);
  await expect(page.getByText("Tap Try to interact", { exact: true })).toBeVisible();
  await expect(comment(page)).toHaveCount(0);
  await expect(guest).toHaveText("Pay");

  await button(page, "Zoom in").tap();
  await expect(button(page, "Fit to window")).toHaveText("150%");
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = point.x, y = point.y) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y }],
    });
  const initial = (await frame.boundingBox())!;
  await touch("touchStart");
  await touch("touchMove", point.x, point.y - 36);
  await touch("touchEnd");
  await expect.poll(async () => (await frame.boundingBox())!.y).toBeCloseTo(initial.y - 36, 0);
  await expect(comment(page)).toHaveCount(0);
  const ghost = page.locator(".comment-ghost");
  await touch("touchStart");
  await expect(ghost.locator(".comment-badge")).toBeVisible();
  await touch("touchMove", point.x + 55, point.y + 62);
  await expect(ghost).toHaveAttribute("data-point", "false");
  const rect = (await ghost.boundingBox())!;
  expect(rect.width).toBeCloseTo(55, 0);
  expect(rect.height).toBeCloseTo(62, 0);
  await touch("touchEnd");
  await expect(comment(page)).toBeFocused();
  await comment(page).fill("Touch area");
  await button(page, "Close comment").tap();
  await touch("touchStart", point.x, point.y - 60);
  await expect(ghost.locator(".comment-badge")).toBeVisible();
  await touch("touchEnd");
  await expect(comment(page)).toBeFocused();
  await comment(page).fill("Touch pin");
  await button(page, "Close comment").tap();
  await expect(guest).toHaveText("Pay");
  await button(page, "Close viewer").tap();
  await expect(button(page, "Comment")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Edit area 1")).toBeVisible();
  await expect(button(page, "Edit pin 2")).toBeVisible();
  await saved(page);
});
