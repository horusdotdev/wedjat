# Usability review

Read `"$WEDJAT" docs operations` for code mode, publication, private handoff and submitted feedback.

Present the audit directly in Wedjat. Use one `finding` per observation. Include `severity` (high, medium, low or keep), `heuristic`, `evidence` with verification basis and consequence, `recommendation` and `verify` inside the item's `finding` field. Show the observed state. Keep sensitive source references in private audit notes. A separate HTML report is optional.

Share a private live review and check how the host delivers submitted feedback. For each authorized fix, publish a new `change` with `sourceId` set to the original finding ID and matched `before` and `after` variants. Ask whether the result addresses the finding. Keep selection, implementation, change approval and permission to merge distinct.

## Example finding

Use a short question that the reviewer can approve, discard or comment on. Match the screenshot to the stated scope. For a strength, choose `severity: "keep"` and explain what should survive changes.

```js
await review.publish({
  id: "share-label",
  kind: "finding",
  section: "Ticket delivery",
  title: "The action leaves the shared content unclear",
  question: "Should we clarify what the companion receives?",
  scope: { locale: "en", width: 375, height: 500, state: "Two tickets" },
  finding: {
    severity: "medium",
    heuristic: "H2 · Match between the system and the real world",
    evidence: "Mockup inspection only. ‘Share trip’ could mean sharing an itinerary.",
    recommendation: "Name the single ticket in the action and confirm the passenger.",
    verify: "Check what organizers expect and which ticket the companion receives.",
  },
  variants: [{ id: "original", title: "Current label", artifacts: ["trip.png"] }],
});
```

## After triage

Check the designated reviewer’s latest submitted decision on the relevant revision. A selected finding identifies work to consider. Respect the user’s scope before making changes. Preserve deferred and unanswered items. After implementing and testing an authorized fix, ask for a separate decision in the same review.

```js
await review.publish({
  id: "share-clarification",
  kind: "change",
  sourceId: "share-label",
  section: "Ticket delivery",
  scope: { locale: "en", width: 375, height: 500, state: "Two tickets" },
  title: "Name the ticket in the action",
  question: "Does the new label clarify what will be sent?",
  variants: [
    { id: "before", role: "before", title: "Original", artifacts: ["trip.png"] },
    { id: "after", role: "after", title: "Revised", artifacts: ["ticket.png"] },
  ],
});
```

Keep a private mapping of finding IDs to evidence and implementation work. When several changes overlap, verify the combined experience too. Approval in Wedjat does not authorize merging a PR.
