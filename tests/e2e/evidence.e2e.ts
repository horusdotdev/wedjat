import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, payment, test } from "./fixtures";
import { clickPreviewButton, note, queue, saved, select, send } from "./reviewer";

test("storyboard and draft survive keyboard navigation, zoom, rotation and viewport changes", async ({
  review,
  visit,
}) => {
  await review.publish({
    ...cart,
    variants: [
      { id: "frames", title: "Storyboard", artifacts: ["before.png", "after.png"] },
      { id: "single", title: "Alternative", artifacts: ["after.png"] },
    ],
  });
  const page = await visit(review, review.url, {
    viewport: { width: 360, height: 800 },
    reducedMotion: "reduce",
    colorScheme: "dark",
    hasTouch: true,
  });
  await note(page).fill("Retain frame two");
  await saved(page);
  for (const [width, height] of [
    [360, 800],
    [375, 420],
    [844, 390],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(note(page)).toHaveValue("Retain frame two");
    await expect(
      page.locator("main header").getByText(cart.question!, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Review options" }).click();
    const options = page.getByRole("dialog", { name: "Review options" });
    await expect(options.getByText("390 × 844 · dark · r1")).toBeInViewport();
    await options.getByRole("button", { name: "Close", exact: true }).click();
    await expect(options).toBeHidden();
    await expect(page.getByRole("button", { name: /Send feedback/ })).toBeInViewport();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
  }
  await page.getByRole("button", { name: /Next frame/ }).click();
  const expand = page.getByRole("button", { name: "Expand Storyboard" });
  await expand.focus();
  await page.keyboard.press("Enter");
  const viewer = page.getByRole("dialog", { name: /Preview/ });
  await expect(viewer.getByRole("img", { name: /Frame 2/ })).toBeVisible();
  await page.keyboard.press("=");
  await expect(viewer.getByRole("button", { name: "Fit to window" })).toHaveText("150%");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("r");
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("combobox")).toHaveValue("single");
  await page.keyboard.press("ArrowLeft");
  await expect(viewer.getByRole("img", { name: /Frame 2/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  await expect(note(page)).toHaveValue("Retain frame two");
});

test("sandboxed prototype retains its state during edits and cannot see the parent", async ({
  review,
  visit,
  home,
}) => {
  await writeFile(
    join(home, "checkout.html"),
    `<!doctype html><button>Pay</button>
    <output>Waiting</output><script>
    document.querySelector('button').onclick = () => {
      let isolated = false
      try { void parent.document.title } catch { isolated = true }
      document.querySelector('output').textContent = isolated ? 'Paid privately' : 'Parent accessible'
    }
    </script>`,
  );
  await review.publish({
    ...cart,
    variants: [{ id: "flow", title: "Flow", artifacts: ["checkout.html"] }],
  });
  const page = await visit(review);
  const frame = page.frameLocator("iframe");
  await page.getByRole("button", { name: "Try", exact: true }).click();
  await clickPreviewButton(frame.getByRole("button", { name: "Pay" }));
  await expect(frame.getByText("Paid privately")).toBeVisible();
  await note(page).fill("Payment flow complete");
  await saved(page);
  await expect(frame.getByText("Paid privately")).toBeVisible();
  expect((await review.read()).submissions).toEqual([]);
});

test("play a recording created by Chromium through the forwarded route", async ({
  review,
  visit,
  page,
  home,
}) => {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const draw = canvas.getContext("2d")!;
    const stream = canvas.captureStream(12);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8" });
    const chunk = new Promise<Blob>((resolve) => {
      recorder.ondataavailable = (event) => resolve(event.data);
    });
    recorder.start();
    for (let frame = 0; frame < 12; frame++) {
      draw.fillStyle = "#50b395";
      draw.fillRect(0, 80, 25 * (frame + 1), 80);
      await new Promise((resolve) => setTimeout(resolve, 85));
    }
    recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
    return Array.from(new Uint8Array(await (await chunk).arrayBuffer()));
  });
  await writeFile(join(home, "progress.webm"), Buffer.from(bytes));
  await review.publish({
    ...cart,
    variants: [{ id: "recording", title: "Progress", artifacts: ["progress.webm"] }],
  });
  const reviewer = await visit(review);
  const video = reviewer.locator("video");
  await expect(video).toHaveJSProperty("videoWidth", 320);
  await video.evaluate((video) => (video as HTMLVideoElement).play());
  await expect
    .poll(() => video.evaluate((video) => (video as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0);
});

test("combine directions, compare a flow and request variants without clearing choices", async ({
  review,
  visit,
}) => {
  const variants = [
    { id: "01", title: "Direction 01", artifacts: ["before.png"] },
    { id: "02", title: "Direction 02", artifacts: ["after.png"] },
    { id: "03", title: "Direction 03", artifacts: ["before.png", "after.png"] },
    { id: "04", title: "Direction 04", artifacts: [], status: "pending" as const },
    { id: "05", title: "Direction 05", artifacts: [], status: "failed" as const },
  ];
  await review.publish([cart, payment].map((item) => ({ ...item, kind: "concept", variants })));
  const page = await visit(review, undefined, { viewport: { width: 1100, height: 780 } });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const variant = page.getByRole("combobox", { name: "Variant" });
  await variant.selectOption("03");
  await button("Expand Direction 03").click();
  await variant.selectOption("01");
  await expect(page.getByRole("img", { name: "Direction 01" })).toBeVisible();
  await variant.selectOption("02");
  await expect(page.getByRole("img", { name: "Direction 02" })).toBeVisible();
  await variant.selectOption("04");
  await expect(page.getByText("Preview pending")).toBeVisible();
  await variant.selectOption("05");
  await expect(page.getByText("Preview failed")).toBeVisible();
  await button("Close viewer").click();
  await button("Review options").click();
  await button("Combine designs").click();
  for (const name of ["Direction 01", "Direction 02"])
    await page.getByRole("checkbox", { name }).check();
  await button("Choose 2").click();
  await saved(page);
  await button("Request variants").click();
  await page.getByRole("combobox", { name: /Based on/ }).selectOption("02");
  await page.getByPlaceholder("Optional instructions").fill("Try a compact layout");
  await button("Add request").click();
  await saved(page);
  await button("Review options").click();
  await button("Compare whole flow").click();
  const row = page
    .getByRole("dialog", { name: "Compare flow" })
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Direction 03" }) });
  await row.getByRole("button", { name: /Choose across flow/ }).click();
  await button("Choose for 1").click();
  await expect(page.getByRole("button", { name: "Send feedback · 2" })).toBeEnabled();
  await send(page, 2);
  const entries = (await review.read()).submissions[0].entries;
  expect(entries.find((e) => e.itemId === cart.id)).toMatchObject({
    decision: "choose",
    choices: ["01", "02"],
    requestId: expect.any(String),
    request: { variantId: "02", count: 2, text: "Try a compact layout" },
  });
  expect(entries.find((e) => e.itemId === payment.id)?.choices).toEqual(["03"]);
});

const issue = {
  ...cart,
  kind: "finding" as const,
  variants: [cart.variants[0]],
  finding: {
    severity: "high" as const,
    heuristic: "Visibility",
    evidence: "The button omits the total.",
    recommendation: "Show the amount.",
    verify: "Add two teas and compare the total.",
    focus: { x: 0.05, y: 0.87, width: 0.9, height: 0.08 },
  },
};
const fix = { ...payment, kind: "change" as const, sourceId: cart.id };

test("a finding and linked fix have one queue row and one decision on the change", async ({
  review,
  visit,
}) => {
  await review.publish([issue, fix]);
  const page = await visit(review, undefined, { viewport: { width: 1440, height: 900 } });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(cart.title);
  await expect(page.locator(".finding-summary")).toContainText(issue.finding.evidence);
  await expect(page.locator(".finding-summary")).toContainText(issue.finding.recommendation);
  await expect(page.locator(".finding-focus")).toHaveCount(1);
  await expect(page.locator(".finding-focus")).toBeInViewport();
  await page.getByRole("button", { name: /high · Evidence/ }).click();
  await expect(page.getByRole("dialog")).toContainText(issue.finding.verify);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reject fix", exact: true }).click();
  await note(page).fill("The total is still too small");
  await saved(page);
  await send(page, 1);
  const entries = (await review.read()).submissions[0].entries;
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    itemId: payment.id,
    decision: "discard",
    note: "The total is still too small",
  });
  await queue(page).getByRole("button", { name: "Done 1", exact: true }).click();
  await select(page, cart.title);
  await expect(page.getByRole("button", { name: "Fix rejected", exact: true })).toBeVisible();
});

test("on a phone the problem stays visible and a later fix preserves the submitted triage", async ({
  review,
  visit,
}) => {
  await review.publish(issue);
  const page = await visit(review, undefined, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    colorScheme: "dark",
  });
  await expect(page.locator(".finding-summary")).toBeInViewport();
  await expect(page.locator(".finding-focus")).toBeInViewport();
  await page.getByRole("button", { name: "Address issue", exact: true }).click();
  await saved(page);
  await send(page, 1);
  await review.publish(fix);
  const approve = page.getByRole("button", { name: "Approve fix", exact: true });
  await expect(approve).toBeInViewport();
  await expect(page.locator(".finding-summary")).toContainText(issue.finding.evidence);
  await expect(page.getByRole("button", { name: "Dismiss", exact: true })).toHaveCount(0);
  await approve.click();
  await saved(page);
  await send(page, 1);
  const submissions = (await review.read()).submissions;
  expect(submissions.map((s) => s.entries.map((e) => [e.itemId, e.decision]))).toEqual([
    [[cart.id, "approve"]],
    [[payment.id, "approve"]],
  ]);
  await page.getByRole("button", { name: "Review queue" }).click();
  await expect(queue(page).getByRole("button", { name: "Done 1", exact: true })).toBeVisible();
});

test("viewing a suggestion and its frames leaves the draft unchanged until Choose", async ({
  review,
  visit,
}) => {
  const variants = Array.from({ length: 24 }, (_, i) => ({
    id: "v" + (i + 1),
    title: "Checkout summary and promotional code — V" + (i + 1) + " details",
    artifacts: i === 21 ? ["before.png", "after.png", "before.png"] : ["before.png"],
  }));
  await review.publish({
    ...cart,
    kind: "concept",
    variants,
    suggestion: { choices: ["v22"], reason: "Keeps savings visible." },
  });
  const page = await visit(review, undefined, {
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "no-preference",
  });
  const title = variants[21].title;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const picker = page.getByRole("button", { name: /^Browse variants/ });
  const sendButton = page.getByRole("button", { name: /^Send feedback/ });
  await page.getByRole("button", { name: /^Suggested ·/ }).tap();
  await button("View " + title).tap();
  await expect(picker).toContainText("22 / 24");
  await expect(picker).toContainText("V22 details");
  await expect(button("Expand " + title)).toBeInViewport({ ratio: 1 });
  await expect(sendButton).toBeDisabled();
  await button("Expand " + title).tap();
  await button("Next frame · " + title).tap();
  await expect(picker).toContainText("Variant 22 of 24");
  const frame = page.getByText("Frame 2 of 3", { exact: true });
  await expect(frame).toBeInViewport({ ratio: 1 });
  await expect(button(title)).toContainText("Suggested");
  await expect(button(title)).toContainText("Choose");
  await expect(button(title)).toHaveAttribute("aria-pressed", "false");
  await button("Close viewer").tap();
  await expect(sendButton).toBeDisabled();
  await button("Expand " + title).tap();
  await button(title).tap();
  await expect(button(title)).toContainText("Chosen");
  await expect(button(title)).toContainText("Suggested");
  await button("Close viewer").tap();
  await expect(picker).toContainText("22 / 24");
  await expect(frame).toBeInViewport({ ratio: 1 });
  await expect(button(title)).toHaveAttribute("aria-pressed", "true");
  await expect(button(title)).toContainText("Chosen");
  await saved(page);
  await send(page, 1);
  expect((await review.read()).submissions[0].entries[0].choices).toEqual(["v22"]);
});
