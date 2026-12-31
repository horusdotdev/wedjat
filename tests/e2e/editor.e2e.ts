import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { cart, expect, payment, test } from "./fixtures";
import { note, saved, select, send } from "./reviewer";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const item = { ...cart, variants: [cart.variants[1]] };

test("Try leaves the send shortcut available only when focus returns to the main note", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "cart.html"), "<button>Pay</button>");
  await review.publish({
    ...cart,
    variants: [{ id: "flow", title: "Pay", artifacts: ["cart.html"] }],
  });
  const page = await visit(review);
  await note(page).fill("Check this amount");
  await saved(page);
  await button(page, "Try").click();
  await button(page, "Try").press("Control+Enter");
  await expect(button(page, "Try")).toHaveAttribute("aria-pressed", "true");
  expect((await review.read()).submissions).toEqual([]);
  await note(page).press("Control+Enter");
  await expect(page.getByRole("status").filter({ hasText: "Sent 1" })).toBeVisible();
  expect((await review.read()).submissions[0].entries[0].note).toBe("Check this amount");
});

async function pin(page: Page, text: string) {
  await button(page, "Comment").click();
  await page.getByRole("button", { name: /Place a pin/ }).click();
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  await field.fill(text);
  await field.press("Enter");
  await saved(page);
}

for (const replacement of ["Changed elsewhere", ""]) {
  test(`an IME edit conflicts with a remotely ${replacement ? "changed" : "cleared"} annotated note`, async ({
    review,
    visit,
  }) => {
    await review.publish(item);
    const remote = await visit(review);
    await note(remote).fill("Original");
    await pin(remote, "Keep this locally");
    await send(remote, 1);
    const [original] = (await review.read()).submissions;
    const local = await visit(review);
    await expect(button(local, "Edit pin 1")).toBeVisible();
    await note(local).press("ControlOrMeta+a");
    await local.keyboard.press("ArrowLeft");
    const input = await local.context().newCDPSession(local);
    await input.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
    await expect(note(local)).toContainText("ni");

    await note(remote).press("ControlOrMeta+a");
    if (replacement) await note(remote).pressSequentially(replacement);
    else await remote.keyboard.press("Backspace");
    await expect(button(remote, "Edit pin 1")).toHaveCount(0);
    await expect(note(remote)).toHaveText(replacement);
    await saved(remote);
    // Wait for the refresh using the preview. The editor keeps its own
    // composition and annotations until the input method commits.
    await local.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(button(local, "Edit pin 1")).toHaveCount(0);
    await input.send("Input.insertText", { text: "你" });
    await local.getByRole("button", { name: /Review pending edits/ }).click();
    const recovery = local.getByRole("dialog", { name: "Pending edits" });
    await expect(recovery).toContainText("你Original");
    await expect(recovery).toContainText("Keep this locally");
    await expect(recovery).toContainText(replacement || "Cleared");
    await button(local, "Use other").click();
    await button(local, "Close").click();
    await expect(note(local)).toHaveText(replacement);
    await expect(button(local, "Edit pin 1")).toHaveCount(0);
    await send(local, 1);
    const [entry] = (await review.read(original.cursor)).submissions[0].entries;
    expect(entry.note).toBe(replacement || undefined);
    expect(entry.annotations).toBeUndefined();
  });
}

test("cut copies plain text and leaves selected comments safe through paste", async ({
  review,
  visit,
}) => {
  await review.publish(item);
  const page = await visit(review);
  const field = note(page);
  await field.fill("My note");
  await pin(page, "First mark");
  await pin(page, "Second mark");
  await send(page, 1);
  const [before] = (await review.read()).submissions;
  const original = before.entries[0].annotations!;
  expect(original).toHaveLength(2);
  await field.press("ControlOrMeta+a");
  // Exercise browser clipboard events without touching the system clipboard.
  const text = await field.evaluate((element) => {
    const clipboardData = new DataTransfer();
    const cut = new ClipboardEvent("cut", { bubbles: true, cancelable: true, clipboardData });
    element.dispatchEvent(cut);
    return cut.defaultPrevented && clipboardData.getData("text/plain");
  });
  expect(text).toBe("My note");
  await expect(page.getByRole("status").filter({ hasText: "nothing was cut" })).toBeVisible();
  await expect(button(page, "Edit annotation 1: First mark")).toBeVisible();
  await expect(button(page, "Edit annotation 2: Second mark")).toBeVisible();
  await field.evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", String(value));
    element.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
    );
  }, text);
  await saved(page);
  await send(page, 1);
  const [pasted] = (await review.read(before.cursor)).submissions[0].entries;
  expect(pasted.note).toBe("My noteMy note");
  expect(pasted.annotations).toEqual(original);
});

