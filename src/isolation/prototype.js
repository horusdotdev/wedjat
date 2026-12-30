// Appended to LinkeDOM's standalone ES module inside a dedicated blob worker.
// Everything in this realm (including these helpers) is untrusted by the renderer.
self.onmessage = ({ data: initial }) => {
  const { html } = initial;
  if (typeof html !== "string") return;
  if ("RTCPeerConnection" in self || "webkitRTCPeerConnection" in self) {
    throw Error("Unsupported worker environment");
  }
  const input = /<html[\s>]/i.test(html) ? html : "<html><body>" + html + "</body></html>";
  const view = parseHTML(input);
  const doc = view.document;
  const ids = new WeakMap();
  const targets = new Map();
  const rects = new WeakMap();
  let nextId = 0;
  // LinkeDOM's select.value is read-only. Reflect single selection through
  // option attributes so programmatic changes also trigger a snapshot.
  Object.defineProperties(view.HTMLSelectElement.prototype, {
    selectedIndex: {
      get() {
        const options = this.options;
        const index = options.findIndex((option) => option.selected);
        return index === -1 && options.length ? 0 : index;
      },
      set(index) {
        this.options.forEach((option, i) => option.toggleAttribute("selected", i === index));
      },
    },
    value: {
      get() {
        const option = this.options[this.selectedIndex];
        return option?.getAttribute("value") ?? option?.textContent ?? "";
      },
      set(value) {
        this.selectedIndex = this.options.findIndex(
          (option) => (option.getAttribute("value") ?? option.textContent) === String(value),
        );
      },
    },
  });
  const element = view.Element.prototype;
  const emptyRect = element.getBoundingClientRect;
  element.getBoundingClientRect = function () {
    const id = ids.get(this);
    if (id) self.postMessage({ type: "bounds", id });
    return rects.get(this) ?? emptyRect.call(this);
  };
  element.animate = function (frames, options) {
    // Defer until newly inserted nodes have been painted.
    const duration = typeof options === "number" ? options : options?.duration;
    setTimeout(() => self.postMessage({ type: "animate", id: ids.get(this), frames, duration }), 0);
  };
  function snapshot(node) {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1 || node.localName === "script") return null;
    if (!ids.has(node)) ids.set(node, ++nextId);
    const id = ids.get(node);
    targets.set(id, node);
    return {
      id,
      tag: node.localName,
      selectedIndex: node.localName === "select" ? node.selectedIndex : undefined,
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
  let config;
  const queries = new Set();
  function matches(query) {
    const dark = config.theme ? config.theme === "dark" : config.dark;
    switch (query.toLowerCase().replace(/\s/g, "")) {
      case "(prefers-color-scheme:dark)":
        return dark;
      case "(prefers-color-scheme:light)":
        return !dark;
      case "(prefers-reduced-motion:reduce)":
        return config.reduced;
      case "(prefers-reduced-motion:no-preference)":
        return !config.reduced;
      default:
        return false;
    }
  }
  self.matchMedia = (media) => {
    const list = new view.EventTarget();
    list.media = String(media);
    list.matches = matches(list.media);
    list.addListener = (fn) => list.addEventListener("change", fn);
    list.removeListener = (fn) => list.removeEventListener("change", fn);
    queries.add(list);
    return list;
  };
  function configure(data) {
    const prev = config;
    config = data;
    const { screen, theme, width, height } = config;
    self.innerWidth = width;
    self.innerHeight = height;
    const root = doc.documentElement;
    const changed = !prev || prev.screen !== screen || prev.theme !== theme;
    if (changed) {
      self.wedjat = Object.freeze({ screen, theme });
      if (screen) root.dataset.screen = screen;
      else if (prev?.screen) delete root.dataset.screen;
      if (theme || prev?.theme) {
        if (theme) root.dataset.theme = theme;
        else delete root.dataset.theme;
        root.classList.toggle("dark", theme === "dark");
        root.style.colorScheme = theme || "";
      }
    }
    for (const list of queries) {
      const current = matches(list.media);
      if (list.matches === current) continue;
      list.matches = current;
      const event = Object.assign(new view.Event("change"), {
        matches: current,
        media: list.media,
      });
      list.dispatchEvent(event);
      list.onchange?.(event);
    }
    if (prev && changed)
      view.dispatchEvent(new view.CustomEvent("wedjatchange", { detail: self.wedjat }));
    if (prev && (prev.width !== width || prev.height !== height))
      view.dispatchEvent(new view.Event("resize"));
  }
  self.onmessage = ({ data }) => {
    if (data.type === "wedjat") return configure(data);
    if (data.type === "bounds") {
      const node = targets.get(data.id);
      if (node) rects.set(node, data.rect);
      return;
    }
    // A redrawn animated child may already have disappeared. Dispatch to its
    // closest surviving ancestor so delegated controls remain clickable.
    const target = data.path.map((id) => targets.get(id)).find(Boolean);
    if (!target) return;
    if (data.type === "focus") doc.activeElement = target;
    if (data.type === "blur") doc.activeElement = doc.body;
    if (data.type === "input" || data.type === "change") {
      if (typeof data.value === "string") target.value = data.value;
      if (typeof data.checked === "boolean") target.checked = data.checked;
    }
    const event = new view.Event(data.type, { bubbles: data.bubbles, cancelable: true });
    target.dispatchEvent(Object.assign(event, data.fields));
  };

  Object.assign(self, { window: view, document: doc });
  for (const name of [
    "Event",
    "CustomEvent",
    "HTMLElement",
    "HTMLSelectElement",
    "HTMLInputElement",
    "Element",
    "Node",
    "MutationObserver",
    "addEventListener",
    "removeEventListener",
    "dispatchEvent",
  ]) {
    self[name] = view[name];
  }
  if (!self.requestAnimationFrame) {
    self.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    self.cancelAnimationFrame = clearTimeout;
  }
  configure(initial);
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
      if (
        /^on(click|dblclick|input|change|keydown|keyup|focus|blur|pointerdown|pointermove|pointerup|submit)$/.test(
          name,
        )
      ) {
        element.addEventListener(name.slice(2), new Function("event", value));
      }
    }
  }
  doc.dispatchEvent(new view.Event("DOMContentLoaded"));
  view.dispatchEvent(new view.Event("load"));
  paint();
};
