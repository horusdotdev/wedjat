// This is the entire trusted code in the opaque frame. Worker messages can be
// arbitrary structured clones. Never assign arbitrary properties, parse markup,
// resolve URLs, forward messages, or give the worker a reference to this window.
function renderPreview(source, html) {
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
      "maxlength rows cols colspan rowspan open controls muted loop playsinline"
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
  const ids = new WeakMap();
  function patch(parent, previous, item, depth) {
    if (typeof item === "string") {
      if (previous?.nodeType === 3) {
        if (previous.data !== item) previous.data = item;
      } else parent.insertBefore(document.createTextNode(item), previous);
      return true;
    }
    if (!item || depth > 100 || !tags.has(item.tag)) return false;
    const { tag, attrs, children, id } = item;
    if (!Array.isArray(attrs) || !Array.isArray(children) || !Number.isSafeInteger(id))
      return false;
    let node = previous;
    if (node?.localName !== tag || ids.get(node) !== id) {
      node = document.createElement(tag);
      ids.set(node, id);
      parent.insertBefore(node, previous);
    }
    const keep = new Set();
    for (const pair of attrs) {
      if (!Array.isArray(pair)) continue;
      const [key, value] = pair;
      if (typeof key !== "string" || typeof value !== "string") continue;
      if (
        !attributes.has(key) &&
        !/^(data|aria)-[a-z0-9-]+$/.test(key) &&
        !(key === "type" && inputTypes.has(value)) &&
        !(["src", "poster"].includes(key) && /^data:(image|video|audio)\//i.test(value)) &&
        !["for", "id", "name"].includes(key)
      )
        continue;
      keep.add(key);
      if (node.getAttribute(key) !== value) node.setAttribute(key, value);
    }
    for (const key of node.getAttributeNames()) if (!keep.has(key)) node.removeAttribute(key);
    let cursor = node.firstChild;
    for (const child of children) {
      const before = cursor?.previousSibling ?? (cursor ? null : node.lastChild);
      if (patch(node, cursor, child, depth + 1)) {
        const rendered = before ? before.nextSibling : node.firstChild;
        cursor = rendered.nextSibling;
      }
    }
    while (cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
    return true;
  }
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  const worker = new Worker(url);
  const timeout = setTimeout(fail, 8000);
  function fail() {
    clearTimeout(timeout);
    worker.terminate();
    URL.revokeObjectURL(url);
    document.documentElement.textContent =
      "Interactive preview unavailable. Ask for a still or recording.";
  }
  worker.onerror = fail;
  worker.onmessage = ({ data }) => {
    clearTimeout(timeout);
    URL.revokeObjectURL(url);
    try {
      if (data?.tag !== "html") return fail();
      ids.set(document.documentElement, data.id);
      if (!patch(document, document.documentElement, data, 0)) fail();
    } catch {
      fail();
    }
  };
  for (const type of ["click", "input", "change", "keydown", "keyup"]) {
    document.addEventListener(
      type,
      (event) => {
        const target = event.target;
        worker.postMessage({
          id: ids.get(target),
          type,
          key: event.key,
          value: target.value,
          checked: target.checked,
        });
      },
      true,
    );
  }
  worker.postMessage({ html, width: innerWidth, height: innerHeight });
}
