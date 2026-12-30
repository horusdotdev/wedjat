// Appended to LinkeDOM's standalone ES module inside a dedicated blob worker.
// Everything in this realm (including these helpers) is untrusted by the renderer.
self.onmessage = ({ data: { html, width, height } }) => {
  if ("RTCPeerConnection" in self || "webkitRTCPeerConnection" in self) {
    throw Error("Unsupported worker environment");
  }
  const input = /<html[\s>]/i.test(html) ? html : "<html><body>" + html + "</body></html>";
  const view = parseHTML(input);
  const doc = view.document;
  const ids = new WeakMap();
  const targets = new Map();
  let nextId = 0;
  function snapshot(node) {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1 || node.localName === "script") return null;
    if (!ids.has(node)) ids.set(node, ++nextId);
    const id = ids.get(node);
    targets.set(id, node);
    return {
      id,
      tag: node.localName,
      attrs: Array.from(node.attributes, (a) => [a.name, a.value]),
      children: Array.from(node.childNodes, snapshot).filter((n) => n !== null),
    };
  }
  function paint() {
    targets.clear();
    self.postMessage(snapshot(doc.documentElement));
  }
  const observer = new view.MutationObserver(paint);
  observer.observe(doc, { attributes: true, childList: true, characterData: true, subtree: true });
  self.onmessage = ({ data }) => {
    const target = targets.get(data.id);
    if (!target) return;
    if (typeof data.value === "string") target.value = data.value;
    if (typeof data.checked === "boolean") target.checked = data.checked;
    const event = new view.Event(data.type, { bubbles: true, cancelable: true });
    event.key = data.key;
    target.dispatchEvent(event);
  };

  Object.assign(self, { window: view, document: doc, innerWidth: width, innerHeight: height });
  for (const element of doc.querySelectorAll("[id]")) {
    if (!(element.id in self)) self[element.id] = element;
  }
  const scripts = [];
  for (const script of doc.querySelectorAll("script")) {
    const type = script.getAttribute("type") || "text/javascript";
    if (!/^(?:text\/javascript|application\/javascript|module)$/i.test(type)) continue;
    const src = script.getAttribute("src");
    if (!src) scripts.push(script.textContent);
    else if (/^data:(?:application|text)\/javascript;base64,/i.test(src)) {
      const bytes = Uint8Array.from(atob(src.split(",")[1]), (c) => c.charCodeAt(0));
      scripts.push(new TextDecoder().decode(bytes));
    } else throw Error("A script needs bundling");
  }
  // Eval is confined to this opaque worker, which has no native DOM or navigation.
  // oxlint-disable-next-line no-eval -- execute the bundled prototype only in the worker
  (0, eval)(scripts.join("\n;\n"));
  for (const element of doc.querySelectorAll("*")) {
    for (const { name, value } of element.attributes) {
      if (/^on(click|input|change|keydown|keyup)$/.test(name)) {
        element.addEventListener(name.slice(2), new Function("event", value));
      }
    }
  }
  doc.dispatchEvent(new view.Event("DOMContentLoaded"));
  view.dispatchEvent(new view.Event("load"));
  paint();
};
