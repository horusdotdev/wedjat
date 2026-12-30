import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect } from "../e2e/fixtures";
import { note, saved } from "../e2e/reviewer";

test("runs a supplied prototype in the compiled review and retains it during a draft edit", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(
    join(home, "live.html"),
    '<button style="margin:60px;padding:24px" onclick="this.textContent=innerWidth">Start</button>',
  );
  await review.publish({
    id: "prototype",
    title: "Checkout",
    kind: "concept",
    scope: { width: 375, height: 812 },
    variants: [
      { id: "first", title: "Original", artifacts: ["before.png", "after.png"] },
      { id: "second", title: "Interactive", artifacts: ["live.html"] },
    ],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 360, height: 720 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Show Interactive").tap();
  const control = page.frameLocator("iframe").getByRole("button");
  await expect(page.locator("iframe")).toBeInViewport({ ratio: 0.99 });
  await expect(control).toBeVisible();
  // A tap on an iframe scaled by an ancestor needs the target point in page coordinates.
  const bounds = await page.locator("iframe").boundingBox();
  const point = await control.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    return {
      x: (rect.left + rect.width / 2) / innerWidth,
      y: (rect.top + rect.height / 2) / innerHeight,
    };
  });
  await page.touchscreen.tap(
    bounds!.x + point.x * bounds!.width,
    bounds!.y + point.y * bounds!.height,
  );
  await expect(control).toHaveText("375");
  await note(page).fill("Keep the shortcut");
  await button("Expand Interactive").tap();
  await expect(control).toHaveText("375");
  await button("Previous variant").tap();
  await button("Next frame · Original").tap();
  await button("Actual size (100%)").tap();
  const still = page.getByRole("img", { name: /Frame 2/ });
  await expect.poll(async () => Math.round((await still.boundingBox())!.width)).toBe(390);
  await button("Fit to window").tap();
  await button("Next variant").tap();
  await button("Close viewer").tap();
  await expect(control).toHaveText("375");
  await expect(note(page)).toHaveValue("Keep the shortcut");
  await saved(page);
  await page.reload();
  await expect(note(page)).toHaveValue("Keep the shortcut");
});
