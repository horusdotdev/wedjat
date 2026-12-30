// Fictional debrief for the human reviewer. Never show this comparison to a blind participant.
const review = await wedjat.create({ title: "Demo · First-use debrief" });
const { items } = await review.publish({
  id: "predict-share",
  kind: "proposal",
  section: "Illustrative simulated first click",
  title: "Retest the label with fresh participants",
  scope: {
    locale: "en",
    width: 375,
    height: 500,
    scenario: "Organizer helping a companion board separately",
    state: "Unaided visual prediction on a still",
  },
  question:
    "Fictional example. One participant predicted an itinerary link and picked “View both tickets”. The still ended there. Delivery is untested. Should we retest “Send a ticket”?",
  variants: [
    { id: "seen", role: "before", title: "Opening still", artifacts: ["examples/assets/trip.png"] },
    {
      id: "retest",
      role: "after",
      title: "Suggested retest",
      artifacts: ["examples/assets/ticket.png"],
    },
  ],
});
return { id: review.id, origin: review.origin, revision: items[0].revision };
