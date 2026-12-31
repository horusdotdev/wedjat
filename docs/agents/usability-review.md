# Usability review

Read `"$WEDJAT" docs operations` for code mode, publication, private handoff and submitted feedback.

## One problem, one place to decide

Give each independently actionable issue a stable `finding` ID. Title it with the specific problem and keep the first sentence of `evidence` short enough to read on a phone. Say what happened, where and why it matters. Use `recommendation` for the smallest useful fix. Include severity, heuristic and an observable check in `verify`. Keep private details and source paths outside the review.

Capture the exact state where the issue appears. For a visible problem, draw attention to it with `finding.focus` on the **first artifact of the first variant**, a PNG, JPEG, WebP or AVIF screenshot. Measure from the top left of the original image and divide x and width by image width, y and height by image height. Use fractions within the image and positive dimensions. Omit the rectangle for nonvisual findings. Recheck it when the screenshot changes.

- **Finding alone.** The reviewer chooses **Address issue** or **Dismiss**. For a strength, use `severity: "keep"` and explain what should survive changes.
- **Fix available.** Publish a `change` with `sourceId` pointing to the finding. Reuse its first screenshot as **Before** and show **After** at the same scope. Wedjat shows the problem and comparison together. The decision addresses the fix. Never create an unrelated comparison, link by title, or ask for approval of the finding again.
- **Already have both?** Publish both items together with `review.publish([finding, change])`, finding first. Share one review link granting access to both. If the reviewer already received a scoped link, check its item list. A newly published change may need a new invitation.

## Example finding

In this example the button spans the lower part of a 750 × 1000 screenshot. The issue stays visible above the evidence.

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
    focus: { x: 0.045, y: 0.73, width: 0.91, height: 0.12 },
    heuristic: "H2 · Match between the system and the real world",
    evidence:
      "‘Share trip’ could send the whole itinerary instead of one ticket. Mockup inspection only.",
    recommendation: "Name the single ticket in the action and confirm the passenger.",
    verify: "Check what organizers expect and which ticket the companion receives.",
  },
  variants: [{ id: "original", title: "Current label", artifacts: ["trip.png"] }],
});
```

## Add the proposed change

Use the same review. For a later iteration, check the designated reviewer’s latest submitted decision on the relevant revision. Preserve prior decisions and unsent notes. A rejection of a fix does not dismiss the issue. Ask before implementing unless the user has already authorized the work. Label prototypes clearly and verify implemented fixes before sharing.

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
