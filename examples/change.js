// Run only after the designated human has selected the demo finding.
const author = process.env.DECISION_MAKER;
if (!author) throw new Error("Specify the designated reviewer's author ID in DECISION_MAKER.");
const review = await wedjat.open(process.env.REVIEW_ID);
const snapshot = await review.inspect();
const source = snapshot.items.find((item) => item.id === "share-label" && item.kind === "finding");
if (!source) throw new Error("Expected the usability-review.js finding.");
const decision = snapshot.submissions
  .filter((submission) => submission.author === author)
  .sort((a, b) => a.cursor - b.cursor)
  .flatMap((submission) => submission.entries)
  .findLast(
    (entry) =>
      entry.itemId === source.id &&
      entry.revision === source.revision &&
      !entry.variantId &&
      entry.changed.includes("decision"),
  );
if (decision?.decision !== "approve") throw new Error("No current approval for this finding.");
const original = source.variants.find((variant) => variant.id === "original");
if (!original) throw new Error("Missing baseline.");
const { items } = await review.publish({
  id: "share-clarification",
  kind: "change",
  sourceId: source.id,
  section: source.section,
  scope: source.scope,
  title: "Name the ticket in the action",
  question:
    "Does this label clarify what will be sent? Recipient confirmation still needs testing.",
  variants: [
    { id: "before", role: "before", title: "Original", artifacts: original.artifacts },
    { id: "after", role: "after", title: "Revised", artifacts: ["examples/assets/ticket.png"] },
  ],
});
return { id: review.id, itemId: items[0].id, revision: items[0].revision };
