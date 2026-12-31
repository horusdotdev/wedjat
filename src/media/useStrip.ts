import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { MediaStripProps } from "./index";
import { compareLayout, type Size } from "./layout";

function align(track: HTMLElement, index: number, smooth = false) {
  const card = track.children[index] as HTMLElement | undefined;
  if (!card) return;
  const left = card.offsetLeft + (card.offsetWidth - track.clientWidth) / 2;
  track.scrollTo({
    left,
    behavior:
      smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant",
  });
}

// Keep the full viewport visible with enough room for the heading and a
// short explanation. Longer text scrolls independently within each card.
function overviewLayout(room: Size, target: Size, count: number) {
  const gap = 32;
  const even = room.width / count - gap;
  const fits = count === 1 || even >= 268;
  const limit = Math.max(1, fits ? even : room.width - gap);
  const height = Math.max(96, room.height - 122);
  const ratio = target.width / target.height;
  const width = Math.min(limit, height * ratio, Math.max(260, target.width));
  const card = Math.min(limit, Math.max(340, width));
  return { gap: fits ? gap : room.width - card, fits, card, width, height: width / ratio };
}

export function useStrip(
  { item: { variants, kind }, activeId, choices, onActive }: MediaStripProps,
  target: Size,
  expanded: boolean,
  caption: boolean,
) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const navigation = useRef<HTMLDivElement>(null);
  const [navigationHeight, setNavigationHeight] = useState(0);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [last, setLast] = useState(choices[0]);
  const index = Math.max(
    0,
    variants.findIndex((v) => v.id === (activeId ?? last)),
  );
  const count = variants.length;
  const storyboard = variants.some((v) => v.artifacts.length > 1);
  const overview = kind === "overview";
  // Keep the strip centered while swiping between interactive and static cards.
  const layout = overview
    ? overviewLayout({ ...room, height: room.height - navigationHeight }, target, count)
    : compareLayout(
        { width: room.width, height: room.height - 60 },
        target,
        count,
        storyboard,
        caption,
      );
  const scrollable = !expanded && !layout.fits;
  const animate = useRef(false);
  const focusControl = useRef<string | null>(null);

  function show(next: number, smooth = false) {
    const variant = variants[next];
    if (!variant) return;
    if (next === index) {
      if (scrollable && track.current) align(track.current, next, smooth);
      return;
    }
    // Long smooth scrolls can take over a second for large review sets.
    animate.current = smooth && Math.abs(next - index) === 1;
    setLast(variant.id);
    onActive(variant.id);
  }

  function reveal(next: number) {
    show(next);
    // A long description scrolls the card itself. Restore the whole preview
    // before asking the renderer to start its visibility-gated clock.
    track.current?.children[next]?.scrollTo({ top: 0, behavior: "instant" });
  }

  function navigate(key: string, origin: Element) {
    const row = track.current!;
    const card = origin.closest(".media-card");
    // On wide screens several cards are visible. Start from the focused one.
    const from = card ? Array.from(row.children).indexOf(card) : index;
    const next =
      key === "Home"
        ? 0
        : key === "End"
          ? count - 1
          : (from + (key === "ArrowLeft" ? -1 : 1) + count) % count;
    if (card) {
      const control = [
        ".media-expand",
        ".media-choice",
        ".media-playback",
        "img[role=button]",
        ".media-frames button:first-child",
        ".media-frames button:last-child",
      ].find((selector) => origin.matches(selector));
      focusControl.current = control ?? ".media-expand";
    } else if (origin.matches(".media-pages > button")) {
      (origin.parentElement!.children[next] as HTMLElement).focus({ preventScroll: true });
    }
    if (overview) row.children[next].scrollTop = 0;
    show(next, true);
    if (next === index) focusDestination();
  }

  function focusDestination() {
    const selector = focusControl.current;
    focusControl.current = null;
    const row = track.current;
    if (!selector || !row) return;
    const card = row.children[index];
    const target =
      card.querySelector<HTMLElement>(selector + ":not(:disabled)") ??
      card.querySelector<HTMLElement>(".media-expand") ??
      row;
    target.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const node = navigation.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setNavigationHeight(node.offsetHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [expanded]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setRoom({ width, height });
    });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (scrollable && track.current) align(track.current, index, animate.current);
    focusDestination();
    animate.current = false;
  }, [scrollable, index, layout.card, layout.gap, room.width]);

  const settle = useEffectEvent((next: number) => {
    if (scrollable && next !== index) show(next);
  });
  const step = useEffectEvent((delta: number) => {
    const next = index + Math.sign(delta);
    if (!variants[next]) return false;
    show(next, true);
    return true;
  });

  // Native inertia and scroll snap own touch and trackpad gestures. Mouse drags
  // temporarily disable snapping so the content follows the pointer directly.
  useLayoutEffect(() => {
    const row = track.current;
    if (!scrollable || !row) return;
    let timeout: ReturnType<typeof setTimeout>;
    let drag: { id: number; x: number; left: number; started: boolean } | undefined;
    const nearest = () => Math.round(row.scrollLeft / (layout.card + layout.gap));

    function scroll() {
      clearTimeout(timeout);
      if (!drag?.started) timeout = setTimeout(() => settle(nearest()), 120);
    }
    function down(e: PointerEvent) {
      if (
        e.pointerType !== "mouse" ||
        e.button !== 0 ||
        (e.target as Element).closest(
          "button,video,.direction-description,[data-dragging-surface=true]",
        )
      )
        return;
      drag = { id: e.pointerId, x: e.clientX, left: row!.scrollLeft, started: false };
    }
    function move(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId || !(e.buttons & 1)) return;
      const delta = drag.x - e.clientX;
      if (!drag.started) {
        if (Math.abs(delta) < 5) return;
        drag.started = true;
        row!.setPointerCapture(e.pointerId);
        row!.style.scrollSnapType = "none";
        clearTimeout(timeout);
      }
      row!.scrollLeft = drag.left + delta;
    }
    function end(e: PointerEvent) {
      if (drag?.id !== e.pointerId) return;
      const started = drag.started;
      drag = undefined;
      if (!started) return;
      const next = nearest();
      row!.style.removeProperty("scroll-snap-type");
      align(row!, next, true);
      scroll();
    }
    function wheel(event: WheelEvent) {
      const card = overview && (event.target as Element).closest(".media-card");
      const description = card && card.querySelector(".direction-description");
      if (
        (card && card.scrollHeight > card.clientHeight) ||
        (description && description.scrollHeight > description.clientHeight) ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.shiftKey ||
        event.deltaX ||
        !event.deltaY ||
        (!event.deltaMode && Math.abs(event.deltaY) < 45)
      )
        return;
      if (step(event.deltaY)) event.preventDefault();
    }
    row.addEventListener("scroll", scroll);
    row.addEventListener("pointerdown", down);
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", end);
    row.addEventListener("lostpointercapture", end);
    row.addEventListener("pointercancel", end);
    row.addEventListener("wheel", wheel, { passive: false });
    return () => {
      clearTimeout(timeout);
      row.style.removeProperty("scroll-snap-type");
      row.removeEventListener("scroll", scroll);
      row.removeEventListener("pointerdown", down);
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", end);
      row.removeEventListener("lostpointercapture", end);
      row.removeEventListener("pointercancel", end);
      row.removeEventListener("wheel", wheel);
    };
  }, [scrollable, layout.card, layout.gap, overview]);
  return {
    root,
    track,
    navigation,
    index,
    layout,
    scrollable,
    show,
    reveal,
    navigate,
    storyboard,
    compact: room.width < 600,
  };
}
