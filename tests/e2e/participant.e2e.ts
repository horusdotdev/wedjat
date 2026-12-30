import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, test } from "./fixtures";
import { run, type Producer } from "./producer";

function link(home: string, review: Producer, artifactIndex: number) {
  const target = { itemId: cart.id, revision: 1, variantId: "trial", artifactIndex };
  return run<string>(
    home,
    "issue trial",
    `
    const review = await wedjat.open(${JSON.stringify(review.id)});
    return await review.participant(${JSON.stringify(target)});
  `,
  );
}

async function publish(home: string, review: Producer) {
  await writeFile(
    join(home, "trial.html"),
    `<!doctype html>
    <meta name="wedjat-screen" content="start" data-label="Open checkout">
    <meta name="wedjat-screen" content="next" data-label="Completed">
    <meta name="wedjat-theme" content="light dark">
    <button>Continue</button><output></output>
    <script>
      const result = document.querySelector("output");
      result.textContent = window.wedjat.screen + " " + window.wedjat.theme;
      document.querySelector("button").onclick = () => {
        try {
          void parent.document.title;
          result.textContent = "Unexpected access";
        } catch { result.textContent = "Done"; }
      };
    </script>`,
  );
  await review.publish({
    ...cart,
    kind: "concept",
    variants: [
      { id: "trial", title: "Secret direction", artifacts: ["trial.html", "before.png"] },
      cart.variants[1],
    ],
    suggestion: { choices: ["trial"], reason: "Private explanation" },
  });
}

for (const mobile of [true, false]) {
  test(`one isolated interactive screen with no review hints on ${mobile ? "phone" : "desktop"}`, async ({
    home,
    review,
    visit,
  }) => {
    await publish(home, review);
    const original = await link(home, review, 0);
    const viewport = mobile ? { width: 360, height: 740 } : { width: 1280, height: 900 };
    const page = await visit(review, original, {
      viewport,
      hasTouch: mobile,
      isMobile: mobile,
      colorScheme: "light",
    });
    const frame = page.frameLocator("iframe");
    const result = frame.locator("output");
    await expect(result).toHaveText("start dark");
    await expect(page.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
    await expect(page.locator("iframe")).toHaveAttribute("title", "");
    await expect(page.locator("body")).toHaveText("");
    await expect(page.locator("form, nav, button, select, input, textarea, a")).toHaveCount(0);
    await expect(page).toHaveTitle("·");
    expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
    const { width, height, x, y } = (await page.locator("iframe").boundingBox())!;
    const scale = Math.min(1, viewport.width / 390, viewport.height / 844);
    expect(width).toBeCloseTo(scale * 390, 1);
    expect(height).toBeCloseTo(scale * 844, 1);
    expect(x + width / 2).toBeCloseTo(viewport.width / 2, 1);
    expect(y + height / 2).toBeCloseTo(viewport.height / 2, 1);
    const button = frame.getByRole("button", { name: "Continue" });
    if (mobile) await button.tap();
    else await button.press("Enter");
    await expect(result).toHaveText("Done");
    await page.setViewportSize({ width: 860, height: 480 });
    await expect(result).toHaveText("Done");

    // Reopening the complete link in the same tab starts with fresh state.
    await page.evaluate((hash) => {
      location.hash = hash;
    }, new URL(original).hash);
    await expect(result).toHaveText("start dark");
    expect(await page.evaluate(() => !location.hash)).toBe(true);
    await review.revoke(original);
    await expect(page.getByRole("status")).toHaveText("This link is unavailable.");
    await expect(page.locator("iframe")).toHaveCount(0);
    expect((await review.read()).submissions).toEqual([]);
  });
}

test("a participant still ignores a signed-in reviewer and fails closed on reload", async ({
  home,
  review,
  visit,
}) => {
  await publish(home, review);
  const page = await visit(review);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(cart.title);
  const original = await link(home, review, 1);
  await page.goto("about:blank");
  const api: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/")) api.push(path);
  });
  const first = page.waitForRequest(
    (request) => new URL(request.url()).pathname === "/api/participant",
  );
  await page.evaluate(
    (href) => location.replace(href),
    review.proxy.origin + "/try" + new URL(original).hash,
  );
  const image = page.locator("img");
  await expect(image).toHaveJSProperty("naturalHeight", 844);
  await expect(image).toHaveJSProperty("naturalWidth", 390);
  await expect(page.locator("body")).toHaveText("");
  await expect(page.locator("iframe")).toHaveCount(0);
  const headers = await (await first).allHeaders();
  expect(headers.cookie).toBeUndefined();
  expect(headers.authorization?.startsWith("Bearer ")).toBe(true);
  expect(await page.evaluate(() => location.pathname === "/try" && !location.hash)).toBe(true);
  await page.reload();
  const unavailable = page.getByRole("status");
  await expect(unavailable).toHaveText("This link is unavailable.");
  await expect(image).toHaveCount(0);
  await review.revoke(original);
  const denied = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/participant",
  );
  await page.evaluate((hash) => {
    location.hash = hash;
  }, new URL(original).hash);
  expect((await denied).status()).toBe(403);
  await expect(unavailable).toHaveText("This link is unavailable.");
  expect([...new Set(api)]).toEqual(["/api/participant"]);
  await page.goto(review.proxy.origin);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(cart.title);
});
