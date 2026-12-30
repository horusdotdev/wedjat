# Project personas

Read `"$WEDJAT" docs operations` for code mode, publication, private handoff and submitted feedback.

Creating cards alone needs no review. When role differences change a choice, compare alternatives under the relevant `scope.scenario`. Use stable, anonymized roles and state the actual constraint. Distinguish observed needs, requirements and hypotheses. Keep the underlying cards and sources private.

For a suggested default, use `suggestion.reason`, `coverage`, `downside` and `dissent` to explain whose needs it serves and where it fails. Omit the suggestion if the evidence cannot support it. Persona counts and simulated votes cannot establish audience share.

Give each independently answerable situation a stable item ID. Use `concept` to compare directions and `proposal` for one proposed outcome. Match starting data and viewport across alternatives and reuse variant IDs across scenarios. A suggestion must identify the actual variant IDs in `choices`.

```js
await review.publish({
  id: "departure-organizer",
  title: "Trip organizer",
  kind: "concept",
  section: "Hypothetical situations",
  question: "Which label fits this situation, if either?",
  scope: {
    scenario: "A companion will reach the station first and needs their own ticket.",
    locale: "en",
    width: 375,
    height: 500,
    state: "Two tickets",
  },
  variants: [
    { id: "trip", title: "Trip first", artifacts: ["trip.png"] },
    { id: "ticket", title: "Ticket first", artifacts: ["ticket.png"] },
  ],
  suggestion: {
    choices: ["ticket"],
    reason: "The action names the one document the companion needs.",
    coverage: "Hypothesis for separate arrivals. Recipient access is untested.",
    downside: "It does not explain how to share the schedule.",
    dissent: "Someone arranging a pickup may need only the itinerary.",
  },
});
```

Ask the designated human to weigh trade-offs. Record submitted decisions against the exact scenario and revision. Keep persona assumptions open until supported by evidence.
