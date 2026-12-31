import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cart, expect, test } from "./fixtures";
import { note, saved } from "./reviewer";

test("host screen and theme changes preserve independent guest edits across comparison and native size", async ({
  home,
  review,
  visit,
}) => {
  const designs = ["List", "Grid"];
  for (const design of designs)
    await writeFile(
      join(home, design + ".html"),
      `<!doctype html>
      <meta name="wedjat-screen" content="home" data-label="Home">
      <meta name="wedjat-screen" content="user" data-label="Profile">
      <meta name="wedjat-theme" content="light dark">
      <style>body{margin:60px 24px}input{font-size:20px}</style>
      <h1>${design}</h1>
      <input aria-label="Name">
      <output></output>
      <script>
        let changes = 0;
        function report(event) {
          const {screen, theme} = window.wedjat;
          const root = document.documentElement.dataset;
          if (root.screen !== screen || root.theme !== theme) throw Error("Inconsistent attributes");
          if (event) {
            if (!(event instanceof window.CustomEvent) || event.detail.screen !== screen ||
              event.detail.theme !== theme) throw Error("Inconsistent event");
            changes++;
          }
          document.querySelector("output").textContent = [screen, theme, changes].join(" ");
        }
        report();
        window.addEventListener("wedjatchange", report);
      </script>`,
    );
  await review.publish({
    ...cart,
    kind: "concept",
    variants: designs.map((title) => ({ id: title, title, artifacts: [title + ".html"] })),
    suggestion: { choices: ["Grid"], reason: "Shows more items at once." },
  });
  const page = await visit(review, undefined, {
    viewport: { width: 1440, height: 900 },
    hasTouch: true,
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const screen = page.getByRole("combobox", { name: "Prototype screen" });
  const list = page.frameLocator('iframe[title="List"]');
  const grid = page.frameLocator('iframe[title="Grid"]');
  await expect(screen).toHaveValue("home");
  await expect(button("Dark prototype")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).not.toHaveClass(/dark/);
  for (const frame of [list, grid]) await expect(frame.locator("output")).toHaveText("home dark 0");
  await button("Try").click();
  const shortcut = screen.locator("option:checked");
  await expect(shortcut).toHaveText("Jump to…");
  await expect(button("Try")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Interact", { exact: true })).toBeHidden();
  await list.getByRole("textbox").fill("Alice");
  await grid.getByRole("textbox").fill("Bob");
  await screen.selectOption({ label: "Profile" });
  await expect(shortcut).toHaveText("Jump to…");
  for (const frame of [list, grid]) await expect(frame.locator("output")).toHaveText("user dark 1");
  await button("Light prototype").click();
  for (const frame of [list, grid])
    await expect(frame.locator("output")).toHaveText("user light 2");
  await button("Dark mode").click();
  await expect(page.locator("body")).toHaveClass(/dark/);
  await expect(button("Light prototype")).toHaveAttribute("aria-pressed", "true");
  await note(page).fill("Compare the profile screens");
  await saved(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(screen).toBeInViewport({ ratio: 1 });
  await expect(button("Dark prototype")).toBeInViewport({ ratio: 1 });
  const variant = page.getByRole("combobox", { name: "Variant", exact: true });
  await variant.selectOption("Grid");
  await expect(variant.locator("option:checked")).toHaveText("Grid · Suggested");
  await expect(page.getByRole("group", { name: "Grid" })).toHaveAccessibleDescription("Suggested");
  await expect(button("Grid")).toBeInViewport({ ratio: 1 });
  await expect(button("Grid")).toHaveAttribute("aria-pressed", "false");
  await button("Expand Grid").tap();
  await expect(button("Try")).toHaveAttribute("aria-pressed", "true");
  await expect(shortcut).toHaveText("Jump to…");
  await button("Actual size (100%)").tap();
  const native = page.locator('iframe[title="Grid"]');
  await expect.poll(async () => Math.round((await native.boundingBox())!.width)).toBe(390);
  await screen.selectOption("home");
  await expect(grid.locator("output")).toHaveText("home light 3");
  await button("Dark prototype").tap();
  await expect(grid.locator("output")).toHaveText("home dark 4");
  await expect(button("Actual size (100%)")).toHaveAttribute("aria-pressed", "true");
  await expect(grid.getByRole("textbox")).toHaveValue("Bob");
  await button("Previous variant").tap();
  await expect(list.locator("output")).toHaveText("home dark 4");
  await expect(list.getByRole("textbox")).toHaveValue("Alice");
  await button("Close viewer").tap();
  await expect(button("Try")).toHaveAttribute("aria-pressed", "true");
  await expect(shortcut).toHaveText("Jump to…");
  await button("Comment").tap();
  await expect(screen).toHaveValue("home");
  await expect(note(page)).toHaveValue("Compare the profile screens");
});

test("the carousel offers only the current variant's states while side-by-side previews share them", async ({
  home,
  review,
  visit,
}) => {
  const designs = [
    { id: "parts", title: "Parts first", state: "Lock" },
    { id: "looks", title: "Looks first", state: "Customize" },
  ];
  for (const { id, state } of designs)
    await writeFile(
      join(home, id + ".html"),
      `<!doctype html>
      <meta name="wedjat-screen" content="default" data-label="Default">
      <meta name="wedjat-screen" content="${state.toLowerCase()}" data-label="${state}">
      <output></output>
      <script>
        function render() { document.querySelector("output").textContent = window.wedjat.screen; }
        render();
        window.addEventListener("wedjatchange", render);
      </script>`,
    );
  await review.publish({
    ...cart,
    kind: "concept",
    variants: designs.map(({ id, title }) => ({ id, title, artifacts: [id + ".html"] })),
  });
  const page = await visit(review, undefined, {
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
  });
  const screen = page.getByRole("combobox", { name: "Prototype screen" });
  const states = screen.locator("option:enabled");
  const parts = page.frameLocator('iframe[title="Parts first"]').locator("output");
  const looks = page.frameLocator('iframe[title="Looks first"]').locator("output");
  await expect(states).toHaveText(["Default", "Lock", "Customize"]);
  await screen.selectOption("lock");
  await expect(parts).toHaveText("lock");
  await expect(looks).toHaveText("default");
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(states).toHaveText(["Default", "Lock"]);
  await expect(screen).toHaveValue("lock");
  const variant = page.getByRole("combobox", { name: "Variant", exact: true });
  await variant.selectOption("looks");
  await expect(states).toHaveText(["Default", "Customize"]);
  await expect(screen).toHaveValue("default");
  await screen.selectOption("customize");
  await expect(looks).toHaveText("customize");
  await variant.selectOption("parts");
  await expect(states).toHaveText(["Default", "Lock"]);
  await expect(screen).toHaveValue("lock");
  await expect(parts).toHaveText("lock");
});
