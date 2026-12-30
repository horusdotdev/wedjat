import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { InteractivePreview } from "../../src/isolation";

const root = createRoot(document.querySelector("main")!);
localStorage.setItem("draft", "private");
fetch("./raw")
  .then((r) => r.text())
  .then((html) => {
    function render() {
      root.render(
        createElement(InteractivePreview, {
          html,
          title: "Test prototype",
          width: 375,
          height: 480,
        }),
      );
    }
    document.querySelector("button")!.addEventListener("click", render);
    render();
  });
