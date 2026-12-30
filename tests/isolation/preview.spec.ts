import { expect, test } from "@playwright/test";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { build } from "vite";
import { packageInteractiveDirectory, rawArtifactHeaders } from "../../src/isolation/server";

let base: string;
let script: string;
let artifact: string;
let submitted = 0;
const requests: string[] = [];
const server = createServer((req, res) => {
  const path = req.url!;
  requests.push(path);
  if (path === "/review/") {
    res
      .writeHead(200, {
        "Content-Type": "text/html",
        "Content-Security-Policy":
          "base-uri 'none'; object-src 'none'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; form-action 'none'",
        "Set-Cookie": "review=test-only; HttpOnly; SameSite=Strict; Path=/",
      })
      .end('<!doctype html><button>Rerender</button><main></main><script src="./app.js"></script>');
  } else if (path === "/review/app.js") {
    res.writeHead(200, { "Content-Type": "text/javascript" }).end(script);
  } else if (req.headers.cookie !== "review=test-only") {
    res.writeHead(401).end();
  } else if (path === "/review/raw") {
    res.writeHead(200, Object.fromEntries(rawArtifactHeaders("text/html"))).end(artifact);
  } else if (
    path === "/review/submit" &&
    req.method === "POST" &&
    req.headers["x-intent"] === "feedback" &&
    req.headers.origin === base
  ) {
    submitted++;
    res.writeHead(204).end();
  } else res.writeHead(403).end();
});

