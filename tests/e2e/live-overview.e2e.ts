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
    await expect(button("Play walkthrough · First")).toBeInViewport({ ratio: 1 });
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
  await expect(page.getByRole("button", { name: /walkthrough · Still/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Play walkthrough · Live" }).click();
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

test("the reviewer controls the only active walkthrough, including after reload", async ({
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
    viewport: { width: 1400, height: 940 },
    reducedMotion: "no-preference",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const first = page.frameLocator('iframe[title="First"]');
  const status = first.locator("output");
  const other = page.frameLocator('iframe[title="Second"]').locator("output");
  const idle = async () => {
    await expect(button("Play walkthrough · First")).toBeInViewport();
    await expect(button("Play walkthrough · Second")).toBeInViewport();
    await expect(status).toHaveText("Empty basket");
    await expect(other).toHaveText("Empty basket");
    await page.waitForTimeout(700);
    await expect(status).toHaveText("Empty basket");
    await expect(other).toHaveText("Empty basket");
  };
  await idle();
  await button("Play walkthrough · First").click();
  const tap = first.locator('wedjat-pointer[data-action="tap"]');
  await expect(tap).toBeInViewport();
  await expect(status).toHaveText("Tea in basket");
  await expect(other).toHaveText("Empty basket");
  await button("Play walkthrough · Second").click();
  await expect(button("Resume walkthrough · First")).toBeVisible();
  await expect(other).toHaveText("Tea in basket");
  await button("Pause walkthrough · Second").click();
  await expect(button("Resume walkthrough · Second")).toBeVisible();
  await page.waitForTimeout(1400);
  await expect(status).toHaveText("Tea in basket");
  await expect(other).toHaveText("Tea in basket");
  await button("Expand First").click();
  const viewer = page.getByRole("dialog");
  await viewer.getByRole("button", { name: "Resume walkthrough · First" }).click();
  await expect(status).toHaveText("Order confirmed");
  await expect(button("Replay walkthrough · First")).toBeVisible();
  await button("Close viewer").click();
  await expect(other).toHaveText("Tea in basket");
  await button("Resume walkthrough · Second").click();
  await expect(other).toHaveText("Order confirmed");
  await page.reload();
  await idle();
});

test("a tap takes over, changing directions pauses and replay starts fresh", async ({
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
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const show = async (direction: string) => {
    await button("Show " + direction).tap();
    // Playback pauses at the start of smooth scrolling. Wait for the new
    // card to arrive before tapping so Playwright won't scroll it mid-snap.
    await expect(page.getByRole("group", { name: direction, exact: true })).toBeInViewport({
      ratio: 0.999,
    });
  };
  await button("Play walkthrough · First").tap();
  await expect(status).toHaveText("Tea in basket");
  const target = first.locator("#change");
  const { x, y, width, height } = (await target.boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await expect(status).toHaveText("Coffee in basket");
  await page.waitForTimeout(1400);
  await expect(status).toHaveText("Coffee in basket");
  await expect(other).toHaveText("Empty basket");

  await show("Second");
  await button("Play walkthrough · Second").tap();
  await expect(other).toHaveText("Tea in basket");
  await show("First");
  await expect(button("Resume walkthrough · Second")).toHaveCount(1);
  await button("Replay walkthrough · First").tap();
  await expect(status).toHaveText("Tea in basket");
  await expect(status).toHaveText("Order confirmed");
  await expect(other).toHaveText("Tea in basket");
  await show("Second");
  await button("Resume walkthrough · Second").tap();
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
  const play = (name: string) =>
    page.getByRole("button", { name: "Play walkthrough · " + name }).click();
  await play("Keyboard");
  await frame("Keyboard").locator("#change").focus();
  await page.keyboard.press("Enter");
  await expect(frame("Keyboard").locator("output")).toHaveText("Coffee in basket");
  await expect(page.getByRole("button", { name: "Replay walkthrough · Keyboard" })).toBeVisible();
  for (const name of ["Disabled", "Invalid"]) {
    await play(name);
    await expect(page.getByRole("button", { name: "Replay walkthrough · " + name })).toBeVisible();
    await expect(frame(name).locator("output")).toHaveText("Empty basket");
  }
  await play("Gift");
  await expect(frame("Gift").locator("#gift")).toBeChecked();
  await expect(frame("Gift").locator("output")).toHaveText("Tea in basket");
  await expect(frame("Keyboard").locator("output")).toHaveText("Coffee in basket");
});

test("the visible drag follows its target, pauses in place and yields to a real tap", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(
    join(home, "drag.html"),
    `<!doctype html>
      <style>
        #pad{position:absolute;left:40px;top:60px;width:200px;height:200px;background:silver}
        button{position:absolute;top:280px;left:40px;width:200px;height:60px}
      </style>
      <div id="pad"></div><output></output><button type="button">Reset</button>
      <script>
        const pad = document.querySelector("#pad");
        const output = document.querySelector("output");
        const point = e => [Math.round(e.clientX), Math.round(e.clientY)].join(",");
        let start;
        pad.addEventListener("pointerdown", e => {
          start = e.pointerType + " " + point(e);
          output.textContent = start;
        });
        pad.addEventListener("pointermove", e => {
          if (e.buttons === 1) output.textContent = start + " moving " + point(e);
        });
        pad.addEventListener("pointerup", e => output.textContent = start + " released " + point(e));
        pad.addEventListener("pointercancel", () => output.textContent = "Cancelled");
        document.querySelector("button").onclick = () => output.textContent += " reset";
      </script>`,
  );
  await review.publish({
    id: "intro",
    title: "Moving a selection",
    kind: "overview",
    scope: { width: 320, height: 640 },
    variants: [
      {
        id: "drag",
        title: "Drag",
        description: "Move the selection across the pad.",
        artifacts: ["drag.html"],
        walkthrough: [
          {
            target: "#pad",
            delayMs: 500,
            gesture: { from: [0.2, 0.3], to: [0.7, 0.8], durationMs: 1500 },
          },
        ],
      },
    ],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "no-preference",
  });
  const frame = page.frameLocator('iframe[title="Drag"]');
  const status = frame.locator("output");
  const cue = frame.locator('wedjat-pointer[data-action="gesture"]');
  const control = (action: string) =>
    page.getByRole("button", { name: action + " walkthrough · Drag", exact: true });
  await control("Play").tap();
  await expect(status).toHaveText(/^touch 80,120 moving/);
  await control("Pause").tap();
  await expect(control("Resume")).toBeVisible();
  await expect(cue).toBeInViewport();
  await expect(cue).toHaveCSS("pointer-events", "none");
  // Allow the last in-flight frame to arrive and hold past the entire gesture.
  await page.waitForTimeout(100);
  const paused = await status.textContent();
  expect(paused).toMatch(/^touch 80,120 moving/);
  const center = await cue.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  });
  expect(paused).toBe("touch 80,120 moving " + center.join(","));
  await page.waitForTimeout(1600);
  await expect(status).toHaveText(paused!);
  await control("Resume").tap();
  await expect(status).toHaveText("touch 80,120 released 180,220");
  await expect(cue).toBeHidden();

  await control("Replay").tap();
  await expect(status).toHaveText(/^touch 80,120 moving/);
  const { x, y, width, height } = (await frame.getByRole("button").boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await expect(status).toHaveText("Cancelled reset");
  await expect(cue).toBeHidden();
  await expect(control("Replay")).toBeVisible();
});

test("a long description, Tab and arrow navigation preserve the next walkthrough step", async ({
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
    variants: [
      {
        ...direction("First"),
        description: "Read the order and compare the drinks before checking out. ".repeat(9),
      },
      direction("Second"),
    ],
  });
  const page = await visit(review, undefined, {
    viewport: { width: 375, height: 812 },
    reducedMotion: "no-preference",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const first = page.getByRole("group", { name: "First", exact: true });
  const frame = first.locator("iframe");
  const status = frame.contentFrame().locator("output");
  await expect(status).toHaveText("Empty basket");
  await first.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(frame).not.toBeInViewport({ ratio: 0.6 });
  await button("Play walkthrough · First").click();
  await expect(frame).toBeInViewport({ ratio: 0.99 });
  await expect(status).toHaveText("Tea in basket");
  await button("Pause walkthrough · First").click();
  const resume = button("Resume walkthrough · First");
  await resume.press("Shift+Tab");
  await expect(frame.contentFrame().locator("#change")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(resume).toBeFocused();
  await resume.press("Enter");
  await expect(status).toHaveText("Order confirmed");
  await button("Expand First").press("ArrowRight");
  await expect(button("Expand Second")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").locator('iframe[title="Second"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button("Expand Second")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(button("Expand First")).toBeFocused();
  await expect(status).toHaveText("Order confirmed");
  await expect(button("Replay walkthrough · First")).toBeInViewport();
});
