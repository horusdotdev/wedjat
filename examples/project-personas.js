// Hypothetical roles. Each scenario is independently answerable.
const review = await wedjat.create({ title: "Demo · Role fit" });
const scenarios = [
  {
    id: "organizer",
    title: "Trip organizer",
    scenario: "A companion will reach the station first and needs their own ticket.",
    suggestion: {
      choices: ["ticket"],
      reason: "The action names the one document the companion needs.",
      coverage: "Hypothesis for separate arrivals. Recipient access is untested.",
      downside: "It does not explain how to share the schedule.",
      dissent: "A person coordinating a pickup may need only the itinerary.",
    },
  },
  {
    id: "pickup",
    title: "Traveler arranging a pickup",
    scenario: "The driver needs arrival details and should never receive a ticket.",
  },
];
const { items } = await review.publish(
  scenarios.map(({ id, title, scenario, suggestion }) => ({
    id: "departure-" + id,
    title,
    kind: "concept",
    section: "Hypothetical situations",
    question: "Which label fits this situation, if either?",
    scope: { scenario, locale: "en", width: 375, height: 500, state: "Two tickets" },
    suggestion,
    variants: [
      { id: "trip", title: "Trip first", artifacts: ["examples/assets/trip.png"] },
      { id: "ticket", title: "Ticket first", artifacts: ["examples/assets/ticket.png"] },
    ],
  })),
);
return { id: review.id, origin: review.origin, items: items.map((item) => item.id) };
