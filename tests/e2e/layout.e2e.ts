import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, payment, test } from "./fixtures";
import { note, saved } from "./reviewer";

test("touch comparison, theme and keyboard focus at phone and desktop sizes", async ({ review, visit }) => {
  const designs = ["List", "Compact", "Minimal"];
  await review.publish([{ ...cart, kind: "concept", variants: designs.map((title, i) => ({ id: "design"+i, title, artifacts: [i === 0 ? "before.png" : "after.png"] })) }, payment]);
  const page = await visit(review, review.url, {
    viewport: { width: 360, height: 800 }, reducedMotion: "reduce", colorScheme: "dark", hasTouch: true, isMobile:true,
  });
  const button = (name:string) => page.getByRole("button", {name,exact:true});
  const capture = async (label:string) => {
    const dir=process.env.WEDJAT_SCREENS;
    if(dir){await mkdir(dir,{recursive:true}); await page.screenshot({path:join(dir,label+".png")})}
  }
  await expect(button("List")).toBeInViewport();
  await expect(page.locator("body")).toHaveClass(/dark/);
  const strip = page.getByRole("group",{name:"Compare previews"});
  await expect(strip).toHaveCSS("scroll-snap-type", /x mandatory/);
  await capture("360dark");
  await strip.evaluate(node=>node.scrollTo({left:node.scrollWidth,behavior:"instant"}));
  await expect(button("Show Minimal")).toHaveAttribute("aria-current","true");
  await button("Minimal").tap();
  await saved(page);
  await page.setViewportSize({width:375,height:812});
  await expect(button("Minimal")).toHaveAttribute("aria-pressed","true");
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
  await page.setViewportSize({width:1440,height:900});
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
  await expect(page.getByRole("button",{name:"Send feedback · 2"})).toBeEnabled();
  await button("Dark mode").click();
  await page.reload();
  await expect(page.locator("body")).toHaveClass(/dark/);
  await expect(note(page)).toHaveValue("Keep the total");
  await capture("desktopdark");
});