test.beforeAll(async () => {
  const bundle = await build({
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      lib: {
        entry: resolve("tests/isolation/host.ts"),
        formats: ["iife"],
        name: "fixture",
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!result || !("output" in result)) throw Error("No Vite bundle");
  script = result.output[0].code;
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No HTTP fixture");
  base = "http://127.0.0.1:" + address.port;
});
test.afterAll(() => {
  server.close();
});
test.beforeEach(() => {
  requests.length = 0;
  submitted = 0;
});

test("relative scripts, CSS and images work at target size across a React rerender", async ({
  page,
}) => {
  artifact = await packageInteractiveDirectory("tests/isolation/export");
  await page.goto(base + "/review/");
  const frame = page.frameLocator("iframe");
  await expect(frame.getByRole("button", { name: "Next" })).toHaveCSS("color", "rgb(26, 76, 80)");
  await expect(frame.locator("img")).toHaveJSProperty("naturalWidth", 12);
  await expect(frame.locator("body")).toBeVisible();
  expect(
    await frame
      .locator("body")
      .evaluate(() => [innerWidth, innerHeight, origin, document.referrer]),
  ).toEqual([375, 480, "null", ""]);
  await frame.getByText("Next").click();
  await expect(frame.locator("output")).toHaveText("Step 1");
  await page.getByText("Rerender").click();
  await frame.getByText("Next").click();
  await expect(frame.locator("output")).toHaveText("Step 2");
  await frame.getByText("Reset").click();
  await expect(frame.locator("output")).toHaveText("reset");
  expect(requests.filter((path) => path.includes("assets"))).toEqual([]);
});

test("opaque sandbox blocks credentials, navigation, feedback, and network", async ({
  page,
  context,
}) => {
  const remote = base.replace("127.0.0.1", "localhost") + "/remote";
  artifact = `<meta http-equiv="refresh" content="0;url=${base}/refresh">
    <link rel="preconnect" href="${remote}"><iframe src="${base}/frame"></iframe>
    <img src="${remote}"><style>body{background:url("${base}/css")}</style>
    <a target="_top" href="${base}/navigate">Leave</a>
    <form action="${base}/review/submit" method="post"><button>Submit</button></form>
    <output>checking</output><script>
    (async () => {
      const probes = [
        () => parent.document, () => top.location.href = "${base}/top",
        () => localStorage.draft, () => indexedDB.open("review"),
        () => new RTCPeerConnection(), () => open("${remote}"),
        () => fetch("${base}/review/raw", {credentials:"include"}),
        () => fetch("${base}/review/submit",{method:"POST",credentials:"include",headers:{"X-Intent":"feedback"}}),
        () => fetch("${remote}", {mode:"no-cors"}), () => fetch("file:///private/missing")
      ];
      const results = await Promise.allSettled(probes.map(async probe => probe()));
      document.querySelector("output").textContent =
        results.every(r => r.status === "rejected") && !document.cookie ? "blocked" : "unexpected access";
    })()
    </script>`;
  await page.goto(base + "/review/");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("output")).toHaveText("blocked");
  await frame.getByText("Leave").click();
  await frame.getByText("Submit").click();
  await expect(frame.locator("iframe")).toHaveCount(0);
  expect(page.url()).toBe(base + "/review/");
  expect(context.pages()).toHaveLength(1);
  expect(submitted).toBe(0);
  expect(requests.filter((path) => path !== "/favicon.ico")).toEqual([
    "/review/",
    "/review/app.js",
    "/review/raw",
  ]);
});

test("raw URL requires a grant and downloads active bytes without executing them", async ({
  request,
  page,
}) => {
  artifact = '<script>location.href="/executed"</script>';
  expect((await request.get(base + "/review/raw")).status()).toBe(401);
  expect((await request.post(base + "/review/submit")).status()).toBe(401);
  await page.goto(base + "/review/");
  const raw = await page.request.get(base + "/review/raw");
  expect(raw.headers()["content-security-policy"]).toContain("sandbox");
  expect(raw.headers()["x-content-type-options"]).toEqual("nosniff");
  expect(raw.headers()["content-type"]).toEqual("application/octet-stream");
  expect(await raw.text()).toEqual(artifact);
  const download = page.waitForEvent("download");
  await page.evaluate(() => {
    location.href = "./raw";
  });
  expect((await download).suggestedFilename()).toEqual("artifact.bin");
  expect(requests).not.toContain("/executed");
  expect(
    (
      await page.request.post(base + "/review/submit", {
        headers: { origin: "null", "x-intent": "feedback" },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post(base + "/review/submit", {
        headers: { origin: base, "x-intent": "feedback" },
      })
    ).status(),
  ).toBe(204);
  expect(submitted).toBe(1);
});

test("self-contained HTML accepts input and cannot add active markup dynamically", async ({
  page,
}) => {
  artifact = `<label for="q">Find</label><input id="q"><output></output><div></div>
    <script>
      document.getElementById("q").oninput = event => {
        document.querySelector("output").textContent = event.target.value;
        document.querySelector("div").innerHTML =
          '<img src="${base}/leak" onerror="alert(1)"><iframe src="${base}/dynamic"></iframe>';
      };
    </script>`;
  await page.goto(base + "/review/");
  const frame = page.frameLocator("iframe");
  await frame.getByLabel("Find").fill("Madrid");
  await expect(frame.locator("output")).toHaveText("Madrid");
  await expect(frame.locator("img")).toHaveCount(1);
  await expect(frame.locator("iframe, [onerror], [src]")).toHaveCount(0);
  expect(requests).not.toContain("/leak");
  expect(requests).not.toContain("/dynamic");
});

test("shows a fallback for scripts that require unsupported APIs", async ({ page }) => {
  artifact = '<button>Unusable</button><script>localStorage.getItem("state")</script>';
  await page.goto(base + "/review/");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("html")).toHaveText(
    "Interactive preview unavailable. Ask for a still or recording.",
  );
  await expect(frame.locator("button")).toHaveCount(0);
});

test("modules drive SVG, native select, pointer events and live display changes", async ({
  page,
}) => {
  artifact = await packageInteractiveDirectory("tests/isolation/export");
  await page.goto(base + "/review/");
  const frame = page.frameLocator("iframe");
  const avatar = frame.getByRole("button", { name: "Avatar" });
  await expect(frame.locator("#status")).toHaveText("editor light false");
  await expect(avatar).toHaveAttribute("data-frame", "ready");
  await expect(avatar.locator("svg")).toHaveAttribute("viewBox", "0 0 40 40");
  await expect(avatar.locator("linearGradient stop").first()).toHaveAttribute(
    "stop-color",
    "coral",
  );
  await expect(avatar.locator("clipPath")).toHaveCount(1);
  await expect(avatar.locator("animate")).toHaveAttribute("attributeName", "r");
  await expect(avatar.locator("use")).toHaveAttribute("href", "#icon.eye");
  await avatar.click();
  await expect(avatar).toHaveAttribute("data-pointer", "mouse");
  await frame.getByLabel("Color").selectOption("blue");
  await expect(avatar.locator("stop").first()).toHaveAttribute("stop-color", "blue");
  await page.getByText("Toggle").click();
  await expect(frame.locator("#status")).toHaveText("profile dark true");
  await expect(frame.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(frame.locator("html")).toHaveAttribute("data-screen", "profile");
  await expect(frame.getByLabel("Color")).toHaveValue("blue");
  await expect(avatar).toHaveAttribute("data-pointer", "mouse");
  await frame.getByLabel("Color").selectOption("coral");
  await expect(avatar.locator("stop").first()).toHaveAttribute("stop-color", "coral");
});

test("SVG cannot embed active content, load external references or animate a link", async ({
  page,
}) => {
  artifact = `<svg width="50" height="50" onload="alert('active')">
    <foreignObject><iframe src="${base}/frame"></iframe></foreignObject>
    <image href="${base}/image" />
    <use href="${base}/icon" xlink:href="${base}/icon" />
    <use href="#safe"><animate attributeName="href" values="${base}/active" dur="1s" /></use>
    <circle id="safe" r="5" onclick="alert(1)" fill="url(${base}/paint)" />
    <set attributeName="onload" to="alert(1)" />
  </svg>`;
  await page.goto(base + "/review/");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("svg")).toBeVisible();
  await expect(
    frame.locator(
      "foreignObject, iframe, image, set, [onload], [onclick], [fill], [attributeName]",
    ),
  ).toHaveCount(0);
  await expect(frame.locator("use[href]")).toHaveCount(1);
  await expect(frame.locator("use[href]")).toHaveAttribute("href", "#safe");
  expect(requests.filter((path) => path !== "/favicon.ico")).toEqual([
    "/review/",
    "/review/app.js",
    "/review/raw",
  ]);
});
