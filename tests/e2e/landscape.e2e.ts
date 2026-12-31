import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { cart, expect, payment, test } from "./fixtures";
import { clickPreviewButton, note, saved } from "./reviewer";

const ticketHtml = `<!doctype html>
<meta name="wedjat-theme" content="light dark">
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font: 18px system-ui; background: #f5f6fa; color: #192342; }
  h1 { font-size: 26px; margin: 14px 0; }
  section { padding: 18px; background: #fff; border-radius: 20px; margin-bottom: 20px; }
  button { width: 100%; padding: 15px; border: 0; border-radius: 12px; background: #324991; color: #fff; font: 700 18px system-ui; cursor: pointer; }
</style>
<p>Demo · Rail Pass</p>
<h1>Share a ticket</h1>
<section>
  <b>Seville → Madrid</b>
  <p>Fri 14 May · 09:20</p>
  <p>Mira Lane · Seat 8A</p>
</section>
<button type="button">Preview ticket</button>
<script>
  const button = document.querySelector("button");
  const heading = document.querySelector("h1");
  button.addEventListener("click", () => {
    const previewing = button.textContent === "Preview ticket";
    button.textContent = previewing ? "Mira only · Seat 8A" : "Preview ticket";
    heading.textContent = previewing ? "Ticket preview" : "Share a ticket";
  });
</script>`;

const longNote = "Keep only the companion's seat and departure visible. ".repeat(30).trimEnd();

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

async function roundBox(locator: Locator) {
  const box = (await locator.boundingBox())!;
  expect(box).not.toBeNull();
  return {
    x: Math.round(box.x),
    y: Math.round(box.y),
    width: Math.round(box.width),
    height: Math.round(box.height),
  };
}