for (const width of [320, 375]) {
  test(`a long note leaves Approve and Send tappable at ${width}px`, async ({ review, visit }) => {
    await review.publish(item);
    const page = await visit(review, undefined, {
      viewport: { width, height: 667 },
      isMobile: true,
      hasTouch: true,
    });
    const field = note(page);
    const approve = button(page, "Approve");
    const submit = page.locator(".submit");
    await expect(approve).toBeEnabled();
    await page.evaluate(() => document.fonts.ready);
    const position = await approve.boundingBox();
    const sendPosition = await submit.boundingBox();
    const draft = "Check the total before paying. ".repeat(20).trim();
    await field.fill(draft);
    await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(6, 9));
    await button(page, "Expand note").tap();
    const sheet = page.getByRole("dialog", { name: "Edit note" });
    await expect(sheet).toBeVisible();
    await expect(field).toBeFocused();
    expect((await field.boundingBox())!.height).toBeGreaterThan(200);
    await page.keyboard.insertText("each");
    await button(page, "Done").tap();
    await expect(field).toBeFocused();
    await expect(field).toHaveCSS("height", "24px");
    await expect(field).toHaveValue(draft.replace("the", "each"));
    expect(await approve.boundingBox()).toEqual(position);
    expect(await submit.boundingBox()).toEqual(sendPosition);
    await approve.tap();
    await expect(button(page, "Approved")).toHaveAttribute("aria-pressed", "true");
    await field.focus();
    await submit.tap();
    await expect(page.getByRole("status").filter({ hasText: "Sent 1" })).toBeVisible();
    expect((await review.read()).submissions[0].entries[0]).toMatchObject({
      decision: "approve",
      note: draft.replace("the", "each"),
    });
  });
}

test("an expanded annotated note keeps its caret, tags and undo stack through Escape", async ({
  review,
  visit,
}) => {
  await review.publish(item);
  const page = await visit(review);
  const field = note(page);
  await field.fill("Total");
  await pin(page, "Keep this");
  await field.press("ControlOrMeta+a");
  await field.press("ArrowLeft");
  await button(page, "Expand note").click();
  await page.keyboard.insertText("Check ");
  await field.press("Escape");
  await expect(field).toBeFocused();
  await expect(field).toContainText("Check Total");
  await field.press("ControlOrMeta+z");
  await expect(field).not.toContainText("Check Total");
  await button(page, "Expand note").click();
  await button(page, "Edit annotation 1: Keep this").click();
  const comment = page.getByRole("textbox", { name: "Comment", exact: true });
  await expect(comment).toBeFocused();
  await comment.press("Control+Enter");
  await comment.fill("Updated");
  await comment.press("Enter");
  await saved(page);
  expect((await review.read()).submissions).toEqual([]);
  await field.press("Control+Enter");
  await expect(page.getByRole("status").filter({ hasText: "Sent 1" })).toBeVisible();
  expect((await review.read()).submissions[0].entries[0]).toMatchObject({
    note: "Total",
    annotations: [{ text: "Updated", offset: 5 }],
  });
});

test("only the main composer or review page can send all drafts with the shortcut", async ({
  review,
  visit,
}) => {
  await review.publish([item, payment]);
  const page = await visit(review);
  const field = note(page);
  await field.fill("One");
  await saved(page);
  await select(page, payment.title);
  await field.fill("Two");
  await field.press("ArrowLeft");
  await field.press("y");
  await expect(field).toHaveValue("Twyo");
  for (const extra of [
    { isComposing: true },
    { keyCode: 229 },
    { repeat: true },
    { shiftKey: true },
    { altKey: true },
  ]) {
    await field.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, ...extra });
  }
  await button(page, "Expand note").click();
  await field.press("Control+Enter");
  await field.press("Escape");
  await field.press("Escape");
  await page.keyboard.press("?");
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(help).toContainText("Send all drafts");
  await expect(help).toContainText("main note");
  await expect(help).toContainText("Select Comment on live prototypes");
  await expect(help).toContainText("Toggle the draw cursor on stills");
  await page.keyboard.press("Control+Enter");
  await page.keyboard.press("Escape");
  await expect(help).toBeHidden();
  await saved(page);
  expect((await review.read()).submissions).toEqual([]);
  await field.fill("Two");
  await field.press("Meta+Enter");
  await expect(page.getByRole("status").filter({ hasText: "Sent 2" })).toBeVisible();
  const [delivery] = (await review.read()).submissions;
  expect(delivery.entries.map((e) => e.note).sort()).toEqual(["One", "Two"]);
  await field.fill("Three");
  await field.press("Escape");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("status").filter({ hasText: "Sent 1" })).toBeVisible();
});

test("locked notes explain decision access and keep text selectable", async ({ review, visit }) => {
  await review.publish(item);
  const author = "Dana";
  const owner = await visit(review, await review.invite({ author, access: "decide" }));
  await note(owner).fill("Copy this text");
  await pin(owner, "Keep this annotation");
  await button(owner, "Approve").click();
  await saved(owner);
  const page = await visit(review, await review.invite({ author, access: "feedback" }));
  const field = note(page);
  await expect(field).toHaveAccessibleDescription(
    /Read-only.*approved item requires decision access/,
  );
  await field.press("ControlOrMeta+a");
  expect(
    await field.evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe("Copy this text[1. Keep this annotation]");
  await page.keyboard.type("Replace");
  await expect(field).toHaveValue("Copy this text[1. Keep this annotation]");
  const access = button(page, "Feedback only");
  await access.click();
  const details = page.getByRole("dialog", { name: "Feedback only" });
  await expect(details).toContainText("items without a decision");
  await expect(details).toContainText("Ask the review owner");
  await page.keyboard.press("Escape");
  await expect(details).toBeHidden();
  await access.click();
  await page.mouse.click(10, 10);
  await expect(details).toBeHidden();
});
