import { test as base, expect, type BrowserContextOptions, type Page } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProducer, type Producer } from "./producer";
import type { LocalItem } from "../../src/runtime/api";

export { expect };

export function proposal(id: string, title: string): LocalItem {
  return {
    id,
    title,
    section: "Checkout",
    kind: "proposal",
    question: "Is the total clear before payment?",
    scope: { theme: "dark", width: 390, height: 844 },
    variants: [
      { id: "old", title: "Before", role: "before", artifacts: ["before.png"] },
      { id: "new", title: "After", role: "after", artifacts: ["after.png"] },
    ],
  };
}

export const cart = proposal("cart", "Cart total");
export const payment = proposal("payment", "Payment details");

// Small matched stills, created without a system font or image tool dependency.
async function stills(page: Page, home: string) {
  for (const stage of ["before", "after"]) {
    const data = await page.evaluate((stage) => {
      const canvas = document.createElement("canvas");
      canvas.width = 390;
      canvas.height = 844;
      const draw = canvas.getContext("2d")!;
      draw.fillStyle = "#172535";
      draw.fillRect(0, 0, 390, 844);
      draw.font = "26px sans-serif";
      draw.fillStyle = "#ffffff";
      draw.fillText("Order summary", 20, 70);
      draw.font = "18px sans-serif";
      draw.fillText("2 × Tea", 20, 160);
      draw.fillText("€6.00", 308, 160);
      draw.fillStyle = "#96e4c4";
      draw.fillRect(20, 740, 350, 60);
      draw.fillStyle = "#172535";
      draw.fillText(stage === "after" ? "Pay €6.00" : "Pay", 150, 778);
      return canvas.toDataURL().split(",")[1];
    }, stage);
    await writeFile(join(home, stage + ".png"), Buffer.from(data, "base64"));
  }
}

type Observer = (
  producer: Producer,
  invitation?: string,
  options?: BrowserContextOptions,
) => Promise<Page>;
type Fixtures = {
  home: string;
  create: (title: string) => Promise<Producer>;
  review: Producer;
  visit: Observer;
};

export const test = base.extend<Fixtures>({
  home: async ({ page }, use) => {
    const home = await mkdtemp(join(tmpdir(), "wedjat-e2e-"));
    try {
      await stills(page, home);
      await use(home);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
  create: async ({ home }, use) => {
    const producers: Producer[] = [];
    try {
      await use(async (title) => {
        const producer = await createProducer(home, title);
        producers.push(producer);
        return producer;
      });
    } finally {
      await Promise.all(producers.map((producer) => producer.dispose()));
    }
  },
  review: async ({ create }, use) => use(await create("Checkout review")),
  visit: async ({ browser }, use) => {
    const pages: Page[] = [];
    let bypassed = false;
    try {
      await use(async (producer, invitation = producer.url, options = {}) => {
        const origin = producer.proxy.origin;
        const url = new URL(invitation);
        if (!url.hash || url.origin !== producer.origin || url.search || origin === url.origin) {
          throw new Error(
            "Expected a private owner link with an invitation fragment and a distinct forwarded origin",
          );
        }
        const page = await browser.newPage({ serviceWorkers: "block", ...options });
        pages.push(page);
        await page.context().route("**/*", (route) => {
          if (new URL(route.request().url()).origin === origin) return route.continue();
          bypassed = true;
          return route.abort();
        });
        // Avoid including an invitation in Playwright navigation titles or errors.
        await page.evaluate((href) => location.replace(href), origin + url.pathname + url.hash);
        await expect.poll(() => page.url() === origin + url.pathname).toBe(true);
        return page;
      });
    } finally {
      await Promise.all(pages.map((page) => page.close()));
      expect(bypassed, "A request bypassed the forwarded reviewer origin").toBe(false);
    }
  },
});
