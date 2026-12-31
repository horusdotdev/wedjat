import "./overlayScrollbars.css";

// The scrollports remain native, including textareas and the Lexical root.
// Reuse a single thumb outside the document being edited. Never wrap, clone,
// or attach children to the editable surface or the comparison track.
const horizontal = ".context-actions, .flow-items";
const surfaces = [
  horizontal,
  ".queue-groups",
  ".sheet",
  ".media-strip",
  ".overview-track .media-card",
  ".media-message span",
  ".note-input",
  "textarea",
].join(", ");
const forcedColors = matchMedia("(forced-colors: active)");
const thumb = document.createElement("div");
thumb.className = "overlay-thumb";
thumb.setAttribute("aria-hidden", "true");
let surface: HTMLElement | null = null;
let frame = 0;
let idle: number;
let drag: { id: number; origin: number; scroll: number } | undefined;
let ratio = 0;
const resize = new ResizeObserver(schedule);

function hide() {
  clearTimeout(idle);
  resize.disconnect();
  surface = null;
  drag = undefined;
  delete thumb.dataset.active;
  delete thumb.dataset.dragging;
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(paint);
}

function paint() {
  frame = 0;
  if (!surface?.isConnected || forcedColors.matches) return hide();
  const x = surface.matches(horizontal);
  const size = x ? surface.clientWidth : surface.clientHeight;
  const total = x ? surface.scrollWidth : surface.scrollHeight;
  if (size <= 4 || total <= size) return hide();
  const rect = surface.getBoundingClientRect();
  const inset = surface.matches(".sheet") ? 16 : 2;
  const track = size - 2 * inset;
  const length = Math.max(Math.min(track / 2, 28), (track * size) / total);
  ratio = (total - size) / (track - length);
  const scroll = x ? surface.scrollLeft : surface.scrollTop;
  const start = inset + Math.max(0, Math.min(scroll, total - size)) / ratio;
  // Mount inside the nearest interaction layer so a portaled modal makes
  // the previous layer inert without disabling the thumb when it moves.
  const host = surface.closest(".sheet, .comment-popover, dialog[open], .app") ?? document.body;
  if (thumb.parentElement !== host) host.append(thumb);
  // Use the composer's existing padding to keep the thumb clear of the caret.
  const left = surface.matches(".note-input") ? rect.right : rect.right - 10;
  thumb.dataset.axis = x ? "x" : "y";
  thumb.style.width = x ? length + "px" : "10px";
  thumb.style.height = x ? "10px" : length + "px";
  thumb.style.transform = x
    ? `translate3d(${rect.left + start}px,${rect.bottom - 10}px,0)`
    : `translate3d(${left}px,${rect.top + start}px,0)`;
  thumb.dataset.active = "";
  clearTimeout(idle);
  if (!drag && !thumb.matches(":hover")) idle = window.setTimeout(hide, 1050);
}

function show(event: Event) {
  if (drag || forcedColors.matches || !(event.target instanceof Element)) return;
  if (event.target === thumb) return;
  const next = event.target.closest<HTMLElement>(surfaces);
  if (!next) return;
  if (next !== surface) {
    resize.disconnect();
    surface = next;
    resize.observe(next);
  }
  schedule();
}

function coordinate(event: PointerEvent) {
  return thumb.dataset.axis === "x" ? event.clientX : event.clientY;
}
thumb.onpointerdown = (event) => {
  if (!surface || event.button !== 0 || event.pointerType !== "mouse") return;
  event.preventDefault();
  thumb.setPointerCapture(event.pointerId);
  clearTimeout(idle);
  drag = {
    id: event.pointerId,
    origin: coordinate(event),
    scroll: thumb.dataset.axis === "x" ? surface.scrollLeft : surface.scrollTop,
  };
  thumb.dataset.dragging = "";
};
thumb.onpointermove = (event) => {
  if (!surface || drag?.id !== event.pointerId) return;
  const offset = drag.scroll + (coordinate(event) - drag.origin) * ratio;
  if (thumb.dataset.axis === "x") surface.scrollLeft = offset;
  else surface.scrollTop = offset;
};
thumb.onlostpointercapture = () => {
  drag = undefined;
  delete thumb.dataset.dragging;
  schedule();
};
thumb.onpointerenter = () => clearTimeout(idle);
thumb.onpointerleave = schedule;
// The mouse hit target is outside the scrollport, so ordinary wheel events
// over the thumb would otherwise scroll the page or get lost.
thumb.onwheel = (event) => {
  if (!surface || event.ctrlKey || event.metaKey) return;
  const x = thumb.dataset.axis === "x";
  const delta = x ? event.deltaX || event.deltaY : event.deltaY;
  if (!delta) return;
  event.preventDefault();
  const page = x ? surface.clientWidth : surface.clientHeight;
  const step = event.deltaMode === 2 ? page : event.deltaMode === 1 ? 16 : 1;
  if (x) surface.scrollLeft += step * delta;
  else surface.scrollTop += step * delta;
};
for (const name of ["scroll", "input", "focusin", "pointerover", "animationend"]) {
  document.addEventListener(name, show, { capture: true, passive: true });
}
forcedColors.addEventListener("change", hide);
