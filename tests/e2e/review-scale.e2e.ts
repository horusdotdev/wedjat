import { expect, proposal, test } from "./fixtures";
import { note, queue } from "./reviewer";

test("jumping to a distant suggestion keeps the other draft and sends no implicit vote", async ({
  review,
  visit,
}) => {
  const first = proposal("start", "Trip summary");
  const { items } = await review.publish(first);
  const variants = items[0].variants;
  const cards = Array.from({ length: 318 }, (_, i) => ({
    ...proposal("card-" + i, "Travel card " + i),
    section: "Route " + Math.floor(i / 40),
    variants,
  }));
  await review.publish(cards);
  await review.publish({
    ...proposal("end", "Ticket delivery"),
    kind: "concept",
    section: "Tickets",
    suggestion: { choices: ["v22"], reason: "Shows the passenger before payment." },
    variants: Array.from({ length: 24 }, (_, i) => ({
      id: "v" + (i + 1),
      title: "Option " + (i + 1),
      artifacts: variants[i % variants.length].artifacts,
    })),
  });
  const page = await visit(review, undefined, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Approve").tap();
  await button("Review queue").tap();
  await queue(page).getByRole("searchbox").fill("Ticket delivery");
  await queue(page)
    .getByRole("button", { name: /Ticket delivery/ })
    .tap();
  const browse = page.getByRole("button", { name: /^Browse variants/ });
  await browse.tap();
  const variantsDialog = page.getByRole("dialog", { name: "Browse variants" });
  await variantsDialog.getByRole("searchbox", { name: "Search variants" }).fill("Option 19");
  await variantsDialog.getByRole("button", { name: /Option 19/ }).tap();
  await expect(browse).toHaveAccessibleName(/Variant 19 of 24/);
  await expect(button("Option 19")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /Suggested.*Option 22/ }).tap();
  await button("View Option 22").tap();
  await expect(button("Option 22")).toBeInViewport();
  await expect(button("Send feedback · 1")).toBeEnabled();

  await page.setViewportSize({ width: 1366, height: 768 });
  const selected = queue(page).getByRole("button", { name: /Ticket delivery/ });
  await expect(selected).toBeInViewport({ ratio: 0.95 });
  await expect(queue(page).getByRole("searchbox")).toHaveValue("");
  await note(page).fill("Leave the choice open.");
  await note(page).press("Control+Enter");
  await expect(selected).toContainText("Sent");
  const { submissions } = await review.read();
  expect(submissions).toHaveLength(1);
  const entries = submissions[0].entries;
  expect(entries).toHaveLength(2);
  expect(entries.find((entry) => entry.itemId === "start")?.decision).toBe("approve");
  const end = entries.find((entry) => entry.itemId === "end");
  expect(end?.note).toBe("Leave the choice open.");
  expect(end?.decision).toBeUndefined();
  expect(end?.choices).toBeUndefined();
});