test("short wide landscape places actions beside preview without resizing on mode or notes", async ({
  home,
  review,
  visit,
}) => {
  await writeFile(join(home, "ticket.html"), ticketHtml);
  await review.publish([
    {
      id: "ticket",
      title: "Sharing a companion’s ticket",
      section: "Tickets",
      kind: "proposal",
      question:
        "When you share a ticket with someone travelling on the same booking, is it clear that only their seat and departure details will be visible, and that your own ticket and payment details will stay private?",
      scope: { width: 375, height: 500 },
      variants: [{ id: "one", title: "One ticket", artifacts: ["ticket.html"] }],
    },
    payment,
  ]);

  const page = await visit(review, review.url, {
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const stage = page.locator(".stage");
  const plane = page.locator(".media-plane");
  const head = page.locator("main header");
  const composer = page.locator(".composer");
  const approve = button("Approve");
  const discard = button("Discard");
  const tryMode = button("Try");
  const commentMode = button("Comment");
  const expand = button("Expand One ticket");
  const sendButton = page.getByRole("button", { name: /^Send feedback/ });
  const chooseSend = button("Choose feedback to send");
  const frame = page.frameLocator('iframe[title="One ticket"]');

  await expect(frame.getByRole("heading", { name: "Share a ticket" })).toBeVisible();
  await settle(page);

  for (const control of [
    plane,
    expand,
    commentMode,
    tryMode,
    approve,
    discard,
    note(page),
    sendButton,
    chooseSend,
  ]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }

  // Stage sits beside the action panel and uses the full short height without vertical scrolling.
  const stageBox = (await stage.boundingBox())!;
  const headBox = (await head.boundingBox())!;
  const approveBox = (await approve.boundingBox())!;
  const composerBox = (await composer.boundingBox())!;
  expect(stageBox.height).toBeGreaterThanOrEqual(388);
  expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(headBox.x + 1);
  expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(approveBox.x + 1);
  expect(stageBox.x + stageBox.width).toBeLessThanOrEqual(composerBox.x + 1);

  const overflow = await page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>(".media-strip");
    return {
      docX: document.documentElement.scrollWidth > innerWidth,
      stripY: strip ? strip.scrollHeight > strip.clientHeight + 1 : true,
    };
  });
  expect(overflow).toEqual({ docX: false, stripY: false });

  const initialPlane = await roundBox(plane);
  const initialSend = await roundBox(sendButton);

  // Switching to Try and interacting with the preview keeps its geometry fixed.
  await tryMode.click();
  await expect(tryMode).toHaveAttribute("aria-pressed", "true");
  await settle(page);
  expect(await roundBox(plane)).toEqual(initialPlane);

  await clickPreviewButton(frame.getByRole("button", { name: "Preview ticket" }));
  await expect(frame.getByRole("heading", { name: "Ticket preview" })).toBeVisible();

  await approve.click();
  const approved = button("Approved");
  await expect(approved).toHaveAttribute("aria-pressed", "true");
  await expect(approved).toBeInViewport({ ratio: 1 });
  await expect(plane).toBeInViewport({ ratio: 1 });
  await expect(frame.getByRole("heading", { name: "Ticket preview" })).toBeVisible();
  await saved(page);
  expect(await roundBox(plane)).toEqual(initialPlane);

  // Typing a long note leaves preview and Send fixed and never covers the decision pill.
  const field = note(page);
  await field.focus();
  await page.keyboard.insertText(longNote);
  await saved(page);
  await settle(page);
  expect(await roundBox(plane)).toEqual(initialPlane);
  expect(await roundBox(sendButton)).toEqual(initialSend);

  const noteBox = (await page.locator(".note").boundingBox())!;
  const approvedBox = (await approved.boundingBox())!;
  expect(approvedBox.y + approvedBox.height).toBeLessThanOrEqual(noteBox.y + 1);
  const hitApproved = await page.evaluate(
    ({ x, y }) => {
      const target = document.elementFromPoint(x, y);
      return target?.closest("button")?.textContent?.trim() ?? "";
    },
    { x: approvedBox.x + approvedBox.width / 2, y: approvedBox.y + approvedBox.height / 2 },
  );
  expect(hitApproved).toBe("Approved");

  // Use the chevron to review the draft and send it.
  await chooseSend.click();
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Approved");
  await expect(sheet).toContainText("Keep only the companion's seat");
  await sheet.getByRole("button", { name: "Send 1 change" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Sent 1 ·" })).toBeVisible();

  const [delivery] = (await review.read()).submissions;
  expect(delivery.entries).toMatchObject([
    { itemId: "ticket", decision: "approve", note: longNote },
  ]);
});

test("landscape retains horizontal comparison and preserves portrait and desktop layouts", async ({
  review,
  visit,
}) => {
  const designs = ["List", "Compact", "Minimal"];
  await review.publish([
    {
      ...cart,
      kind: "concept",
      suggestion: { choices: ["design1"], reason: "Keeps the total in view." },
      variants: designs.map((title, i) => ({
        id: "design" + i,
        title,
        artifacts: [i === 0 ? "before.png" : "after.png"],
      })),
    },
    payment,
  ]);

  const page = await visit(review, review.url, {
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const stage = page.locator(".stage");
  const head = page.locator("main header");
  const composer = page.locator(".composer");
  const strip = page.getByRole("group", { name: "Compare previews" });

  await expect(button("List")).toBeInViewport({ ratio: 1 });
  await expect(strip).toHaveAttribute("data-scrollable", "true");
  await expect(strip).toHaveCSS("scroll-snap-type", /x mandatory/);

  // Swipe horizontally to the third variant while actions remain beside the stage.
  await strip.evaluate((node) => node.scrollTo({ left: node.scrollWidth, behavior: "instant" }));
  await expect(page.getByRole("combobox", { name: "Variant" })).toHaveValue("design2");
  await expect(button("Minimal")).toBeInViewport({ ratio: 1 });
  await button("Minimal").tap();
  await expect(button("Minimal")).toHaveAttribute("aria-pressed", "true");
  await saved(page);

  await note(page).fill("Landscape draft");
  await saved(page);

  // Compact landscape phone (667x375) stays two-column with reachable controls and no x-overflow.
  await page.setViewportSize({ width: 667, height: 375 });
  await settle(page);
  expect((await stage.boundingBox())!.x + (await stage.boundingBox())!.width).toBeLessThanOrEqual(
    (await head.boundingBox())!.x + 1,
  );
  await expect(note(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Send feedback · 1" })).toBeInViewport({
    ratio: 1,
  });
  await expect(button("Choose feedback to send")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // Portrait phone (390x844) preserves stacked vertical layout.
  await page.setViewportSize({ width: 390, height: 844 });
  await settle(page);
  const portraitHead = (await head.boundingBox())!;
  const portraitStage = (await stage.boundingBox())!;
  const portraitComposer = (await composer.boundingBox())!;
  expect(portraitHead.y + portraitHead.height).toBeLessThanOrEqual(portraitStage.y + 1);
  expect(portraitStage.y + portraitStage.height).toBeLessThanOrEqual(portraitComposer.y + 1);
  await expect(page.locator(".sidebar")).toBeHidden();
  await expect(note(page)).toHaveValue("Landscape draft");

  // Normal desktop (1280x720) preserves sidebar + stacked workspace layout.
  await page.setViewportSize({ width: 1280, height: 720 });
  await settle(page);
  await expect(page.locator(".sidebar")).toBeVisible();
  const desktopSidebar = (await page.locator(".sidebar").boundingBox())!;
  const desktopHead = (await head.boundingBox())!;
  const desktopStage = (await stage.boundingBox())!;
  const desktopComposer = (await composer.boundingBox())!;
  expect(desktopSidebar.x + desktopSidebar.width).toBeLessThanOrEqual(desktopHead.x + 1);
  expect(desktopHead.y + desktopHead.height).toBeLessThanOrEqual(desktopStage.y + 1);
  expect(desktopStage.y + desktopStage.height).toBeLessThanOrEqual(desktopComposer.y + 1);
  await expect(note(page)).toHaveValue("Landscape draft");
});
