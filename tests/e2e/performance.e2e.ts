import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "./fixtures";
import { note, saved } from "./reviewer";

// This opt-in sample records observations without introducing timing gates in CI.
if (process.env.WEDJAT_MEASURE === "1")
  test("record comparison scroll and note latency", async ({ browser, create, visit, home }) => {
    const review = await create("Boarding passes");
    const files = ["trip", "ticket"];
    for (const name of files)
      await copyFile("examples/assets/" + name + ".png", join(home, name + ".png"));
    await review.publish({
      id: "departure-phone",
      kind: "concept",
      title: "Sharing from a booking",
      section: "Departure",
      scope: { width: 375, height: 500, locale: "en", state: "Two tickets" },
      question: "Which label better describes sending one companion their ticket?",
      variants: files.map((id, i) => ({
        id,
        title: i ? "Ticket first" : "Trip first",
        artifacts: [id + ".png"],
      })),
    });
    const page = await visit(review, review.url, {
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      colorScheme: "dark",
      reducedMotion: "no-preference",
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const images = page.getByRole("button", { name: /Open image/ });
    await expect(images).toHaveCount(2);
    for (const image of await images.all())
      await expect(image).toHaveJSProperty("naturalWidth", 750);
    const samples = await page.evaluateHandle(() => {
      const scroll: number[] = [],
        input: number[] = [],
        eventTiming: number[] = [];
      document
        .querySelector(".media-track")!
        .addEventListener("scroll", () => scroll.push(performance.now()));
      document.querySelector("textarea")!.addEventListener("input", () => {
        const start = performance.now();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => input.push(performance.now() - start)),
        );
      });
      const eventTimingOptions = { type: "event", durationThreshold: 16 };
      new PerformanceObserver((data) => {
        for (const entry of data.getEntries())
          if (entry.name === "input") eventTiming.push(entry.duration);
      }).observe(eventTimingOptions);
      return { scroll, input, eventTiming };
    });
    await page.getByRole("combobox", { name: "Variant" }).selectOption("ticket");
    await expect(button("Ticket first")).toBeInViewport({ ratio: 1 });
    await button("Ticket first").tap();
    await saved(page);
    await note(page).tap();
    const text = "Keep the more specific label.";
    await page.keyboard.type(text, { delay: 58 });
    await saved(page);
    const data = await samples.jsonValue();
    const intervals = data.scroll.slice(1).map((next, i) => next - data.scroll[i]);
    expect(data.input).toHaveLength(text.length);
    const summarize = (samples: number[]) => {
      const sorted = samples.toSorted((a, b) => a - b);
      const at = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]?.toFixed(1);
      return { count: samples.length, median: at(0.5), p95: at(0.95), max: at(1) };
    };
    console.log(
      JSON.stringify({
        chromium: browser.version(),
        scrollIntervals: summarize(intervals),
        inputToSecondFrame: summarize(data.input),
        inputEventTiming: summarize(data.eventTiming),
      }),
    );
  });
