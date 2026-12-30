// Run from the repository root. Reserve the second slot for the optional producer demo.
const review = await wedjat.create({ title: "Demo · Boarding passes" });
const pending = process.env.WAIT_FOR_PRODUCER === "1";
const { items } = await review.publish({
  id: "departure-phone",
  kind: "concept",
  section: "Departure",
  title: "Sharing from a booking",
  question: "Which label better describes sending one companion their ticket?",
  scope: { locale: "en", width: 375, height: 500, state: "Two tickets" },
  variants: [
    { id: "trip", title: "Trip first", artifacts: ["examples/assets/trip.png"] },
    {
      id: "ticket",
      title: "Ticket first",
      status: pending ? "pending" : "ready",
      artifacts: pending ? [] : ["examples/assets/ticket.png"],
    },
  ],
});
return { id: review.id, origin: review.origin, revision: items[0].revision };
