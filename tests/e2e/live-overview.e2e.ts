import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, test } from "./fixtures";
import { saved, send } from "./reviewer";

const prototype = `<!doctype html>
  <meta name="wedjat-screen" content="start" data-label="Start">
  <meta name="wedjat-screen" content="edit" data-label="Customize">
  <meta name="wedjat-theme" content="light dark">
  <style>body{margin:0}button{position:absolute;bottom:30px;left:40px;width:240px;height:60px}</style>
  <output></output><button>Try it</button>
  <script>
    let edits = 0;
    function report() {
      const mode = matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : "normal";
      const {screen,theme} = window.wedjat;
      document.querySelector("output").textContent = [edits,screen,theme,mode,innerWidth,innerHeight].join(" ");
    }
    document.querySelector("button").onclick = () => { edits++; report(); };
    window.addEventListener("wedjatchange", report);
    report();
  </script>`;

for (const mobile of [true, false]) {
  test(`live overview accepts the first ${mobile ? "tap" : "click"} and preserves independent edits through expansion`, async ({
    home,
    review,
    visit,
  }) => {
    await writeFile(join(home, "direction.html"), prototype);
    await review.publish([
      cart,
      {
        id: "intro",
        title: "Two directions",
        kind: "overview",
        scope: { width: 320, height: 640, theme: "dark" },
        variants: ["First", "Second"].map((title) => ({
          id: title,
          title,
          description: "Try this direction before reviewing individual screens.",
          walkthrough: [{ target: "button", delayMs: 500 }],
          artifacts: ["direction.html"],
        })),
      },
    ]);
    const page = await visit(review, undefined, {
      viewport: mobile ? { width: 360, height: 740 } : { width: 1400, height: 940 },
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: "reduce",
      colorScheme: "light",
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const note = page.getByRole("textbox", { name: "General feedback" });
    const frame = (name: string) => page.frameLocator('iframe[title="' + name + '"]');
    const first = frame("First").locator("output"),
      second = frame("Second").locator("output");
    const tryDirection = async (name: string) => {
      // Use the physical center. Locator actions can hit-test in unscaled
      // iframe coordinates while the reviewer sees a fitted preview.
      const target = frame(name).getByRole("button", { name: "Try it" });
      await expect(target).toBeInViewport({ ratio: 0.999 });
      const { x, y, width, height } = (await target.boundingBox())!;
      if (mobile) await page.touchscreen.tap(x + width / 2, y + height / 2);
      else await page.mouse.click(x + width / 2, y + height / 2);
    };
    await expect(first).toHaveText("0 start dark reduced 320 640");
    await expect(page.locator("iframe").first()).toHaveAttribute("sandbox", "allow-scripts");
    await expect(page.getByRole("group", { name: "Prototype controls" })).toHaveCount(0);
    await expect(button("Expand First")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { name: "First", exact: true })).toBeInViewport({
      ratio: 1,
    });
    await expect(note).toBeInViewport({ ratio: 1 });
    // Reduced motion suppresses even the first automatic tap.
    await page.waitForTimeout(700);
    await expect(first).toHaveText("0 start dark reduced 320 640");
    await tryDirection("First");
    await expect(first).toHaveText("1 start dark reduced 320 640");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await note.fill("Keep direct editing.");
    await saved(page);
    if (mobile) {
      const track = page.getByRole("group", { name: "Compare previews" });
      await expect(track).toHaveCSS("scroll-snap-type", /x mandatory/);
      await button("Show Second").tap();
      await expect(button("Show Second")).toHaveAttribute("aria-current", "true");
    }
    await expect(second).toHaveText("0 start dark reduced 320 640");
    await tryDirection("Second");
    await tryDirection("Second");
    await expect(second).toHaveText("2 start dark reduced 320 640");
    await button("Expand Second").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(second).toHaveText("2 start dark reduced 320 640");
    await page.getByRole("combobox", { name: "Prototype screen" }).selectOption("edit");
    await expect(second).toHaveText("2 edit dark reduced 320 640");
    await button("Close viewer").click();
    await expect(page.getByRole("group", { name: "Prototype controls" })).toHaveCount(0);
    if (mobile) await button("Show First").tap();
    await expect(first).toHaveText("1 edit dark reduced 320 640");
    await expect(note).toHaveValue("Keep direct editing.");
    await send(page, 1);
    expect((await review.read()).submissions[0].entries).toMatchObject([
      { itemId: "intro", note: "Keep direct editing.", changed: ["note"] },
    ]);
    await expect(first).toHaveText("1 edit dark reduced 320 640");
    await expect(second).toHaveText("2 edit dark reduced 320 640");
    const replay = button("Replay walkthrough · First");
    await expect(replay).toBeInViewport({ ratio: 1 });
    await replay.click();
    await expect(first).toHaveText("1 start dark reduced 320 640");
    await expect(second).toHaveText("2 edit dark reduced 320 640");
    await button("Review screens").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(cart.title);
  });
}

test("a neighboring still never changes a live direction's default viewport", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "direction.html"), prototype);
  await review.publish({
    id: "intro",
    title: "Two directions",
    kind: "overview",
    variants: [
      {
        id: "still",
        title: "Still",
        description: "Compare the starting state.",
        artifacts: ["before.png"],
      },
      {
        id: "live",
        title: "Live",
        description: "Try this direction.",
        walkthrough: [{ target: "button" }],
        artifacts: ["direction.html"],
      },
    ],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  await expect(page.getByRole("button", { name: "Open image · Still" })).toHaveJSProperty(
    "naturalHeight",
    844,
  );
  await expect(page.frameLocator("iframe").locator("output")).toHaveText(
    "0 start light normal 375 812",
  );
  await expect(page.getByRole("button", { name: "Review screens" })).toHaveCount(0);
  await expect(page.frameLocator("iframe").locator("output")).toHaveText(
    "1 start light normal 375 812",
  );
});

