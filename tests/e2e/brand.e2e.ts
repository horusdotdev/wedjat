import { cart, expect, test } from "./fixtures";
import { queue } from "./reviewer";

// Reed's curl is simplified in the small artwork used for tiles and the favicon.
const full = "M43 52L54 49C61 65 69 77 79 77";
const small = "M44 54L56 51C64 65 70 76 80 76";

test("the bundled reviewer uses Reed on opening, in both queues and as its favicon", async ({
  review,
  visit,
}) => {
  await review.publish([cart]);
  const page = await visit(review);
  const brand = queue(page).getByText("Wedjat", { exact: true });
  await expect(brand.locator(`svg path[d^="${small}"]`)).toBeInViewport();

  const href = await page.locator('link[rel="icon"]').evaluate(async (link: HTMLLinkElement) => {
    const image = new Image();
    image.src = link.href;
    await image.decode();
    return link.href;
  });
  expect(
    href.startsWith("data:image/svg+xml") || new URL(href).origin === review.proxy.origin,
  ).toBe(true);
  expect(await (await fetch(href)).text()).toContain(small);

  // Hold a single exchange so the opening screen is deterministic even on loopback.
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/api/session",
    async (route) => {
      await release.promise;
      await route.fulfill({ status: 503 });
    },
    { times: 1 },
  );
  await page.reload();
  const mark = page.getByRole("main").locator(`svg path[d^="${full}"]`);
  try {
    await expect(page.getByRole("status")).toHaveText("Opening review…");
    await expect(mark).toBeInViewport();
  } finally {
    release.resolve();
  }
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect(mark).toBeInViewport();

  await page.setViewportSize({ width: 390, height: 844 });
  await retry.click();
  await page.getByRole("button", { name: "Review queue" }).click();
  const heading = page.getByRole("heading", { name: "Review queue" });
  await expect(heading.locator(`svg path[d^="${small}"]`)).toBeInViewport();
});
