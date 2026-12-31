import { resolve } from "node:path";
import { test, expect, cart } from "../e2e/fixtures";
import { note, saved } from "../e2e/reviewer";

test("the compiled owner serves a directory as one authorized artifact", async ({
  review,
  page,
  request,
}) => {
  const result = await review.publish({
    ...cart,
    variants: [{ id: "flow", title: "Counter", artifacts: [resolve("tests/isolation/export")] }],
  });
  const asset = result.items[0].variants[0].artifacts[0];
  expect(asset.mime).toBe("text/html");
  const path = review.proxy.origin + "/api/assets/" + asset.id;
  expect((await request.get(path)).status()).toBe(401);
  // WebKit exposes local blob worker creation to Playwright interception.
  // Restrict HTTP requests to the forwarding fixture while leaving blobs local.
  const unexpected: string[] = [];
  await page.route(/^https?:/, (route) => {
    const url = new URL(route.request().url());
    if (url.origin === review.proxy.origin) return route.continue();
    unexpected.push(route.request().resourceType());
    return route.abort();
  });
  await page.evaluate(
    (href) => location.replace(href),
    review.proxy.origin + "/" + new URL(review.url).hash,
  );
  await expect.poll(() => page.url() === review.proxy.origin + "/").toBe(true);
  const frame = page.frameLocator("iframe");
  const button = frame.getByText("Next");
  await expect(button).toBeVisible();
  await page.getByRole("button", { name: "Try", exact: true }).click();
  // Locator hit testing uses the unscaled iframe. Send a real mouse click at
  // the button's rendered bounds in the review page, then use the keyboard.
  const box = await button.boundingBox();
  if (!box) throw Error("Missing button bounds");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(frame.locator("output")).toHaveText("Step 1");
  await expect(frame.locator("img")).toHaveJSProperty("naturalWidth", 12);
  await note(page).fill("Review step one");
  await saved(page);
  await expect(frame.locator("output")).toHaveText("Step 1");
  await button.press("Enter");
  await expect(frame.locator("output")).toHaveText("Step 2");
  await expect(frame.locator("#avatar svg")).toBeVisible();
  await page.getByLabel("Prototype screen").selectOption("profile");
  await page.getByRole("button", { name: "Dark prototype" }).click();
  await expect(frame.locator("#status")).toHaveText("profile dark true");
  await expect(frame.locator("output")).toHaveText("Step 2");
  const response = await page.request.get(path, { headers: { range: "bytes=0-31" } });
  expect(response.status()).toBe(206);
  expect(response.headers()["content-type"]).toBe("application/octet-stream");
  expect(response.headers()["content-security-policy"]).toContain("sandbox");
  expect(response.headers()["content-disposition"]).toContain("attachment");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await response.body()).length).toBe(32);
  expect(unexpected).toEqual([]);
  expect((await review.read()).submissions).toEqual([]);
});
