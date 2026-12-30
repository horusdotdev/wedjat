import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { InteractivePreview } from "../../src/isolation";

const root = createRoot(document.querySelector("main")!);
localStorage.setItem("draft", "private");
fetch("./raw")
  .then((r) => r.text())
  .then((html) => {
    let profile = false;
    function render() {
      root.render(
        createElement(InteractivePreview, {
          html,
          title: "Test prototype",
          width: 375,
          height: 480,
          screen: profile ? "profile" : "editor",
          theme: profile ? "dark" : "light",
        }),
      );
    }
    document.querySelector("button")!.addEventListener("click", render);
    const toggle = document.createElement("button");
    toggle.textContent = "Toggle";
    toggle.addEventListener("click", () => {
      profile = !profile;
      render();
    });
    document.body.append(toggle);
    render();
  });
