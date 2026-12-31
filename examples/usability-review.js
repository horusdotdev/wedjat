const review = await wedjat.create({ title: "Demo · Departure audit" });
const { items } = await review.publish({
  id: "share-label",
  kind: "finding",
  section: "Ticket delivery",
  title: "The action leaves the shared content unclear",
  question: "Should we clarify what the companion receives?",
  scope: { locale: "en", width: 375, height: 500, state: "Two tickets" },
  finding: {
    severity: "medium",
    focus: { x: 0.045, y: 0.73, width: 0.91, height: 0.12 },
    heuristic: "H2 · Match between the system and the real world",
    evidence:
      "Mockup inspection only. “Share trip” could mean sharing an itinerary. An organizer may expect both tickets to be sent.",
    recommendation:
      "Name the single ticket in the action and confirm the passenger before sending.",
    verify:
      "Check what first-time organizers expect, then verify the companion gets only their own ticket.",
  },
  variants: [{ id: "original", title: "Current label", artifacts: ["examples/assets/trip.png"] }],
});
return { id: review.id, origin: review.origin, revision: items[0].revision };
