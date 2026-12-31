import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, payment, test } from "./fixtures";
import { note, saved, send } from "./reviewer";

test("touch comparison, theme and keyboard focus at phone and desktop sizes", async ({
  review,
  visit,
}) => {
  const designs = ["List", "Compact", "Minimal"];
  await review.publish([
    {
      ...cart,
      kind: "concept",
      suggestion: { choices: ["design1"], reason: "Keeps the total in view." },
      variants: designs.map((title, i) => ({
        id: "design" + i,
        title,
        artifacts: [i === 0 ? "before.png" : "after.png"],
      })),
    },
    payment,
  ]);
  const page = await visit(review, review.url, {
    viewport: { width: 360, height: 800 },
    reducedMotion: "reduce",
    colorScheme: "dark",
    hasTouch: true,
    isMobile: true,
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const capture = async (label: string) => {
    const dir = process.env.WEDJAT_SCREENS;
    if (dir) {
      await mkdir(dir, { recursive: true });
      await page.screenshot({ path: join(dir, label + ".png") });
    }
  };
  await expect(button("List")).toBeInViewport();
  await expect(
    page.getByRole("group", { name: "Compact", exact: true }),
  ).toHaveAccessibleDescription("Suggested");
  const suggestion = button("Suggested · Compact");
  await expect(suggestion).toBeInViewport();
  await suggestion.tap();
  await expect(page.getByRole("dialog")).toContainText("Keeps the total in view.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Send feedback/ })).toBeDisabled();
  await expect(page.locator("body")).toHaveClass(/dark/);
  const strip = page.getByRole("group", { name: "Compare previews" });
  await expect(strip).toHaveCSS("scroll-snap-type", /x mandatory/);
  await capture("360dark");
  await strip.evaluate((node) => node.scrollTo({ left: node.scrollWidth, behavior: "instant" }));
  await expect(page.getByRole("combobox", { name: "Variant" })).toHaveValue("design2");
  await button("Minimal").tap();
  await saved(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(button("Minimal")).toHaveAttribute("aria-pressed", "true");
  await capture("375dark");
  await button("Review options").tap();
  await button("Light mode").tap();
  await expect(page.locator("body")).not.toHaveClass(/dark/);
  await capture("375sheet");
  await page.keyboard.press("Escape");
  await expect(button("Review options")).toBeFocused();
  await button("Next item").tap();
  await expect(button("Approve")).toBeInViewport();
  await capture("375light");
  await button("Approve").tap();
  await saved(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(button("Expand After")).toBeInViewport();
  await note(page).focus();
  await page.keyboard.type("Keep the total");
  await saved(page);
  await capture("desktop");
  await button("Expand After").focus();
  await page.keyboard.press("Enter");
  await expect(button("Close viewer")).toBeVisible();
  await capture("viewer");
  await page.keyboard.press("Escape");
  await expect(button("Expand After")).toBeFocused();
  await expect(note(page)).toHaveValue("Keep the total");
  await expect(page.getByRole("button", { name: "Send feedback · 2" })).toBeEnabled();
  await button("Dark mode").click();
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/dark/);
  await expect(note(page)).toHaveValue("Keep the total");
  await capture("desktopdark");
});

test("holding Send opens the picker without sending, and tapping sends the latest note", async ({
  review,
  visit,
}) => {
  await review.publish(cart);
  const page = await visit(review, review.url, {
    viewport: { width: 320, height: 640 },
    isMobile: true,
    hasTouch: true,
  });
  await note(page).fill("Pending");
  await saved(page);
  const send = page.getByRole("button", { name: "Send feedback · 1" });
  const options = page.getByRole("button", { name: "Choose feedback to send" });
  for (const control of [send, options, note(page)]) {
    await expect(control).toBeInViewport({ ratio: 1 });
    expect((await control.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  }
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  const touch = await page.context().newCDPSession(page);
  const { x, y, width, height } = (await send.boundingBox())!;
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: x + width / 2, y: y + height / 2 }],
  });
  await expect(sheet).toBeVisible();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(sheet.getByRole("checkbox")).toBeChecked();
  await page.keyboard.press("Escape");
  await options.press("Enter");
  await expect(sheet).toContainText("Pending");
  await page.keyboard.press("Escape");
  expect((await review.read()).submissions).toEqual([]);
  await note(page).fill("Final edit");
  await send.tap();
  await expect(page.getByRole("status").filter({ hasText: "Sent 1 ·" })).toBeVisible();
  expect((await review.read()).submissions[0].entries[0].note).toBe("Final edit");
});

test("variant requests preserve their reviewed status and never offer unavailable targets", async ({
  review,
  visit,
}) => {
  await review.publish([
    {
      ...cart,
      variants: [
        { id: "pending", title: "Unpublished", status: "pending", artifacts: [] },
        { id: "failed", title: "Failed", status: "failed", artifacts: [] },
        cart.variants[1],
      ],
    },
    payment,
  ]);
  const page = await visit(review);
  await page.getByRole("button", { name: "Request variants" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("390 × 844 · dark · r1");
  const target = sheet.getByRole("combobox", { name: "Based on" });
  await expect(target).toHaveValue("new");
  await expect(target.getByRole("option", { name: "Unpublished" })).toBeDisabled();
  await expect(target.getByRole("option", { name: "Failed" })).toBeDisabled();
  await sheet.getByRole("spinbutton", { name: "Alternatives" }).fill("1");
  await sheet.getByRole("button", { name: "Add request" }).click();
  await saved(page);
  await page.getByRole("button", { name: "Send feedback · 1" }).click({ button: "right" });
  await expect(sheet).toContainText("Request 1 variant of After");
  await sheet.getByRole("button", { name: "Send 1 change" }).click();
  await expect(sheet).toBeHidden();
  await page.reload();
  const nav = page.getByRole("navigation");
  await expect(nav).toContainText("1 of 2 reviewed");
  await nav.getByRole("button", { name: "Done 1", exact: true }).click();
  await expect(nav.getByRole("button", { name: /Cart total/ })).toContainText("Request sent");
  expect((await review.read()).submissions).toHaveLength(1);
});

test("live edits block stale requests and mixed choices without overwriting the other tab", async ({
  review,
  visit,
}) => {
  await review.publish({
    ...cart,
    kind: "concept",
    variants: cart.variants.map(({ id, title, artifacts }) => ({ id, title, artifacts })),
  });
  const first = await visit(review),
    second = await visit(review);
  const sheet = second.getByRole("dialog");
  await second.getByRole("button", { name: "Request variants" }).click();
  await sheet.getByPlaceholder("Optional instructions").fill("Try another label");
  await note(first).fill("First update");
  await saved(first);
  await expect(sheet.getByRole("alert")).toContainText("draft changed");
  await expect(sheet.getByRole("button", { name: "Add request" })).toBeDisabled();
  await second.keyboard.press("Escape");
  await second.getByRole("button", { name: "Review options" }).click();
  await sheet.getByRole("button", { name: "Combine designs" }).click();
  await sheet.getByRole("checkbox", { name: "Before" }).check();
  await note(first).fill("Second update");
  await saved(first);
  await expect(sheet.getByRole("alert")).toContainText("draft changed");
  await expect(sheet.getByRole("button", { name: "Choose 1" })).toBeDisabled();
  await second.keyboard.press("Escape");
  await expect(note(second)).toHaveValue("Second update");
});

test("editing a whole-screen request after reload preserves its scope through delivery", async ({
  review,
  visit,
}) => {
  await review.publish(cart);
  const page = await visit(review);
  const dialog = page.getByRole("dialog", { name: "Request variants" });
  const target = dialog.getByRole("combobox", { name: "Based on" });
  await page.getByRole("button", { name: "Request variants" }).click();
  await expect(target).toHaveValue("new");
  await target.selectOption("");
  await dialog.getByRole("button", { name: "Add request" }).click();
  await saved(page);
  await page.reload();
  await page.getByRole("button", { name: "Request added" }).click();
  await expect(target).toHaveValue("");
  await dialog.getByPlaceholder("Optional instructions").fill("Revisit the entire checkout");
  await dialog.getByRole("button", { name: "Update request" }).click();
  await saved(page);
  await send(page, 1);
  await expect(page.getByRole("dialog")).toBeHidden();
  const [receipt] = (await review.read()).submissions;
  expect(receipt.entries[0].request).toEqual({ count: 2, text: "Revisit the entire checkout" });
});

test("feedback-only links keep protected decisions readable while other drafts remain editable", async ({
  review,
  visit,
}) => {
  await review.publish([cart, payment]);
  const author = "Dana";
  const deciding = await visit(review, await review.invite({ author, access: "decide" }));
  await note(deciding).fill("Keep this total");
  await deciding.getByRole("button", { name: "Approve", exact: true }).click();
  await saved(deciding);
  const scoped = await visit(
    review,
    await review.invite({ author: "Kira", access: "feedback", itemIds: [cart.id] }),
  );
  await expect(note(scoped)).toHaveValue("");
  await expect(scoped.getByRole("navigation")).not.toContainText(payment.title);
  await note(scoped).fill("Private copy review");
  await saved(scoped);
  const page = await visit(review, await review.invite({ author, access: "feedback" }));
  const queue = page.getByRole("navigation");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(payment.title);
  await queue.getByRole("button", { name: "Done 1", exact: true }).click();
  await queue.getByRole("button", { name: new RegExp(cart.title) }).click();
  await expect(note(page)).toHaveValue("Keep this total");
  await expect(note(page)).not.toBeEditable();
  await expect(page.getByRole("button", { name: "Request variants" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Send feedback/ })).toBeDisabled();
  await page.getByRole("button", { name: "Review options" }).click();
  await expect(page.getByRole("button", { name: "Save for later" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await queue.getByRole("button", { name: "To review 1", exact: true }).click();
  await queue.getByRole("button", { name: payment.title }).click();
  await note(page).fill("Payment note");
  await saved(page);
  await queue.getByRole("button", { name: "Done 2", exact: true }).click();
  await queue.getByRole("button", { name: new RegExp(cart.title) }).click();
  await send(page, 1);
  await expect(page.getByRole("dialog")).toBeHidden();
  const receipts = (await review.read()).submissions;
  expect(receipts).toHaveLength(1);
  expect(receipts[0].author).toBe(author);
  expect(receipts[0].entries.map((e) => e.itemId)).toEqual([payment.id]);
});
