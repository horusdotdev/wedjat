// Executed with node -e in a directory with Playwright installed. No checkout needed.
const { once } = require("node:events");
const { lstatSync } = require("node:fs");
const { createServer, connect } = require("node:net");
const { createInterface } = require("node:readline");
const { chromium, expect } = require("@playwright/test");

async function run() {
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  const read = async () => {
    const { value, done } = await lines.next();
    if (done) throw new Error();
    return value;
  };
  let bridge, browser;
  const connections = new Set();
  try {
    let origin = process.argv[1];
    if (origin.startsWith("/tmp/")) {
      const path = origin;
      const stat = lstatSync(path);
      if (!stat.isSocket() || stat.uid !== process.getuid() || stat.mode & 0o077) throw new Error();
      bridge = createServer((client) => {
        connections.add(client);
        const upstream = connect(path);
        client.on("close", () => {
          connections.delete(client);
          upstream.destroy();
        });
        upstream.on("close", () => client.destroy());
        client.on("error", () => upstream.destroy());
        upstream.on("error", () => client.destroy());
        client.pipe(upstream).pipe(client);
      });
      bridge.listen(0, "127.0.0.1");
      await once(bridge, "listening");
      origin = "http://127.0.0.1:" + bridge.address().port;
    }
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw new Error();
    browser = await chromium.launch();
    const context = await browser.newContext({ serviceWorkers: "block" });
    context.setDefaultTimeout(15_000);
    let bypass = false;
    await context.route("**/*", (route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      bypass = true;
      return route.abort();
    });
    console.log("ready");
    const { fragment, note } = JSON.parse(await read());
    const first = await context.newPage();
    await first.evaluate((url) => location.replace(url), origin + "/" + fragment);
    await expect.poll(() => first.url() === origin + "/", { timeout: 15_000 }).toBe(true);
    const image = first.getByRole("button", { name: /Open image/ });
    await expect(image).toBeVisible();
    await expect(image).toHaveJSProperty("naturalWidth", 32);
    await expect(image).toHaveJSProperty("naturalHeight", 20);
    const editor = (page) => page.getByRole("textbox", { name: /note/i });
    await editor(first).fill(note);
    await expect(first.getByText("Saved", { exact: true })).toBeVisible();
    await first.close();

    // A fresh tab shares only the login cookie, not the original tab's edit journal.
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await expect(editor(page)).toHaveValue(note);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    console.log("draft");
    if ((await read()) !== "submit") throw new Error();
    await page.getByRole("button", { name: /Send feedback/ }).click();
    const sheet = page.getByRole("dialog", { name: "Send feedback" });
    await expect(sheet.getByText(note, { exact: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Send 1 change", exact: true }).click();
    await expect(sheet).toBeHidden();
    const queue = page.getByRole("navigation", { name: "Review items" });
    await expect(queue).toContainText("Two colours");
    const document = await page.evaluateHandle(() => window.document);
    console.log("sent");
    if ((await read()) !== "published") throw new Error();
    await expect(queue).toContainText("Updated palette", { timeout: 20_000 });
    if (!(await document.evaluate((node) => node === window.document))) throw new Error();
    const changes = page.getByRole("button", { name: /Revision 2 available/ });
    await expect(changes).toBeVisible();
    await expect(editor(page)).toHaveValue(note);
    await changes.click();
    await expect(page.getByRole("heading", { name: "Updated palette" })).toBeVisible();
    await expect(editor(page)).toHaveValue("");
    await page.getByRole("button", { name: "History", exact: true }).click();
    const history = page.getByRole("dialog", { name: "Feedback history" });
    await expect(history.getByText(note, { exact: true })).toBeVisible();
    await expect(history).toContainText("Earlier revision");
    if (bypass) throw new Error();
    console.log("visible");
  } finally {
    input.close();
    bridge?.close();
    for (const connection of connections) connection.destroy();
    await browser?.close();
  }
}

// Playwright failures can contain URLs, cookies and page content.
run().catch(() => {
  process.exitCode = 1;
});
