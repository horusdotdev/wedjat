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
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("second");
  await button("Try").tap();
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

test("comment options and keyboard commands focus the editor on the selected frame", async ({
  review,
  visit,
}) => {
  await review.publish({
    id: "story",
    title: "Screens",
    kind: "proposal",
    scope: { width: 390, height: 844 },
    variants: [
      { id: "flow", title: "Flow", artifacts: ["before.png", "after.png"] },
      { id: "other", title: "Other", artifacts: ["after.png"] },
    ],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  await button("Next frame · Flow").tap();
  await button("Comment").tap();
  await page.getByRole("button", { name: /Place a pin/ }).tap();
  await expect(field).toBeFocused();
  await field.fill("Keep here");
  await field.press("Enter");
  await button("Previous frame · Flow").tap();
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("other");
  await expect(button("Edit pin 1")).toHaveCount(0);
  await page.getByRole("button", { name: /Edit annotation 1/ }).click();
  await expect(field).toHaveValue("Keep here");
  await expect(page.getByRole("combobox", { name: "Variant", exact: true })).toHaveValue("flow");
  await expect(button("Next frame · Flow")).toBeDisabled();
  await expect(page.getByRole("button", { name: /Move pin 1/ })).toBeInViewport();
  await field.press("Escape");
  await button("Comment").press("Enter");
  await page.getByRole("button", { name: /Outline an area/ }).press("Enter");
  await expect(field).toBeFocused();
  await field.fill("Make wider");
  await field.press("Enter");
  await expect(button("Edit area 2")).toBeInViewport();
});
