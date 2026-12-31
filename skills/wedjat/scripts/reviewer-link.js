// Run with wedjat run. The returned string is a private credential.
const { REVIEW_ID: id, REVIEWER_AUTHOR: author, REVIEWER_ACCESS: access } = process.env;
if (!id?.trim() || !author?.trim()) throw new Error("Set REVIEW_ID and REVIEWER_AUTHOR.");
if (!["view", "feedback", "decide"].includes(access)) {
  throw new Error("Set REVIEWER_ACCESS to view, feedback or decide.");
}

const route = process.env.REVIEWER_ORIGIN ?? (process.env.T3CODE_THREAD_ID?.trim() ? "t3" : "");
// The caller verifies the private forward. Reject paths, credentials and even
// empty query/fragment delimiters before URL parsing can normalize them away.
let origin;
if (route !== "local" && route !== "t3") {
  const httpsRoot = /^https:\/\/([a-z0-9.-]+|\[[0-9a-f:.]+\])(?::[1-9]\d{0,4})?\/?$/i;
  const host = httpsRoot.exec(route)?.[1].toLowerCase();
  const url = URL.parse(route);
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (
    !host ||
    url?.hostname !== host ||
    (!host.startsWith("[") && !host.split(".").every((part) => label.test(part)))
  ) {
    throw new Error("Set REVIEWER_ORIGIN to t3, local or a verified private HTTPS origin.");
  }
  origin = url.origin;
}

const review = await wedjat.open(id);
if (route === "local") origin = review.origin;
if (route === "t3") origin = "http://localhost:" + new URL(review.origin).port;
const invite = await review.invite({ author, access });
if (
  access !== "view" &&
  process.env.WEDJAT_WATCH_MODE !== "command" &&
  process.env.T3CODE_THREAD_ID?.trim() &&
  (route === "t3" || process.env.T3CODE_CLI_PATH)
) {
  const { dirname, resolve } = await import("node:path");
  const command =
    process.argv[2] === "link"
      ? ["notify"]
      : process.argv[3] && ["run", resolve(dirname(process.argv[3]), "watch-feedback.js")];
  if (
    !command ||
    !Bun.spawnSync([process.execPath, ...command], {
      env: { ...process.env, WEDJAT_WATCH_ACTION: "start" },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      timeout: 10000,
    }).success
  ) {
    console.error(
      "Could not confirm T3 feedback notifications. Check wedjat notify before handoff.",
    );
  }
}
return origin + "/" + new URL(invite).hash;
