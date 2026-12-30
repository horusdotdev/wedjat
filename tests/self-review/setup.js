// Run with the compiled "wedjat run" command from the screenshot directory.
const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const { strict: assert } = await import("node:assert");

const files = ["desktop.png", "desktopdark.png", "375light.png", "375dark.png", "360dark.png"];
const sources = new Map(files.map((file) => [file, readFileSync(file)]));
const option = (id, title, source) => ({ id, title, artifacts: [source] });
const items = [
  {
    id: "cover",
    section: "Product tour",
    title: "Opening screenshot",
    kind: "concept",
    question: "Which image best introduces Wedjat to someone who has never used it?",
    variants: [
      option("blank", "First visit", "360dark.png"),
      option("choice", "Phone selection", "375dark.png"),
      option("comparison", "Desktop comparison", "desktopdark.png"),
    ],
  },
  ...["light", "dark"].map((theme) => ({
    id: "desktop-" + theme,
    section: "Desktop",
    title: "Comparison workspace",
    scope: { device: "Desktop", width: 1440, height: 900, theme },
    kind: "proposal",
    question: "Can you tell which decisions are saved and which have been sent?",
    variants: [
      option("workspace", "Payment details", theme === "light" ? "desktop.png" : "desktopdark.png"),
    ],
  })),
  {
    id: "phone-light",
    section: "Phone",
    title: "Review actions",
    scope: { device: "Phone", width: 375, height: 812, theme: "light" },
    kind: "proposal",
    question: "Can you distinguish approving the change from sending the review?",
    variants: [option("payment", "Payment details", "375light.png")],
  },
  {
    id: "phone-dark",
    section: "Phone",
    title: "Selected option",
    scope: { device: "Phone", width: 375, height: 812, theme: "dark" },
    kind: "proposal",
    question: "Is the selected option easy to identify?",
    variants: [option("selection", "Cart total", "375dark.png")],
  },
  {
    id: "compact",
    section: "Phone",
    title: "First choice visibility",
    scope: { device: "Phone", width: 360, height: 800, theme: "dark" },
    kind: "finding",
    question: "Should we make the first option easier to select?",
    finding: {
      severity: "medium",
      heuristic: "Visibility of available actions",
      evidence:
        "The unselected List label is faint against its gray background and may appear disabled.",
      recommendation: "Increase the label contrast and keep a distinct empty selection circle.",
      verify: "Ask a first-time reviewer to choose List without a hint on a 360 px phone.",
    },
    variants: [option("first", "Cart total", "360dark.png")],
  },
];

const home = mkdtempSync(join(tmpdir(), "wedjat-self-review-"));
process.env.WEDJAT_HOME = home;
process.env.WEDJAT_IDLE_MS = "0";
const review = await wedjat.create({ title: "Wedjat launch review" });
try {
  assert.equal(new URL(review.origin).hostname, "127.0.0.1");
  await review.publish(items);
  const snapshot = await review.inspect();
  assert.equal(snapshot.items.length, items.length);
  assert.equal(snapshot.submissions.length, 0);
  const url = await review.invite({ author: "First reviewer", access: "decide" });
  const invite = new URLSearchParams(new URL(url).hash.slice(1)).get("invite");
  const response = await fetch(review.origin + "/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Wedjat": "1" },
    body: JSON.stringify({ invite }),
  });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  for (const item of snapshot.items) {
    for (const variant of item.variants) {
      const file = items.find((i) => i.id === item.id).variants.find((v) => v.id === variant.id)
        .artifacts[0];
      const resource = review.origin + "/api/assets/" + variant.artifacts[0].id;
      assert.equal((await fetch(resource)).status, 401);
      const asset = await fetch(resource, { headers: { cookie } });
      assert.equal(asset.status, 200);
      assert.equal(asset.headers.get("content-type"), "image/png");
      assert(sources.get(file).equals(Buffer.from(await asset.arrayBuffer())));
    }
  }
  const invitation = join(home, "reviewer.url");
  writeFileSync(invitation, url + "\n", { mode: 0o600, flag: "wx" });
  console.log(JSON.stringify({ home, id: review.id, origin: review.origin, invitation }));
} catch (error) {
  await review.stop();
  throw error;
}
