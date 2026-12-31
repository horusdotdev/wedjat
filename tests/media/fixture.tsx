import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import type { Item } from "../../src/contracts";
import MediaStrip from "../../src/media";

import { useComments } from "../../src/web/Comments";
import { Review } from "../../src/web/review";

const image = { id: "image", mime: "image/png", size: 1 };
const item: Item = {
  id: "trail",
  revision: 1,
  section: "Hikes",
  kind: "concept",
  title: "Trail overview",
  scope: { width: 375, height: 812 },
  publishedAt: 1,
  producer: "fixture",
  suggestion: { choices: ["2", "3"], reason: "Pair the overview with a detailed map." },
  variants: [
    { id: "1", title: "Alpine", artifacts: [image, { ...image, id: "second" }] },
    { id: "2", title: "Atlas", artifacts: [{ id: "live", mime: "text/html", size: 1 }, image] },
    { id: "3", title: "Field", artifacts: [image] },
    { id: "4", title: "North", artifacts: [], status: "pending" },
    { id: "5", title: "South", artifacts: [], status: "failed" },
  ],
};
let sourceFinding: Item | undefined;
if (["?finding", "?change", "?replacement"].includes(location.search)) {
  delete item.suggestion;
  const finding: Item = {
    ...item,
    id: "original",
    kind: "finding",
    finding: {
      severity: "medium",
      heuristic: "H2",
      evidence: "Destination is unclear.",
      recommendation: "Use a city name.",
      verify: "Check the destination.",
      focus: { x: 0.1, y: 0.4, width: 0.6, height: 0.2 },
    },
    variants: [item.variants[0]],
  };
  if (location.search === "?finding") Object.assign(item, finding);
  else {
    sourceFinding = finding;
    item.kind = "change";
    item.sourceId = finding.id;
    item.variants = [
      {
        ...item.variants[0],
        role: "before",
        artifacts: [location.search === "?replacement" ? { ...image, id: "second" } : image],
      },
      { ...item.variants[2], role: "after" },
    ];
  }
}
if (location.search === "?many") {
  item.variants = Array.from({ length: 128 }, (_, i) => ({
    id: String(i + 1),
    title: "Checkout summary and promotional code — Layout " + (i + 1),
    artifacts: [image, { ...image, id: "second" }],
  }));
  item.suggestion = { choices: ["128"], reason: "Keeps savings visible." };
}
if (location.search === "?play") {
  item.kind = "overview";
  delete item.suggestion;
  item.variants = ["First", "Second"].map((title, i) => ({
    id: String(i + 3),
    title,
    description: "Read the entire journey before playing. ".repeat(18),
    artifacts: [{ id: "live", mime: "text/html", size: 1 }],
    walkthrough: [
      { target: "button", delayMs: 500 },
      { target: "button", delayMs: 1600 },
    ],
  }));
}
const session = new Review(
  {
    review: { id: "review", title: "Review" },
    items: [item],
    principal: { author: "reader", roles: ["view", "feedback"] },
    drafts: [],
    submissions: [],
    cursor: 1,
  },
  async () => {
    throw Error("offline");
  },
);

function Shell() {
  const { comments, popover, editTag } = useComments(
    session,
    location.search === "?comments" || location.search === "?finding" ? item : undefined,
    useRef(null),
    false,
    () => {},
  );
  const [active, setActive] = useState("3");
  const [choices, setChoices] = useState<string[]>([]);
  const [note, setNote] = useState("");
  return (
    <>
      <MediaStrip
        item={item}
        sourceFinding={sourceFinding}
        comments={comments}
        choices={choices}
        onChoose={(id) => setChoices([id])}
        activeId={active}
        onActive={setActive}
        assetUrl={(id) => "/" + id}
      />
      {popover}
      {session.reply(item).annotations?.map((mark) => (
        <button key={mark.id} onClick={() => editTag(mark.id)}>
          Reopen {mark.text}
        </button>
      ))}
      <input aria-label="Note" value={note} onChange={(event) => setNote(event.target.value)} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Shell />);
