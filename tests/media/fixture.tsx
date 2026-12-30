import { createRoot } from "react-dom/client";
import { useState } from "react";
import type { Item } from "../../src/contracts";
import MediaStrip from "../../src/media";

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
    { id: "2", title: "Atlas", artifacts: [{ id: "live", mime: "text/html", size: 1 }] },
    { id: "3", title: "Field", artifacts: [image] },
    { id: "4", title: "North", artifacts: [], status: "pending" },
    { id: "5", title: "South", artifacts: [], status: "failed" },
  ],
};
function Shell() {
  const [active, setActive] = useState("3");
  const [choices, setChoices] = useState<string[]>([]);
  const [note, setNote] = useState("");
  return (
    <>
      <MediaStrip
        item={item}
        choices={choices}
        onChoose={(id) => setChoices([id])}
        activeId={active}
        onActive={setActive}
        assetUrl={(id) => "/" + id}
      />
      <input aria-label="Note" value={note} onChange={(event) => setNote(event.target.value)} />
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Shell />);
