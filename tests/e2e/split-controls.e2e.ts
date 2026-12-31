import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, test } from "./fixtures";
import { saved } from "./reviewer";

test("preview tools stay above the screen and variant choices below it across resizes", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(
    join(home, "trip.html"),
    `<!doctype html>
    <meta name="wedjat-theme" content="light dark">
    <h1>Travel updates</h1>`,
  );
  await review.publish({
    ...cart,
    kind: "concept",
    scope: { theme: "light", width: 360, height: 618 },
    variants: ["Today", "Upcoming", "Routes", "Tickets", "List", "Map", "Calendar"].map(
      (title) => ({ id: title.toLowerCase(), title, artifacts: ["trip.html"] }),
    ),
  });
  const phone = { width: 320, height: 640 };
  const page = await visit(review, undefined, {
    viewport: phone,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const picker = page.getByRole("combobox", { name: "Variant", exact: true });
  const frame = page.locator('iframe[title="Upcoming"]');
  const zoom = button("Zoom controls");
  await picker.selectOption("upcoming");
  await expect(frame).toBeInViewport({ ratio: 0.99 });
  await expect(button("Show Upcoming")).toHaveCount(0);
  await expect(button("Upcoming")).toHaveAttribute("aria-pressed", "false");
  await button("Upcoming").tap();
  await saved(page);

  for (const viewport of [phone, { width: 390, height: 844 }, { width: 1600, height: 940 }]) {
    await page.setViewportSize(viewport);
    const narrow = viewport.width < 600;
    const scale = narrow ? zoom : button("Reset zoom");
    await expect(scale).toHaveText("100%");
    await expect(frame).toBeInViewport({ ratio: 0.99 });
    await expect(picker).toHaveValue("upcoming");
    await expect(button("Upcoming")).toHaveAttribute("aria-pressed", "true");
    const initial = (await frame.boundingBox())!;
    const top = [
      button("Comment"),
      button("Try"),
      button("Dark prototype"),
      scale,
      button("Expand Upcoming"),
    ];
    for (const tool of top) {
      await expect(tool).toBeInViewport({ ratio: 1 });
      const box = (await tool.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(initial.y + 1);
    }
    for (const action of [picker, button("Upcoming")]) {
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox())!.y).toBeGreaterThanOrEqual(
        initial.y + initial.height - 1,
      );
    }
    await button("Try").tap();
    await expect(button("Try")).toHaveAttribute("aria-pressed", "true");
    await button("Dark prototype").tap();
    await expect(button("Light prototype")).toBeVisible();
    expect(await frame.boundingBox()).toEqual(initial);
    await button("Light prototype").tap();
    await button("Comment").tap();
    await expect(button("Comment")).toHaveAttribute("aria-pressed", "true");
    expect(await frame.boundingBox()).toEqual(initial);

    if (narrow) {
      await expect(button("Next variant")).toBeHidden();
      await zoom.tap();
      await button("Zoom in").tap();
      await expect(button("Reset zoom")).toHaveText("150%");
      expect((await frame.boundingBox())!.width).toBeCloseTo(initial.width * 1.5, 1);
      await button("Zoom out").tap();
      await expect(button("Reset zoom")).toHaveText("100%");
      await button("Zoom in").tap();
      await button("Reset zoom").tap();
      await page.keyboard.press("Escape");
      await expect(zoom).toHaveText("100%");
      expect(await frame.boundingBox()).toEqual(initial);
    } else {
      await button("Next variant").click();
      await expect(picker).toHaveValue("routes");
      await button("Previous variant").click();
      await expect(picker).toHaveValue("upcoming");
      await expect(button("Upcoming")).toHaveAttribute("aria-pressed", "true");
    }
  }
});
