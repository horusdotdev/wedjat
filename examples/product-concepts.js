// Run from the repository root. The optional producer rehearsal reserves a detail slot.
const review = await wedjat.create({ title: "Demo · Sharing a journey" });
const directions = [
  {
    id: "trip",
    title: "Share trip",
    description: "Start with the itinerary for someone meeting you at the station.",
    artifacts: ["examples/assets/trip.png"],
  },
  {
    id: "ticket",
    title: "Send a ticket",
    description: "Start with one boarding pass for a companion arriving separately.",
    artifacts: ["examples/assets/ticket.png"],
  },
];
const journey = {
  id: "departure-phone",
  kind: "concept",
  section: "Departure",
  title: "Journey summary",
  question: "Which label would you tap to send one ticket?",
  scope: { locale: "en", width: 375, height: 500, state: "Two tickets" },
  variants: directions.map(({ id, title, artifacts }) => ({ id, title, artifacts })),
};

if (process.env.WAIT_FOR_PRODUCER === "1") {
  // Exercise the peer upload alone. Pending slots belong only on detail items.
  journey.variants[1] = { id: "ticket", title: "Send a ticket", status: "pending", artifacts: [] };
  const { items } = await review.publish(journey);
  return { id: review.id, origin: review.origin, revision: items[0].revision };
}

// Render the same walkthrough with a different default in each direction.
// Only the two local HTML files are staged. Published artifacts belong to the review.
const { mkdtemp, readFile, rm, writeFile } = await import("node:fs/promises");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const template = await readFile("examples/assets/walkthrough.html", "utf8");
const directory = await mkdtemp(join(tmpdir(), "wedjat-sharing-"));
try {
  const previews = [];
  for (const { id, title, description } of directions) {
    const path = join(directory, id + ".html");
    await writeFile(path, template.replace('data-start="trip"', 'data-start="' + id + '"'));
    previews.push({ id, title, description, artifacts: [path] });
  }
  const { items } = await review.publish([
    {
      id: "sharing",
      kind: "overview",
      title: "Two ways to share a journey",
      question: "One person booked for two. What should sharing make easy?",
      scope: { width: 375, height: 500 },
      variants: previews,
    },
    journey,
    {
      id: "share-sheet",
      kind: "proposal",
      section: "Departure",
      title: "Sharing sheet",
      question: "Is it clear what the recipient will get?",
      scope: { locale: "en", width: 375, height: 500, sheet: "Share" },
      variants: [
        { id: "picker", title: "Choose what to send", artifacts: ["examples/assets/share.html"] },
      ],
    },
  ]);
  return {
    id: review.id,
    origin: review.origin,
    revision: items.find((item) => item.id === journey.id).revision,
  };
} finally {
  await rm(directory, { recursive: true, force: true });
}
