const review = await wedjat.create({ title: "Demo · Shared trips" });
const { items } = await review.publish({
  id: "display-name",
  kind: "proposal",
  title: "Traveler profile",
  question: "Is it clear which name your travel companions will see on the trip?",
  scope: { locale: "en", width: 375, height: 480 },
  variants: [{ id: "profile", title: "Shared name", artifacts: ["examples/assets/profile.html"] }],
});
return { id: review.id, origin: review.origin, revision: items[0].revision };
