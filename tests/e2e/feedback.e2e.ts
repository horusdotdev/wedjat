import { cart, expect, payment, proposal, test } from "./fixtures";
import { note, preview, saved, select } from "./reviewer";

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`retry keeps the latest private edit and preview in place at ${viewport.width}px`, async ({
    review,
    visit,
  }) => {
    await review.publish([cart, { ...payment, variants: [payment.variants[1]] }]);
    const page = await visit(review);
    await note(page).fill("Other draft");
    await saved(page);
    await select(page, payment.title);
    await page.setViewportSize(viewport);
    const field = note(page);
    await field.fill("Original");
    await saved(page);
    const image = page.getByRole("button", { name: /Open image/ });
    await expect(image).toHaveJSProperty("naturalWidth", 390);
    const geometry = async () => {
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      return [await image.boundingBox(), await field.boundingBox()];
    };
    const initial = await geometry();
    await page.route("**/api/fate", (route) => route.abort());
    await field.fill("First edit");
    const retry = page.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeInViewport();
    await expect(page.locator(".save-notice")).toContainText(payment.title);
    await field.fill("Latest edit");
    await expect(page.getByRole("button", { name: /^Send feedback/ })).toBeDisabled();
    expect(await geometry()).toEqual(initial);
    const sheet = await preview(page, 1);
    await expect(sheet).toContainText("Other draft");
    await expect(sheet).not.toContainText("Original");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await page.unroute("**/api/fate");
    await retry.click();
    await expect(page.locator(".save-notice")).toContainText("Draft saved");
    await expect(page.locator(".save-notice")).toContainText("Still private");
    await expect(page.getByRole("button", { name: "Send feedback · 2" })).toBeEnabled();
    await expect(field).toHaveValue("Latest edit");
    expect(await geometry()).toEqual(initial);
    expect((await review.read()).submissions).toEqual([]);
    await page.reload();
    await expect(note(page)).toHaveValue("Latest edit");
  });
}

test("duplicate titles stay distinct in the picker, receipt and history", async ({
  review,
  visit,
}) => {
  const sections = [
    "Booking",
    "Cabins",
    "Dining",
    "Ferries",
    "Groups",
    "Loyalty",
    "Routes",
    "Tickets",
  ];
  const checkouts = sections.map((section) => ({
    ...proposal(section.toLowerCase(), "Check out"),
    section,
    scope: { device: "Phone", locale: "en", theme: "Light" },
  }));
  await review.publish([
    ...checkouts,
    { ...proposal("guest", "Guest details"), section: "Booking" },
  ]);
  const page = await visit(review);
  await page.getByRole("button", { name: "Filter review" }).click();
  await page.getByRole("button", { name: /Defer 9 unanswered/ }).click();
  await page.getByRole("button", { name: "Defer 9", exact: true }).click();
  const sheet = await preview(page, 9);
  const tickets = sheet.getByRole("checkbox", {
    name: "Include Tickets · Check out · Phone · en · Light · r1 · Deferred",
  });
  const guest = sheet.getByRole("checkbox", { name: "Include Booking · Guest details" });
  await tickets.uncheck();
  await guest.uncheck();
  await expect(sheet).toContainText("7 of 9 selected");
  await sheet.getByRole("button", { name: "Send 7 changes" }).click();
  await page.getByRole("button", { name: "View receipt" }).click();
  for (const name of ["Feedback receipt", "Feedback history"]) {
    if (name === "Feedback history")
      await page.getByRole("button", { name: "History", exact: true }).click();
    const dialog = page.getByRole("dialog", { name });
    for (const section of sections.slice(0, -1))
      await expect(dialog).toContainText(section + " · Check out");
    await expect(dialog).not.toContainText("Tickets");
    await expect(dialog).not.toContainText("Guest details");
    await dialog.getByRole("button", { name: "Close" }).click();
  }
  await preview(page, 2);
  await expect(tickets).toBeChecked();
  await expect(guest).toBeChecked();
});
