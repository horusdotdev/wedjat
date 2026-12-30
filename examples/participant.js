// Coordinator only. Supply a fresh private directory for each participant.
const { writeFile } = await import("node:fs/promises");
const { join } = await import("node:path");
const { REVIEW_ID, INVITE_DIR, ITEM_ID, REVISION, VARIANT_ID, ARTIFACT_INDEX } = process.env;
if (!REVIEW_ID || !INVITE_DIR || !ITEM_ID || !REVISION || !VARIANT_ID)
  throw new Error("Set REVIEW_ID, INVITE_DIR, ITEM_ID, REVISION and VARIANT_ID.");

const review = await wedjat.open(REVIEW_ID);
const invitation = await review.participant({
  itemId: ITEM_ID,
  revision: Number(REVISION),
  variantId: VARIANT_ID,
  artifactIndex: Number(ARTIFACT_INDEX ?? "0"),
});
try {
  await writeFile(join(INVITE_DIR, "trial.txt"), invitation, { mode: 0o600, flag: "wx" });
} catch (error) {
  await review.revoke(invitation);
  throw error;
}
return { issued: true };
