import favicon from "../../assets/favicon.svg";

// The participant route must never initialize a reviewer session, including
// when the browser already has an authorized cookie for the same owner.
if (location.pathname.endsWith("/try")) {
  let attempt: AbortController | undefined;
  const container = document.getElementById("root")!;
  function unavailable() {
    const message = document.createElement("p");
    message.setAttribute("role", "status");
    message.style.cssText = "margin:0;padding:40vh 16px 0;text-align:center;font:16px system-ui";
    message.textContent = "This link is unavailable.";
    container.hidden = false;
    container.replaceChildren(message);
  }
  function openLink() {
    const token = new URLSearchParams(location.hash.slice(1)).get("token");
    history.replaceState(null, "", location.pathname);
    attempt?.abort();
    container.replaceChildren();
    if (!token || !/^[A-Za-z0-9_-]+$/.test(token)) return unavailable();
    const controller = new AbortController();
    attempt = controller;
    void import("./participant")
      .then(({ present }) => present(token, controller, container, unavailable))
      .catch(() => {
        if (controller.signal.aborted) return;
        controller.abort();
        unavailable();
      });
  }
  window.addEventListener("hashchange", openLink);
  window.addEventListener("pagehide", () => attempt?.abort());
  openLink();
} else {
  document.title = "Wedjat";
  const icon = document.createElement("link");
  icon.rel = "icon";
  icon.type = "image/svg+xml";
  icon.href = favicon;
  document.head.append(icon);
  void import("./main");
}
