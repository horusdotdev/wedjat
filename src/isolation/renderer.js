// Trusted code in the opaque frame. Worker messages can be arbitrary structured
// clones. Never parse markup, evaluate scripts, or forward messages to the host.
self.renderPreview = function (source, html, quiet, walkthrough) {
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
    const cueMs = 400;
    let ready = false;
    let playing = false;
    let index = 0;
    let retries = 0;
    let timer;
    let frame;
    let deadline;
    let pulse;
    let drag;
    let remaining = (steps[0].delayMs ?? 1500) - cueMs;

    // This layer belongs to the renderer. It is never mapped to a worker node
    // and cannot take focus or intercept hits on the prototype beneath it.
    const tip = document.createElement("wedjat-pointer");
    tip.setAttribute("aria-hidden", "true");
    tip.style.cssText =
      "all:initial!important;position:fixed!important;z-index:2147483647!important;" +
      "pointer-events:none!important;width:30px!important;height:30px!important;" +
      "left:0!important;top:0!important;margin:-15px!important;mix-blend-mode:difference!important";
    const shadow = tip.attachShadow({ mode: "closed" });
    // Difference darkens light pixels and lightens dark ones, even on images.
    // A soft shadow keeps the edge visible where mid-gray is near its inverse.
    const dot = document.createElement("div");
    dot.style.cssText =
      "position:absolute;inset:0;border-radius:50%;background:#eee;opacity:.64;box-shadow:0 1px 4px #8888";
    shadow.append(dot);

    function place(x, y) {
      tip.style.setProperty("transform", `translate3d(${x}px,${y}px,0)`, "important");
    }
    function clearCue() {
      pulse?.cancel();
      pulse = undefined;
      delete tip.dataset.action;
      tip.remove();
    }
    function pointer(type) {
      const { node, x, y } = drag;
      node.dispatchEvent(
        new PointerEvent(type, {
          pointerType: "touch",
          pointerId: 1,
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          buttons: type === "pointerdown" || type === "pointermove" ? 1 : 0,
        }),
      );
    }
    function stop() {
      if (index >= steps.length) return;
      index = steps.length;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      clearCue();
      if (drag) pointer("pointercancel");
      parent.postMessage({ type: "wedjat-walkthrough", state: "ended" }, "*");
    }
    function sync() {
      if (index >= steps.length || !ready) return;
      if (!playing || document.hidden) {
        if (deadline !== undefined) remaining = Math.max(0, deadline - performance.now());
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        deadline = undefined;
        if (pulse?.playState === "running") pulse.pause();
      } else if (deadline === undefined) {
        if (pulse?.playState === "paused") pulse.play();
        deadline = performance.now() + remaining;
        if (drag) frame = requestAnimationFrame(move);
        else timer = setTimeout(advance, remaining);
      }
    }
    function point(rect, [x, y]) {
      // The right and bottom edges are exclusive in elementFromPoint.
      return {
        x: rect.x + Math.min(rect.width - 0.01, rect.width * x),
        y: rect.y + Math.min(rect.height - 0.01, rect.height * y),
      };
    }
    function target(step) {
      const matches = document.querySelectorAll(step.target);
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
      const rect = node.getBoundingClientRect();
      const start = point(rect, step.gesture?.from ?? [0.5, 0.5]);
      if (rect.width && rect.height && node.contains(document.elementFromPoint(start.x, start.y)))
        return { node, rect, start };
    }
    function next() {
      clearCue();
      if (index + 1 >= steps.length) return stop();
      retries = 0;
      remaining = (steps[++index].delayMs ?? 1500) - cueMs;
      deadline = undefined;
      sync();
    }
    function move() {
      if (!drag.node.isConnected) return stop();
      const { start, end, duration } = drag;
      const fraction = Math.min(1, 1 - (deadline - performance.now()) / duration);
      drag.x = start.x + (end.x - start.x) * fraction;
      drag.y = start.y + (end.y - start.y) * fraction;
      place(drag.x, drag.y);
      if (end.x !== start.x || end.y !== start.y) pointer("pointermove");
      if (fraction < 1) {
        frame = requestAnimationFrame(move);
      } else {
        pointer("pointerup");
        drag = undefined;
        next();
      }
    }
    function advance() {
      deadline = undefined;
      try {
        // Resolve again just before acting. A reactive prototype may redraw
        // the control during the cue or remove it entirely.
        const step = steps[index];
        const hit = target(step);
        if (!hit) {
          clearCue();
          if (++retries > 6) return stop();
          remaining = 100;
        } else if (!tip.isConnected) {
          tip.dataset.action = step.gesture ? "gesture" : "tap";
          place(hit.start.x, hit.start.y);
          document.documentElement.append(tip);
          if (!reduced.matches)
            pulse = dot.animate(
              { transform: ["scale(1.06)", "scale(.9)", "scale(1)"], opacity: [0.48, 0.72, 0.64] },
              { duration: cueMs, easing: "ease-in-out" },
            );
          remaining = cueMs;
        } else if (step.gesture) {
          remaining = step.gesture.durationMs ?? 700;
          drag = {
            node: hit.node,
            start: hit.start,
            ...hit.start,
            end: point(hit.rect, step.gesture.to),
            duration: remaining,
          };
          pointer("pointerdown");
        } else {
          // A checkbox click also fires a synchronous trusted input event.
          // Only a real interaction outside this call should take over.
          activating = true;
          try {
            hit.node.click();
          } finally {
            activating = false;
          }
          return next();
        }
        sync();
      } catch {
        // An invalid selector must not disable normal manual interaction.
        stop();
      }
    }
    document.addEventListener("visibilitychange", sync);
    return {
      stop,
      show(value) {
        playing = value;
        sync();
      },
      painted() {
        // A worker repaint replaces all children not present in its snapshot.
        if (tip.dataset.action) document.documentElement.append(tip);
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
          // Tabbing through the prototype (including Shift+Tab) only moves
          // focus. A press, edit or command inside it takes over playback.
          (["pointerdown", "click", "input"].includes(type) ||
            (type === "keydown" && !["Tab", "Shift", "Control", "Alt", "Meta"].includes(event.key)))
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
    playback?.show(data.visible === true && data.playing === true);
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
