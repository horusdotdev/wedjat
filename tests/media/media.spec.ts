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
test("opens the third alternative, navigates the full strip and restores position", async ({
  page,
}) => {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const compare = page.getByRole("group", { name: "Compare previews" });
  await expect(button("Show Field")).toHaveAttribute("aria-current", "true");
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
  await page.getByRole("button", { name: "Show Atlas" }).click();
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
  await expect(page.getByRole("button", { name: "Show North" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await page.getByRole("button", { name: "Show Field" }).tap();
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
  await expect(page.getByRole("button", { name: "Show North" })).toHaveAttribute(
    "aria-current",
    "true",
  );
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
    await expect(button("Show " + name)).toHaveAccessibleDescription("Suggested");
    await expect(button(name)).toContainText("Suggested");
    await expect(button(name)).toHaveAttribute("aria-pressed", "false");
  }
  await button("Field").tap();
  await expect(button("Field")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Field")).toContainText("Suggested");
  await button("Show Alpine").tap();
  await button("Alpine").tap();
  await expect(button("Alpine")).not.toContainText("Suggested");
  await expect(button("Alpine")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Field")).toHaveAttribute("aria-pressed", "false");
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
      <meta name="wedjat-screen" content="home" data-label="Home &amp; garden">
      <meta name="wedjat-screen" content="home" data-label="Duplicate">
      <meta name="wedjat-screen" content=" ">
      <meta content="map" name="wedjat-screen">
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
  await page.getByRole("button", { name: "Show Atlas" }).tap();
  const screen = controls.getByRole("combobox");
  await expect(screen).toHaveValue("home");
  await expect(screen.locator("option")).toHaveText(["Home & garden", "map"]);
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
  await page.getByRole("button", { name: "Show Atlas" }).tap();
  const output = page.frameLocator("iframe").locator("output");
  await expect(output).toHaveText("summary light");
  await expect(page.getByRole("combobox", { name: "Prototype screen" })).toHaveCount(0);
  await page.getByRole("button", { name: "Dark prototype" }).tap();
  await expect(output).toHaveText("summary dark");
});
