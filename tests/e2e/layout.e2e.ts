import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, payment, test } from "./fixtures";
import { note, saved } from "./reviewer";

test("touch comparison, theme and keyboard focus at phone and desktop sizes", async ({
  review,
  visit,
}) => {
  const designs = ["List", "Compact", "Minimal"];
  await review.publish([
    {
      ...cart,
      kind: "concept",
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
  await expect(page.locator("body")).toHaveClass(/dark/);
  const strip = page.getByRole("group", { name: "Compare previews" });
  await expect(strip).toHaveCSS("scroll-snap-type", /x mandatory/);
  await capture("360dark");
  await strip.evaluate((node) => node.scrollTo({ left: node.scrollWidth, behavior: "instant" }));
  await expect(button("Show Minimal")).toHaveAttribute("aria-current", "true");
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
  await page.getByRole("button", { name: "Send feedback · 1" }).click();
  await expect(sheet).toContainText("Request 1 variant of After");
  await sheet.getByRole("button", { name: "Send 1 change" }).click();
  await expect(sheet).toBeHidden();
  await page.reload();
  const nav = page.getByRole("navigation");
  await expect(nav).toContainText("1 of 2 reviewed");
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
