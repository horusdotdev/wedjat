// Replaying a read is safe. Acknowledge only after a durable handoff.
const review = await wedjat.resume(process.env.REVIEW_ID);
const since = Number(process.env.SINCE ?? 0);
const page = await review.feedback.read({ since, limit: 50 });
return {
  id: review.id,
  cursor: page.cursor,
  submissions: page.submissions.map(({ id, entries }) => ({
    id,
    entries: entries.map(({ itemId, revision, variantId, changed, requestId }) => ({
      itemId,
      revision,
      variantId,
      changed,
      requestId,
    })),
  })),
};
