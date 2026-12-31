import { expect, type Locator, type Page } from "@playwright/test";
import type { Producer } from "./producer";

export const note = (page: Page) => page.getByRole("textbox", { name: /note/i });
export const queue = (page: Page) => page.getByRole("navigation", { name: "Review items" });
export const select = (page: Page, title: string) =>
  queue(page).getByRole("button", { name: title }).click();
export const saved = (page: Page) => expect(page.getByText("Saved", { exact: true })).toBeVisible();

// Locator.click treats scaled offsets as CSS pixels inside the guest iframe.
// The bounding box is already in page coordinates, so use a real mouse hit there.
export async function clickPreviewButton(button: Locator) {
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  const { x, y, width, height } = (await button.boundingBox())!;
  await button.page().mouse.click(x + width / 2, y + height / 2);
}

export async function preview(page: Page, count: number) {
  await page.getByRole("button", { name: "Choose feedback to send" }).click();
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await expect(sheet.getByRole("checkbox")).toHaveCount(count);
  await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(count);
  return sheet;
}

export async function send(page: Page, count: number, loseReceipt?: Producer) {
  const button = page.getByRole("button", { name: "Send feedback · " + count, exact: true });
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await expect(button).toBeEnabled();
  loseReceipt?.proxy.dropNextReceipt();
  await button.click();
  if (loseReceipt) {
    await expect.poll(() => loseReceipt.proxy.interrupted).toBe(true);
    const first = await loseReceipt.read();
    expect(first.submissions).toHaveLength(1);
    const retry = sheet.getByRole("button", { name: "Retry delivery" });
    await expect(retry).toBeEnabled();
    loseReceipt.proxy.restoreDelivery();
    await retry.click();
    await expect(sheet).toBeHidden();
    expect(loseReceipt.proxy.interrupted).toBe(false);
    expect((await loseReceipt.read()).submissions.map((s) => s.id)).toEqual([
      first.submissions[0].id,
    ]);
  }
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Sent " + count + " ·" })).toBeVisible();
}

export async function denyStorage(page: Page) {
  await expect(note(page)).toBeVisible();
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
}