const checkout = `<!doctype html>
  <style>body{margin:40px 10px}button{width:100%;height:72px;margin:6px auto}</style>
  <form>
    <output>Empty basket</output>
    <button id="add">Add tea</button>
    <button id="pay" disabled>Confirm</button>
    <button id="change" type="button">Add coffee instead</button>
    <button id="disabled" disabled>Unavailable</button>
  </form>
  <script>
    const statusText = document.querySelector("output");
    document.querySelector("form").onsubmit = () => statusText.textContent = "Unexpected submission";
    document.querySelector("#add").onclick = () => {
      statusText.textContent = "Tea in basket";
      document.querySelector("#pay").removeAttribute("disabled");
    };
    document.querySelector("#change").onclick = () => statusText.textContent = "Coffee in basket";
    document.querySelector("#pay").onclick = () => statusText.textContent = "Order confirmed";
  </script>`;

function direction(title: string, start = "#add") {
  return {
    id: title,
    title,
    artifacts: ["checkout.html"],
    description: "See how to order a drink.",
    walkthrough: [
      { target: start, delayMs: 500 },
      { target: "#pay", delayMs: 1200 },
    ],
  };
}

test("only visible walkthroughs play, a tap takes over and replay starts fresh", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "checkout.html"), checkout);
  await review.publish({
    id: "intro",
    title: "Buying drinks",
    kind: "overview",
    scope: { width: 320, height: 640 },
    variants: [direction("First"), direction("Second")],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "no-preference",
  });
  const first = page.frameLocator('iframe[title="First"]');
  const second = page.frameLocator('iframe[title="Second"]');
  const status = first.locator("output");
  const other = second.locator("output");
  await expect(status).toHaveText("Tea in basket");
  const target = first.locator("#change");
  const { x, y, width, height } = (await target.boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await expect(status).toHaveText("Coffee in basket");
  await page.waitForTimeout(1400);
  await expect(status).toHaveText("Coffee in basket");
  await expect(other).toHaveText("Empty basket");

  await page.getByRole("button", { name: "Show Second" }).tap();
  await expect(other).toHaveText("Tea in basket");
  await page.getByRole("button", { name: "Show First" }).tap();
  await page.getByRole("button", { name: "Replay walkthrough · First" }).tap();
  await expect(status).toHaveText("Tea in basket");
  await expect(status).toHaveText("Order confirmed");
  await expect(other).toHaveText("Tea in basket");
  await page.getByRole("button", { name: "Show Second" }).tap();
  await expect(other).toHaveText("Order confirmed");
  await expect(status).toHaveText("Order confirmed");
});

test("keyboard takeover and unavailable controls stop only their own walkthrough", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(
    join(home, "checkout.html"),
    checkout.replace("<form>", '<form><input type="checkbox" id="gift">'),
  );
  const task = (title: string, start: string) => ({
    ...direction(title),
    walkthrough: [
      { target: start, delayMs: 1000 },
      { target: "#add", delayMs: 500 },
    ],
  });
  await review.publish({
    id: "intro",
    title: "Buying drinks",
    kind: "overview",
    scope: { width: 320, height: 640 },
    variants: [
      task("Gift", "#gift"),
      task("Keyboard", "#gift"),
      task("Disabled", "#disabled"),
      task("Invalid", "["),
    ],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 1680, height: 980 },
    reducedMotion: "no-preference",
  });
  const frame = (name: string) => page.frameLocator('iframe[title="' + name + '"]');
  await frame("Keyboard").locator("#change").focus();
  await page.keyboard.press("Enter");
  await expect(frame("Keyboard").locator("output")).toHaveText("Coffee in basket");
  await expect(frame("Gift").locator("#gift")).toBeChecked();
  await expect(frame("Gift").locator("output")).toHaveText("Tea in basket");
  await page.waitForTimeout(900);
  await expect(frame("Keyboard").locator("output")).toHaveText("Coffee in basket");
  await expect(frame("Disabled").locator("output")).toHaveText("Empty basket");
  await expect(frame("Invalid").locator("output")).toHaveText("Empty basket");
});
