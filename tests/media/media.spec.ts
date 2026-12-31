import { test, expect } from "@playwright/test";
import { build } from "vite";
import { resolve } from "node:path";

let script: string, style: string;
const modules = new Map<string, string>();
test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      lib: { entry: resolve("tests/media/fixture.tsx"), name: "fixture", formats: ["es"] },
    },
  });
  const { output } = Array.isArray(bundle)
    ? bundle[0]
    : "output" in bundle
      ? bundle
      : { output: [] };
  for (const entry of output) {
    if (entry.type === "chunk") {
      modules.set("/" + entry.fileName, entry.code);
      if (entry.isEntry) script = entry.fileName;
    }
    if (entry.type === "asset" && entry.fileName.endsWith(".css")) style = String(entry.source);
  }
});
test.use({ viewport: { width: 375, height: 812 }, reducedMotion: "reduce", hasTouch: true });
test.beforeEach(async ({ page }) => {
  await page.route("https://review.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><style>
      body {margin:0;--ink:#111;--paper:#fff;--soft:#eee;--bg:#fafafa;--muted:#666;--tint:#0001;--accent:#6045e9;font:14px system-ui}
      #root{height:100dvh;display:flex;flex-direction:column}input{margin:8px;height:40px}${style}
      </style><main id="root"></main><script type="module" src="/${script}"></script>`,
      });
    if (modules.has(path))
      return route.fulfill({
        contentType: "application/javascript; charset=utf-8",
        body: modules.get(path),
      });
    if (path === "/live")
      return route.fulfill({
        contentType: "application/octet-stream",
        body: '<button onclick="this.textContent=innerWidth">Start</button>',
      });
    return route.fulfill({
      contentType: "image/png",
      path: resolve("examples/assets", path === "/second" ? "ticket.png" : "trip.png"),
    });
  });
  await page.goto("https://review.test/");
});
test("a finding highlights the fitted screenshot through zoom, comments and rotation", async ({
  page,
}) => {
  await page.goto("https://review.test/?finding");
  const focus = page.locator(".finding-focus");
  const layer = page.locator(".comment-layer");
  await expect(focus).toBeInViewport();
  await expect(focus).toHaveCSS("pointer-events", "none");
  await page.keyboard.press("=");
  const image = (await layer.boundingBox())!;
  const region = (await focus.boundingBox())!;
  expect(region.x).toBeCloseTo(image.x + image.width * 0.1, 0);
  expect(region.y).toBeCloseTo(image.y + image.height * 0.4, 0);
  expect(region.width).toBeCloseTo(image.width * 0.6, 0);
  expect(region.height).toBeCloseTo(image.height * 0.2, 0);
  await page.keyboard.press("c");
  await page.mouse.click(region.x + region.width / 2, region.y + region.height / 2);
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  await expect(field).toBeFocused();
  await field.press("Escape");
  await page.getByRole("button", { name: "Expand Alpine" }).click();
  await page.getByRole("button", { name: "Rotate clockwise" }).click();
  await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.getByRole("button", { name: "Fit to window" })).toHaveText("150%");
  const rotated = (await page.locator(".media-surface img").boundingBox())!;
  const box = (await focus.boundingBox())!;
  expect(box.x).toBeCloseTo(rotated.x + rotated.width * 0.4, 0);
  expect(box.y).toBeCloseTo(rotated.y + rotated.height * 0.1, 0);
  expect(box.width).toBeCloseTo(rotated.width * 0.2, 0);
  expect(box.height).toBeCloseTo(rotated.height * 0.6, 0);
  await page.getByRole("button", { name: "Next frame · Alpine" }).click();
  await expect(focus).toHaveCount(0);
});

test("a read-only comparison highlights only a matching Before image", async ({ page }) => {
  await page.goto("https://review.test/?change");
  const focus = page.locator(".finding-focus");
  await expect(focus).toHaveCount(1);
  await expect(
    page.getByRole("group", { name: "Before · Alpine" }).locator(".finding-focus"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open image · Before · Alpine" }).click();
  await expect(page.getByRole("dialog").locator(".finding-focus")).toBeInViewport();
  await page.goto("https://review.test/?replacement");
  await expect(page.getByRole("button", { name: "Open image · Before · Alpine" })).toBeVisible();
  await expect(focus).toHaveCount(0);
});

test("opens the third alternative, navigates the full strip and restores position", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const compare = page.getByRole("group", { name: "Compare previews" });
  await expect(page.getByRole("combobox", { name: "Variant", exact: true })).toHaveValue("3");
  await expect(button("Open image · Field")).toBeInViewport({ ratio: 0.98 });
  await button("Field").click();
  await expect(button("Field")).toHaveAttribute("aria-pressed", "true");
  await compare.press("ArrowRight");
  await expect(page.getByText("Preview pending")).toBeInViewport();
  await compare.press("End");
  await expect(page.getByText("Preview failed")).toBeInViewport();
  await compare.press("Home");
  await button("Next frame · Alpine").click();
  await button("Open image · Alpine · Frame 2").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await button("Zoom in").click();
  await expect(button("Fit to window")).toHaveText("150%");
  await page.keyboard.press("r");
  await page.setViewportSize({ width: 812, height: 375 });
  await expect(button("Fit to window")).toHaveText("150%");
  await page.keyboard.press("Escape");
  await expect(button("Open image · Alpine · Frame 2")).toBeFocused();
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(button("Open image · Alpine · Frame 2")).toBeInViewport({ ratio: 0.98 });
});
test("keeps a running prototype alive while typing, enlarging and switching", async ({ page }) => {
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  const control = page.frameLocator("iframe").getByRole("button");
  await control.click();
  await expect(control).toHaveText("375");
  await page.getByRole("textbox").fill("keep map");
  await page.setViewportSize({ width: 360, height: 720 });
  await page.getByRole("button", { name: "Expand Atlas" }).click();
  await expect(control).toHaveText("375");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(control).toHaveText("375");
  await page.getByRole("button", { name: "Close viewer" }).click();
  await expect(control).toHaveText("375");
  await expect(page.getByRole("textbox")).toHaveValue("keep map");
  await expect(page.getByRole("button", { name: "Expand Atlas" })).toBeFocused();
});
test("swipes the strip, pinches at the image, and pans without treating a drag as a click", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Uses the Chromium touch input protocol");
  const session = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...xs: number[]) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: xs.map((x, id) => ({ x, id, y: 350 })),
    });
  await expect(page.getByRole("button", { name: "Open image · Field" })).toBeInViewport();
  await touch("touchStart", 300);
  for (let x = 280; x >= 60; x -= 20) {
    await touch("touchMove", x);
    await page.waitForTimeout(20);
  }
  await touch("touchEnd");
  await expect(page.getByRole("combobox", { name: "Variant", exact: true })).toHaveValue("4");
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("3");
  await page.getByRole("button", { name: "Open image · Field" }).tap();
  const zoom = page.getByRole("button", { name: "Fit to window" });
  await expect(zoom).toHaveText("Fit");
  await touch("touchStart", 130, 230);
  await touch("touchMove", 80, 280);
  await touch("touchEnd");
  await expect(zoom).toHaveText("200%");
  const image = page.getByRole("img", { name: "Field" });
  const start = await image.boundingBox();
  await page.mouse.move(150, 350);
  await page.mouse.down();
  await page.mouse.move(220, 280, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await image.boundingBox())!.y - start!.y)).toBe(-70);
  await expect(zoom).toHaveText("200%");
  await zoom.click();
  await expect(zoom).toHaveText("Fit");
});
test("keeps the active direction centered after a mouse drag and a fold", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Open image · Field" })).toBeInViewport();
  await page.mouse.move(310, 320);
  await page.mouse.down();
  await page.mouse.move(50, 320, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Variant", exact: true })).toHaveValue("4");
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [768, 1024],
    [360, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByText("Preview pending")).toBeInViewport({ ratio: 0.98 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test("inspects a desktop screenshot at native size even beyond 6× fit", async ({ page }) => {
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2880;
    canvas.height = 1800;
    return canvas.toDataURL().split(",")[1];
  });
  await page.route("https://review.test/image", (route) =>
    route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") }),
  );
  await page.reload();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Open image · Field").click();
  const image = page.getByRole("img", { name: "Field" });
  await expect(image).toHaveJSProperty("naturalWidth", 2880);
  const width = async () => Math.round((await image.boundingBox())!.width);
  await expect.poll(width).toBeLessThan(375);
  await button("Actual size (100%)").click();
  await expect.poll(width).toBe(2880);
  await page.keyboard.press("0");
  await expect.poll(width).toBeLessThan(375);
  await page.keyboard.press("1");
  await expect.poll(width).toBe(2880);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(button("Actual size (100%)")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(width).toBe(2880);
});

test("marks all suggested alternatives independently from the reviewer's choice", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  for (const name of ["Atlas", "Field"]) {
    await expect(page.getByRole("group", { name, exact: true })).toHaveAccessibleDescription(
      "Suggested",
    );
    await expect(
      page.getByRole("combobox", { name: "Variant" }).locator("option").filter({ hasText: name }),
    ).toContainText("Suggested");
  }
  await button("Field").tap();
  await expect(button("Field")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Field")).not.toContainText("Suggested");
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("1");
  await button("Alpine").tap();
  await expect(button("Alpine")).not.toContainText("Suggested");
  await expect(button("Alpine")).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("combobox", { name: "Variant" }).locator("option[value='3']"),
  ).not.toContainText("Chosen");
  await button("Expand Alpine").tap();
  const variants = page.getByRole("combobox", { name: "Variant" });
  await expect(variants.locator("option[value='2']")).toHaveText("Atlas · Suggested");
});

test("discovers only declared options without activating HTML or loading resources", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("https://assets.test/**", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: `<!doctype html>
      <!-- <meta name="wedjat-screen" content="comment"> -->
      <script>if (typeof location !== "undefined" && location.hostname === "review.test")
        document.body.dataset.activated = "yes";
        const text = '<meta name="wedjat-screen" content="script">';
      </script>
      <meta name="wedjat-screen" content="${"x".repeat(255)}🚆" data-label="Too long">
      <meta name="wedjat-screen" content="home" data-label="Home &amp; garden">
      <meta name="wedjat-screen" content="home" data-label="Duplicate">
      <meta name="wedjat-screen" content=" ">
      <meta content="map" name="wedjat-screen">
      <meta name="wedjat-screen" content="${"x".repeat(254)}🚆" data-label="At limit">
      <meta name="wedjat-theme" content="dark">
      <link rel="stylesheet" href="https://assets.test/styles">
      <iframe src="https://assets.test/frame"></iframe>
      <img src="https://assets.test/photo">
      <p>Map</p>`,
    }),
  );
  await page.reload();
  const controls = page.getByRole("group", { name: "Prototype controls" });
  await expect(page.frameLocator("iframe").getByText("Map")).toBeAttached();
  await expect(controls).toHaveCount(0);
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  const screen = controls.getByRole("combobox");
  await expect(screen).toHaveValue("home");
  await expect(screen.locator("option")).toHaveText(["Home & garden", "map", "At limit"]);
  await expect(controls.getByRole("button")).toHaveCount(0);
  await expect(page.locator("body")).not.toHaveAttribute("data-activated");
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Expand Atlas" }).tap();
  await expect(screen).toBeInViewport();
  await page.getByRole("button", { name: "Next variant" }).tap();
  await expect(controls).toHaveCount(0);
});

test("keeps a single declared screen and exposes only the independent theme controls", async ({
  page,
}) => {
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: `<meta name="wedjat-screen" content="summary">
      <meta name="wedjat-theme" content="light dark">
      <output></output>
      <script>
        function show() {
          document.querySelector("output").textContent = window.wedjat.screen + " " + window.wedjat.theme;
        }
        show();
        window.addEventListener("wedjatchange", show);
      </script>`,
    }),
  );
  await page.reload();
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  const output = page.frameLocator("iframe").locator("output");
  await expect(output).toHaveText("summary light");
  await expect(page.getByRole("combobox", { name: "Prototype screen" })).toHaveCount(0);
  await page.getByRole("button", { name: "Dark prototype" }).tap();
  await expect(output).toHaveText("summary dark");
});

test("keeps evidence and pagination steady as detail controls change", async ({ page }) => {
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: '<meta name="wedjat-theme" content="light dark"><p>Map</p>',
    }),
  );
  await page.goto("https://review.test/?comments");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const plane = page.getByRole("group", { name: "Atlas", exact: true }).locator(".media-plane");
  const geometry = () =>
    page
      .locator(".media-track")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
  await expect(page.frameLocator("iframe").getByText("Map")).toBeAttached();
  await expect(button("Comment")).toBeVisible();
  const initial = await geometry();
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  await expect(button("Dark prototype")).toBeVisible();
  expect(await geometry()).toEqual(initial);
  const preview = await plane.boundingBox();
  const target = await button("Try").boundingBox();
  await button("Try").tap();
  expect(await button("Try").boundingBox()).toEqual(target);
  await button("Comment").tap();
  expect(await plane.boundingBox()).toEqual(preview);
  await button("Next frame · Atlas").tap();
  await expect(button("Dark prototype")).toHaveCount(0);
  expect(await plane.boundingBox()).toEqual(preview);
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("4");
  await expect(button("Comment")).toHaveCount(0);
  expect(await geometry()).toEqual(initial);

  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  await button("Previous frame · Atlas").tap();
  await page.setViewportSize({ width: 320, height: 300 });
  await expect(button("Dark prototype")).toBeInViewport({ ratio: 1 });
  const options = (await button("Dark prototype").boundingBox())!;
  expect(options.y + options.height).toBeLessThanOrEqual((await plane.boundingBox())!.y);
  await expect(button("Zoom controls")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".media-pages")).toHaveCount(0);
  const picker = page.getByRole("combobox", { name: "Variant" });
  await picker.scrollIntoViewIfNeeded();
  await expect(picker).toBeInViewport({ ratio: 1 });
  const media = (await plane.boundingBox())!;
  expect(media.y + media.height).toBeLessThanOrEqual((await picker.boundingBox())!.y);
});

test("the split toolbar keeps narrow screen, theme, zoom and mode targets separate", async ({
  page,
}) => {
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: '<meta name="wedjat-theme" content="light dark"><meta name="wedjat-screen" content="start"><meta name="wedjat-screen" content="map"><p>Map</p>',
    }),
  );
  await page.goto("https://review.test/?comments");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const picker = page.getByRole("combobox", { name: "Variant", exact: true });
  await picker.selectOption("2");
  await expect(button("Dark prototype")).toBeVisible();
  for (const width of [320, 390, 600, 820]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(button("Zoom controls")).toHaveCount(width < 600 ? 1 : 0);
    const tools = page.locator(".stage-commands button, .stage-commands select");
    const boxes = await tools.evaluateAll((ns) =>
      ns.map((n) => n.getBoundingClientRect().toJSON()),
    );
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.left).toBeGreaterThanOrEqual(i ? boxes[i - 1].right - 0.1 : 0);
      expect(box.right).toBeLessThanOrEqual(width);
    }
    await expect(page.locator(".comment-hint")).toHaveCount(0);
    await expect(picker).toBeInViewport({ ratio: 1 });
    await expect(button("Atlas")).toBeInViewport({ ratio: 1 });
    await expect(button("Atlas")).toHaveAttribute("aria-pressed", "false");
    if (width === 320) {
      const frame = page.locator("iframe");
      const before = await frame.boundingBox();
      await button("Comment").tap();
      await expect(page.getByText("Hold to comment")).toBeInViewport();
      expect(await frame.boundingBox()).toEqual(before);
      await button("Try").tap();
      await expect(page.locator(".comment-hint")).toHaveCount(0);
    }
  }
  await button("Next variant").click();
  await expect(picker).toHaveValue("3");
  await expect(button("Field")).toHaveAttribute("aria-pressed", "false");
});

test("comment options restore the editor focus", async ({ page }) => {
  await page.goto("https://review.test/?comments");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  await button("Comment").tap();
  await page.getByRole("button", { name: /Place a pin/ }).tap();
  await expect(field).toBeFocused();
  await field.fill("Hello");
  await field.press("Enter");
  await button("Comment").press("Enter");
  await page.getByRole("button", { name: /Outline an area/ }).press("Enter");
  await expect(field).toBeFocused();
  await field.fill("More");
  await field.press("Enter");
  await expect(button("Edit area 2")).toBeInViewport();
});

test("saved areas leave their interior free for new pins and panning", async ({ page }) => {
  await page.goto("https://review.test/?comments");
  const layer = page.getByRole("group", { name: "Field", exact: true }).locator(".comment-layer");
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  const area = page.getByRole("button", { name: "Edit area 1", exact: true });
  await expect(layer).toBeInViewport();
  await page.keyboard.press("c");
  const { x, y, width, height } = (await layer.boundingBox())!;
  await page.mouse.move(x + width * 0.15, y + height * 0.15);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.85, y + height * 0.85, { steps: 5 });
  await page.mouse.up();
  await field.fill("Large area");
  await field.press("Enter");
  await expect(area).toBeInViewport();

  await page.keyboard.press("c");
  await layer.click({ position: { x: width / 2, y: height / 2 } });
  await expect(field).toHaveValue("");
  await field.fill("Inside");
  await field.press("Enter");
  await expect(page.getByRole("button", { name: "Edit pin 2" })).toBeVisible();

  await area.tap();
  await expect(field).toHaveValue("Large area");
  const move = page.getByRole("button", { name: /Move area 1/ });
  const box = (await move.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2);
  await page.mouse.up();
  await expect.poll(async () => (await move.boundingBox())!.x).toBeCloseTo(box.x + 10, 0);
  await field.press("Escape");
  await area.press("Enter");
  await expect(field).toHaveValue("Large area");
  await field.press("Escape");

  await page.keyboard.press("=");
  await page.keyboard.press("=");
  await expect(page.getByRole("button", { name: "Zoom controls" })).toHaveText("225%");
  const badge = (await area.boundingBox())!;
  expect(badge.width).toBeCloseTo(44, 0);
  expect(badge.height).toBeCloseTo(44, 0);
  const zoomed = (await layer.boundingBox())!;
  const cx = zoomed.x + zoomed.width / 2;
  const cy = zoomed.y + zoomed.height / 2;
  await page.mouse.move(cx - 40, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 70, cy, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => (await layer.boundingBox())!.x).toBeCloseTo(zoomed.x - 30, 0);
  await expect(field).toHaveCount(0);
});

test("Try preserves zoom and guest state, and a tag restores its screen and theme", async ({
  page,
}) => {
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: `<meta name="wedjat-screen" content="home">
      <meta name="wedjat-screen" content="map">
      <meta name="wedjat-theme" content="light dark">
      <button style="margin:300px 90px;padding:24px" onclick="this.textContent='Explored'">Start</button>
      <output></output>
      <script>
        function show() {
          document.querySelector("output").textContent = window.wedjat.screen + " " + window.wedjat.theme;
        }
        show();
        window.addEventListener("wedjatchange", show);
      </script>`,
    }),
  );
  await page.goto("https://review.test/?comments");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  const screen = page.getByRole("combobox", { name: "Prototype screen" });
  const frame = page.frameLocator("iframe");
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  await expect(button("Comment")).toHaveAttribute("aria-pressed", "true");
  await screen.selectOption("map");
  await button("Dark prototype").click();
  await button("Zoom controls").click();
  await button("Zoom in").click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("t");
  await expect(button("Try")).toHaveAttribute("aria-pressed", "true");
  await frame.getByRole("button").click();
  await button("Comment").click();
  await expect(button("Zoom controls")).toHaveText("150%");
  await page.keyboard.press("p");
  await field.fill("Here");
  await field.press("Enter");
  await screen.selectOption("home");
  await button("Light prototype").click();
  await expect(button("Edit pin 1")).toHaveCount(0);
  await button("Try").click();
  await button("Reopen Here").click();
  await expect(button("Comment")).toHaveAttribute("aria-pressed", "true");
  await expect(screen).toHaveValue("map");
  await expect(frame.locator("output")).toHaveText("map dark");
  await expect(frame.locator("button")).toHaveText("Explored");
  await expect(page.getByRole("button", { name: /Move pin 1/ })).toBeInViewport();
  await expect(field).toBeFocused();
});

test("draws on fitted pixels, pans inline and keeps keyboard fullscreen available", async ({
  page,
}) => {
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 600;
    return canvas.toDataURL().split(",")[1];
  });
  await page.route("https://review.test/image", (route) =>
    route.fulfill({ contentType: "image/png", body: Buffer.from(png, "base64") }),
  );
  await page.goto("https://review.test/?comments");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = page.getByRole("textbox", { name: "Comment", exact: true });
  const card = page.getByRole("group", { name: "Field", exact: true });
  const layer = card.locator(".comment-layer");
  await expect(layer).toBeInViewport();
  await page.keyboard.press("c");
  await expect(layer).toHaveCSS("cursor", "crosshair");
  const { x, y, width, height } = (await layer.boundingBox())!;
  expect(width / height).toBeCloseTo(2);
  await page.mouse.move(x + width / 4, y + height / 4);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.75, y + height * 0.75, { steps: 8 });
  await page.mouse.up();
  await expect(field).toBeFocused();
  await field.fill("Crop");
  await field.press("Enter");
  await expect(button("Edit area 1")).toBeInViewport();
  const fitted = (await layer.boundingBox())!.width;
  await page.keyboard.press("=");
  await expect(button("Zoom controls")).toHaveText("150%");
  await expect.poll(async () => (await layer.boundingBox())!.width).toBeCloseTo(fitted * 1.5, 0);
  const left = (await layer.boundingBox())!.x;
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await layer.boundingBox())!.x).toBeCloseTo(left - 48, 0);
  await page.keyboard.press("0");
  await button("Open image · Field").press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(button("Comment")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button("Open image · Field")).toBeFocused();
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("4");
  await expect(button("Comment")).toHaveCount(0);
  await page.keyboard.press("p");
  await expect(field).toHaveCount(0);
});

test("expanded Comment follows rotation and keeps the editor inside the viewer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("https://review.test/?comments");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const viewer = page.getByRole("dialog", { name: /Preview/ });
  const field = viewer.getByRole("textbox", { name: "Comment", exact: true });
  await page.getByRole("combobox", { name: "Variant", exact: true }).selectOption("2");
  await button("Expand Atlas").click();
  await expect(button("Comment")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Try")).toBeInViewport({ ratio: 1 });
  await expect(button("Pan preview")).toHaveCount(0);
  await button("Rotate clockwise").click();
  const layer = viewer.locator(".comment-layer");
  await expect.poll(async () => (await layer.boundingBox())?.width).toBeCloseTo(304, 0);
  const rotated = (await layer.boundingBox())!;
  await page.mouse.move(rotated.x + rotated.width * 0.3, rotated.y + rotated.height * 0.6);
  await page.mouse.down();
  await expect(viewer.locator(".comment-ghost .comment-badge")).toBeVisible();
  await expect(field).toHaveCount(0);
  await page.mouse.up();
  await expect(field).toBeFocused();
  await field.fill("Rotated");
  await field.press("Enter");
  await button("Comment").press("a");
  await expect(field).toBeFocused();
  await field.press("Shift+Tab");
  await expect(button("Move area 2 with arrow keys")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await field.press("Escape");
  await expect(viewer).toBeVisible();
  await button("Close viewer").click();
  const pin = button("Edit pin 1");
  await expect(pin).toBeInViewport();
  const original = (await page.locator("iframe").boundingBox())!;
  const badge = (await pin.boundingBox())!;
  expect((badge.x + badge.width / 2 - original.x) / original.width).toBeCloseTo(0.6, 1);
  expect((badge.y + badge.height / 2 - original.y) / original.height).toBeCloseTo(0.7, 1);
});

test("browses 128 variants instantly without voting and keeps frame and choice on close", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("https://review.test/?many");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const title = "Checkout summary and promotional code — Layout 128";
  const picker = page.getByRole("button", { name: /^Browse variants/ });
  const search = page.getByRole("searchbox", { name: "Search variants" });
  const list = page.getByRole("dialog", { name: "Browse variants" });
  await picker.click();
  await search.fill("suggested");
  await list.getByRole("button", { name: /Layout 128/ }).click();
  await expect(button("Expand " + title)).toBeInViewport({ ratio: 1, timeout: 700 });
  await expect(picker).toContainText("128 / 128");
  await expect(picker).toContainText("Layout 128");
  await expect(picker).toBeFocused();
  await expect(button(title)).toHaveAttribute("aria-pressed", "false");
  await button("Expand " + title).click();
  await button("Next frame · " + title).click();
  await expect(page.getByText("Frame 2 of 2", { exact: true })).toBeVisible();
  await expect(button(title)).toContainText("Suggested");
  await expect(button(title)).not.toContainText("Chosen");
  await button(title).click();
  await expect(button(title)).toContainText("Chosen");
  await picker.click();
  await search.fill("chosen");
  await expect(list.getByRole("button", { name: /Layout 128/ })).toContainText(
    "Chosen · Suggested",
  );
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(button("Close viewer")).toBeVisible();
  await picker.click();
  await search.fill("Layout 23");
  await list.getByRole("button", { name: /Layout 23/ }).click();
  await expect(picker).toContainText("Variant 23 of 128");
  await picker.press("End");
  await expect(button(title)).toHaveAttribute("aria-pressed", "true");
  await button("Close viewer").click();
  await expect(button("Expand " + title)).toBeFocused();
  await expect(button("Expand " + title)).toBeInViewport({ ratio: 1 });
  await expect(button(title)).toContainText("Chosen");
  await expect(button(title)).not.toContainText("Suggested");
  await expect(page.getByText("Frame 2 of 2", { exact: true })).toBeInViewport();
});

test("play reveals the preview and keyboard focus follows the current direction", async ({
  page,
}) => {
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: '<button onclick="this.textContent=Number(this.textContent)+1">0</button>',
    }),
  );
  await page.goto("https://review.test/?play");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const first = page.getByRole("group", { name: "First", exact: true });
  const frame = first.locator("iframe");
  const counter = frame.contentFrame().getByRole("button");
  const play = button("Play walkthrough · First");
  await expect(counter).toHaveText("0");
  await first.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await expect(frame).not.toBeInViewport({ ratio: 0.6 });
  await play.click();
  await expect(frame).toBeInViewport({ ratio: 0.99 });
  await expect(counter).toHaveText("1");
  await button("Pause walkthrough · First").click();
  const resume = button("Resume walkthrough · First");
  await resume.press("Shift+Tab");
  await expect(counter).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(resume).toBeFocused();
  await resume.press("Enter");
  await button("Expand First").press("ArrowRight");
  await expect(button("Expand Second")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").locator('iframe[title="Second"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button("Expand Second")).toBeFocused();
  await button("Show Second").press("ArrowLeft");
  await expect(button("Show First")).toBeFocused();
  await expect(resume).toBeInViewport({ ratio: 1 });
  await expect(first).toBeInViewport({ ratio: 0.99 });
  await expect(counter).toHaveText("1");
  await resume.click();
  await expect(counter).toHaveText("2");
  await expect(button("Replay walkthrough · First")).toBeVisible();
});

test("the adaptive walkthrough dot is translucent on white, black and gray", async ({ page }) => {
  await page.route("https://review.test/live", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: `<button style="position:absolute;left:120px;top:120px;width:120px;height:120px;border:0;
        background:linear-gradient(to right, white 55px, gray 55px 65px, black 65px)"></button>`,
    }),
  );
  await page.setViewportSize({ width: 900, height: 1100 });
  await page.goto("https://review.test/?play");
  const frame = page.frameLocator('iframe[title="First"]');
  const cue = frame.locator('wedjat-pointer[data-action="tap"]');
  await page.getByRole("button", { name: "Play walkthrough · First" }).click();
  await expect(cue).toBeVisible();
  await page.getByRole("button", { name: "Pause walkthrough · First" }).click();
  await expect(cue).toHaveCSS("pointer-events", "none");
  // Sample the composited pixels, including the actual guest background.
  const png = await frame.getByRole("button").screenshot();
  const samples = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(image, 0, 0, 120, 120);
    return [50, 60, 70, 40, 80].map((x) =>
      Array.from(context.getImageData(x, 60, 1, 1).data.slice(0, 3)),
    );
  }, png.toString("base64"));
  const [light, gray, dark, outsideLight, outsideDark] = samples;
  for (const rgb of samples) expect(Math.max(...rgb) - Math.min(...rgb)).toBeLessThan(4);
  expect(light[0]).toBeGreaterThan(70);
  expect(light[0]).toBeLessThan(130);
  expect(dark[0]).toBeGreaterThan(130);
  expect(dark[0]).toBeLessThan(185);
  expect(Math.abs(gray[0] - 128)).toBeGreaterThan(6);
  expect(outsideLight[0]).toBeGreaterThan(245);
  expect(outsideDark[0]).toBeLessThan(10);
});
