// A standalone proposal needs only the screen under review.
const review = await wedjat.create({ title: "Demo · Sharing a journey" });
const { items } = await review.publish({
  id: "share-sheet",
  kind: "proposal",
  title: "Sharing sheet",
  question: "Is it clear what the recipient will get?",
  scope: { locale: "en", width: 375, height: 500, sheet: "Share" },
  variants: [
    { id: "picker", title: "Choose what to send", artifacts: ["examples/assets/share.html"] },
  ],
});
return { id: review.id, origin: review.origin, revision: items[0].revision };
