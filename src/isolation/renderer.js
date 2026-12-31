// Trusted code in the opaque frame. Worker messages can be arbitrary structured
// clones. Never parse markup, evaluate scripts, or forward messages to the host.
self.renderPreview = function (source, html, quiet, walkthrough, replay) {
  const tags = new Set(
    (
      "html head body style main section article aside header footer nav div span a button " +
      "p b em strong small i s u mark sub sup code pre blockquote h1 h2 h3 h4 h5 h6 br hr " +
      "ul ol li dl dt dd figure figcaption img picture audio video source " +
      "table thead tbody tfoot tr td th caption form fieldset legend label input textarea " +
      "select option optgroup output progress meter details summary time address"
    ).split(" "),
  );
  const attributes = new Set(
    (
      "class style title role lang dir hidden tabindex inert alt width height loading " +
      "placeholder value checked disabled readonly selected multiple min max step " +
      "maxlength rows cols colspan rowspan open controls muted loop playsinline for id name"
    ).split(" "),
  );
  const inputTypes = new Set([
    "button",
    "checkbox",
    "radio",
    "text",
    "number",
    "range",
    "search",
    "date",
    "color",
  ]);

  // LinkeDOM folds SVG element names to lowercase. Reconstruct only these exact
  // names in the SVG namespace. No HTML descendants or foreignObject.
  const svgNS = "http://www.w3.org/2000/svg";
  function canonical(list) {
    return new Map(list.split(" ").map((name) => [name.toLowerCase(), name]));
  }
  const svgTags = canonical(
    "svg g defs symbol use title desc path circle ellipse rect line polyline polygon text tspan " +
      "linearGradient radialGradient stop clipPath mask pattern animate animateTransform",
  );
  const geometry =
    "x y x1 y1 x2 y2 cx cy rx ry r d points width height transform opacity stroke-width " +
    "stroke-dasharray stroke-dashoffset stroke-opacity fill-opacity stop-opacity offset";
  const animated = new Set(geometry.split(" "));
  const svgAttributes = canonical(
    geometry +
      " viewBox preserveAspectRatio pathLength fill fill-rule stroke stroke-linecap " +
      "stroke-linejoin stroke-miterlimit vector-effect clip-path clip-rule clipPathUnits mask " +
      "maskUnits maskContentUnits gradientUnits gradientTransform spreadMethod fx fy fr stop-color " +
      "patternUnits patternContentUnits patternTransform color overflow text-anchor font-family " +
      "font-size font-weight dominant-baseline dx dy pointer-events",
  );
  const timing = canonical(
    "from to by dur begin end repeatCount repeatDur values calcMode keyTimes keySplines additive accumulate",
  );
  function safeAttribute(tag, svg, name, value) {
    if (attributes.has(name) || /^(data|aria)-[a-z0-9-]+$/.test(name)) return name;
    if (!svg) {
      if (name === "type" && inputTypes.has(value)) return name;
      if (["src", "poster"].includes(name) && /^data:(image|video|audio)\//i.test(value))
        return name;
      return;
    }
    const key = name.toLowerCase();
    if (tag === "use" && ["href", "xlink:href"].includes(key) && /^#[\w.:-]+$/.test(value))
      return "href";
    // SMIL must never mutate script handlers, links, style or other active attributes.
    if (tag === "animate" || tag === "animateTransform") {
      if (key === "attributename" && animated.has(value)) return "attributeName";
      if (key === "type" && /^(translate|scale|rotate|skewX|skewY)$/.test(value)) return "type";
      return (
        timing.get(key) || (key === "fill" && /^(remove|freeze)$/.test(value) ? "fill" : undefined)
      );
    }
    if (/url\s*\(/i.test(value) && !/^url\(#[\w.:-]+\)$/.test(value)) return;
    return svgAttributes.get(key);
  }

  const ids = new WeakMap();
  const nodes = new Map();
  function patch(parent, previous, item, depth) {
    if (typeof item === "string") {
      if (previous?.nodeType === 3) {
        if (previous.data !== item) previous.data = item;
        return previous;
      }
      return parent.insertBefore(document.createTextNode(item), previous);
    }
    if (!item || depth > 100 || typeof item.tag !== "string") return false;
    const svg = item.tag === "svg" || parent.namespaceURI === svgNS;
    const tag = svg ? svgTags.get(item.tag.toLowerCase()) : item.tag;
    if (!tag || (!svg && !tags.has(tag))) return false;
    const { attrs, children, id } = item;
    if (!Array.isArray(attrs) || !Array.isArray(children) || !Number.isSafeInteger(id))
      return false;
    let node = previous;
    if (node?.localName !== tag || ids.get(node) !== id) {
      node = svg ? document.createElementNS(svgNS, tag) : document.createElement(tag);
      ids.set(node, id);
      parent.insertBefore(node, previous);
    }
    nodes.set(id, node);
    const keep = new Set();
    for (const pair of attrs) {
      if (!Array.isArray(pair)) continue;
      const [name, value] = pair;
      if (typeof name !== "string" || typeof value !== "string") continue;
      const key = safeAttribute(tag, svg, name, value);
      if (!key) continue;
      keep.add(key);
      if (node.getAttribute(key) !== value) node.setAttribute(key, value);
    }
    for (const key of node.getAttributeNames()) if (!keep.has(key)) node.removeAttribute(key);
    let cursor = node.firstChild;
    for (const child of children) {
      const rendered = patch(node, cursor, child, depth + 1);
      if (rendered) cursor = rendered.nextSibling;
    }
    while (cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
    if (
      tag === "select" &&
      !node.multiple &&
      Number.isInteger(item.selectedIndex) &&
      node.selectedIndex !== item.selectedIndex
    )
      node.selectedIndex = item.selectedIndex;
    return node;
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let activating = false;
  // Only the trusted frame can drive the published directions. The worker
  // receives ordinary events, never the selectors or a playback API.
  function play(steps) {
    let ready = false;
    let visible = false;
    let index = 0;
    let retries = 0;
    let timer;
    let deadline;
    let ring;
    let remaining = (steps[0].delayMs ?? 1500) - 300;
    function stop() {
      clearTimeout(timer);
      ring?.cancel();
      index = steps.length;
    }
    function sync() {
      if (index >= steps.length || !ready) return;
      if (reduced.matches && !replay) return stop();
      if (!visible || document.hidden) {
        if (timer !== undefined) remaining = Math.max(0, deadline - performance.now());
        clearTimeout(timer);
        timer = undefined;
        ring?.pause();
      } else if (timer === undefined) {
        ring?.play();
        deadline = performance.now() + remaining;
        timer = setTimeout(advance, remaining);
      }
    }
    function target(selector) {
      const matches = document.querySelectorAll(selector);
      if (matches.length !== 1) return;
      const node = matches[0];
      if (
        !(node instanceof HTMLElement) ||
        node.closest(':disabled,[aria-disabled="true"],[inert],[hidden]')
      )
        return;
      for (let element = node; element; element = element.parentElement) {
        const style = getComputedStyle(element);
        if (style.opacity === "0" || style.visibility !== "visible") return;
      }
      const { x, y, width, height } = node.getBoundingClientRect();
      if (
        width &&
        height &&
        node.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      )
        return node;
    }
    function advance() {
      timer = undefined;
      try {
        // Resolve again just before the click. A reactive prototype may
        // redraw the control during the highlight or remove it entirely.
        const node = target(steps[index].target);
        if (!node) {
          ring?.cancel();
          ring = undefined;
          if (++retries > 6) return stop();
          remaining = 100;
        } else if (!ring) {
          const highlight = "0 0 0 3px white, 0 0 0 7px #6844ed";
          ring = node.animate(
            {
              boxShadow: reduced.matches ? [highlight, highlight] : ["none", highlight, highlight],
            },
            { duration: 300, fill: "forwards" },
          );
          remaining = 300;
        } else {
          ring.cancel();
          ring = undefined;
          // A checkbox click also fires a synchronous trusted input event.
          // Only a real interaction outside this call should take over.
          activating = true;
          try {
            node.click();
          } finally {
            activating = false;
          }
          if (++index >= steps.length) return;
          retries = 0;
          remaining = (steps[index].delayMs ?? 1500) - 300;
        }
        sync();
      } catch {
        // An invalid selector must not disable normal manual interaction.
        stop();
      }
    }
    document.addEventListener("visibilitychange", sync);
    reduced.addEventListener("change", sync);
    return {
      stop,
      show(value) {
        visible = value;
        sync();
      },
      painted() {
        if (!ready) {
          ready = true;
          sync();
        }
      },
    };
  }
  const playback = walkthrough?.length ? play(walkthrough) : null;
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url);
  const timeout = setTimeout(fail, 8000);
  function fail() {
    playback?.stop();
    clearTimeout(timeout);
    worker.terminate();
    URL.revokeObjectURL(url);
    document.documentElement.textContent = quiet
      ? ""
      : "Interactive preview unavailable. Ask for a still or recording.";
  }
  worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    if (data?.type === "bounds") {
      const node = nodes.get(data.id);
      if (node)
        worker.postMessage({
          type: "bounds",
          id: data.id,
          rect: node.getBoundingClientRect().toJSON(),
        });
      return;
    }
    if (data?.type === "animate") {
      const node = nodes.get(data.id);
      if (!node || !Array.isArray(data.frames) || !Number.isFinite(data.duration)) return;
      const frames = data.frames.map((frame) => ({
        ...(typeof frame?.transform === "string" && { transform: frame.transform }),
        ...(typeof frame?.opacity === "number" && { opacity: frame.opacity }),
      }));
      node.animate(frames, { duration: Math.max(0, data.duration) });
      return;
    }
    clearTimeout(timeout);
    URL.revokeObjectURL(url);
    try {
      if (data?.tag !== "html") return fail();
      nodes.clear();
      ids.set(document.documentElement, data.id);
      if (!patch(document, document.documentElement, data, 0)) fail();
      else playback?.painted();
    } catch {
      fail();
    }
  };
  for (const type of [
    "click",
    "dblclick",
    "input",
    "change",
    "keydown",
    "keyup",
    "focus",
    "blur",
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "pointerleave",
    "pointerenter",
    "mousedown",
    "mousemove",
    "mouseup",
    "submit",
  ]) {
    document.addEventListener(
      type,
      (event) => {
        if (type === "submit") {
          event.preventDefault();
          if (activating) return;
        }
        if (
          playback &&
          !activating &&
          event.isTrusted &&
          ["pointerdown", "click", "keydown", "focus", "input"].includes(type)
        )
          playback.stop();
        if (activating && type === "click" && event.target.closest("button")?.form)
          event.preventDefault();
        const target = event.target;
        const fields = {};
        for (const key of [
          "key",
          "code",
          "shiftKey",
          "altKey",
          "ctrlKey",
          "metaKey",
          "repeat",
          "clientX",
          "clientY",
          "offsetX",
          "offsetY",
          "pointerId",
          "pointerType",
          "button",
          "buttons",
        ])
          if (key in event) fields[key] = event[key];
        worker.postMessage({
          path: event
            .composedPath()
            .map((node) => ids.get(node))
            .filter(Number.isSafeInteger),
          type,
          bubbles: event.bubbles,
          fields,
          value: typeof target.value === "string" ? target.value : undefined,
          checked: typeof target.checked === "boolean" ? target.checked : undefined,
        });
      },
      true,
    );
  }
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let options;
  function configure() {
    if (!options) return;
    worker.postMessage({
      ...options,
      html,
      width: innerWidth,
      height: innerHeight,
      reduced: reduced.matches,
      dark: dark.matches,
    });
    html = undefined;
  }
  addEventListener("message", ({ source, data }) => {
    if (source !== parent || data?.type !== "wedjat") return;
    if (options && (options.screen !== data.screen || options.theme !== data.theme))
      playback?.stop();
    playback?.show(data.visible);
    options = {
      type: "wedjat",
      screen: typeof data.screen === "string" ? data.screen : undefined,
      theme: ["light", "dark"].includes(data.theme) ? data.theme : undefined,
    };
    configure();
  });
  addEventListener("resize", configure);
  reduced.addEventListener("change", configure);
  dark.addEventListener("change", configure);
};
