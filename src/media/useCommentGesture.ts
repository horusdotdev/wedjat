import { useEffectEvent, useLayoutEffect, type RefObject } from "react";
import type { Annotation } from "../contracts";
import type { Point, Size } from "./layout";

export interface GestureOptions extends Pick<
  Annotation,
  "variantId" | "assetId" | "screen" | "theme"
> {
  tool: "browse" | "draw";
  expanded: boolean;
  onMiss?: () => void;
  zoom: number;
  onZoom: (value: number, x: number, y: number) => void;
  onPan: (dx: number, dy: number) => void;
}

type Box = Point & Size;
type LayerRef = RefObject<HTMLDivElement | null>;
const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n));
const holdMs = 450;
const slop = 8;

// Marks are stored in the original screen coordinates. Keep handles and
// keyboard movement aligned with the viewport through quarter turns.
export function rotateBox(box: Box, turns: number): Box {
  let { x, y, width, height } = box;
  for (let i = 0; i < turns; i++) {
    [x, y, width, height] = [clamp(1 - y - height, 1 - height), x, height, width];
  }
  return { x, y, width, height };
}

export function position({ x, y, width, height }: Box) {
  return {
    left: x * 100 + "%",
    top: y * 100 + "%",
    width: width * 100 + "%",
    height: height * 100 + "%",
  };
}

export function anchorRect(layer: HTMLElement, box: Box) {
  const rect = layer.getBoundingClientRect();
  return new DOMRect(
    rect.x + box.x * rect.width,
    rect.y + box.y * rect.height,
    box.width * rect.width,
    box.height * rect.height,
  );
}

// Keep minimum sizes and motion thresholds in viewport pixels at every zoom.
function outline(start: Point, end: Point, rect: DOMRect, area: boolean): Box {
  const x = clamp((start.x - rect.left) / rect.width);
  const y = clamp((start.y - rect.top) / rect.height);
  if (!area) return { x, y, width: 0, height: 0 };
  const right = clamp((end.x - rect.left) / rect.width);
  const bottom = clamp((end.y - rect.top) / rect.height);
  const width = Math.max(clamp(38 / rect.width), Math.abs(right - x));
  const height = Math.max(clamp(38 / rect.height), Math.abs(bottom - y));
  return {
    x: clamp(end.x < start.x ? x - width : x, 1 - width),
    y: clamp(end.y < start.y ? y - height : y, 1 - height),
    width,
    height,
  };
}

function adjust(box: Box, action: string, rect: DOMRect, dx: number, dy: number): Box {
  dx /= rect.width;
  dy /= rect.height;
  const { x, y, width, height } = box;
  if (action === "move") {
    return { x: clamp(x + dx, 1 - width), y: clamp(y + dy, 1 - height), width, height };
  }
  const minW = Math.min(width, 38 / rect.width);
  const minH = Math.min(height, 38 / rect.height);
  const left = action.includes("w") ? clamp(x + dx, x + width - minW) : x;
  const top = action.includes("n") ? clamp(y + dy, y + height - minH) : y;
  return {
    x: left,
    y: top,
    width: action.includes("e") ? Math.max(minW, clamp(width + dx, 1 - x)) : x + width - left,
    height: action.includes("s") ? Math.max(minH, clamp(height + dy, 1 - y)) : y + height - top,
  };
}

export function useCommentGesture(
  layer: LayerRef,
  ghost: LayerRef,
  options: GestureOptions,
  active: Annotation | undefined,
  commit: (box: Box) => void,
) {
  const { tool, variantId, assetId, screen, theme, expanded } = options;
  const current = useEffectEvent(() => options);
  const finish = useEffectEvent(commit);

  useLayoutEffect(() => {
    const root = layer.current!;
    const preview = ghost.current!;
    const points = new Map<number, Point>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let selection: { start: Point; rect: DOMRect; action: string; area: boolean } | undefined;
    let pinch: { distance: number; zoom: number } | undefined;
    let start: Point;
    const target = root.querySelector<HTMLElement>('[data-active="true"]');

    function clearSelection() {
      clearTimeout(timer);
      timer = undefined;
      preview.hidden = true;
      if (selection && target && active) Object.assign(target.style, position(active));
      selection = undefined;
    }
    function cancel() {
      clearSelection();
      for (const id of points.keys()) {
        if (root.hasPointerCapture(id)) root.releasePointerCapture(id);
      }
      points.clear();
      pinch = undefined;
    }
    function paint(point: Point) {
      if (!selection) return;
      const { action, start, rect } = selection;
      const dx = point.x - start.x,
        dy = point.y - start.y;
      if (active && target) {
        const box = adjust(active, action, rect, dx, dy);
        Object.assign(target.style, position(box));
        return box;
      }
      if (Math.hypot(dx, dy) >= (action === "draw" ? 5 : slop)) selection.area = true;
      const box = outline(start, point, rect, selection.area);
      Object.assign(preview.style, position(box));
      preview.dataset.point = String(!selection.area);
      preview.hidden = false;
      return box;
    }
    function down(event: PointerEvent) {
      if (event.button !== 0 || points.size >= 2) return;
      const button = (event.target as Element).closest("button");
      const action = button?.dataset.adjust;
      const { zoom } = current();
      const browsing = !action && tool === "browse";
      if (!points.size) {
        if (!event.isPrimary) return;
        if ((button || active) && !action) return;
      }
      const point = { x: event.clientX, y: event.clientY };
      points.set(event.pointerId, point);
      root.setPointerCapture(event.pointerId);
      if (points.size === 2) {
        clearSelection();
        const [a, b] = Array.from(points.values());
        pinch = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom };
        return;
      }
      start = point;
      const rect = root.getBoundingClientRect();
      if (!rect.width || !rect.height) return cancel();
      if (!browsing) {
        selection = { start, rect, action: action ?? tool, area: false };
        if (!action) paint(start);
      } else {
        timer = setTimeout(() => {
          timer = undefined;
          selection = { start, rect, action: "hold", area: false };
          paint(start);
        }, holdMs);
      }
    }
    function move(event: PointerEvent) {
      const prev = points.get(event.pointerId);
      if (!prev) return;
      if (event.pointerType === "mouse" && !(event.buttons & 1)) return cancel();
      const point = { x: event.clientX, y: event.clientY };
      points.set(event.pointerId, point);
      // A held pointer belongs to the outline, even over a swipeable strip.
      if (selection) {
        event.stopPropagation();
        return paint(point);
      }
      const { zoom, onPan, onZoom } = current();
      if (pinch) {
        const other = Array.from(points.values()).find((p) => p !== point)!;
        const distance = Math.hypot(point.x - other.x, point.y - other.y);
        onZoom(
          (pinch.zoom * distance) / pinch.distance,
          (prev.x + other.x) / 2,
          (prev.y + other.y) / 2,
        );
        onPan((point.x - prev.x) / 2, (point.y - prev.y) / 2);
      } else {
        if (timer !== undefined) {
          if (Math.hypot(point.x - start.x, point.y - start.y) < slop) {
            event.stopPropagation();
            return;
          }
          clearSelection();
          if (zoom > 1) onPan(point.x - start.x, point.y - start.y);
        } else if (zoom > 1) onPan(point.x - prev.x, point.y - prev.y);
      }
    }
    function end(event: PointerEvent) {
      if (!points.delete(event.pointerId)) return;
      if (event.type !== "pointerup") return cancel();
      if (pinch) {
        pinch = undefined;
        return;
      }
      if (
        timer !== undefined &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) < slop
      )
        current().onMiss?.();
      const box = paint({ x: event.clientX, y: event.clientY });
      cancel();
      if (box && (!active || start.x !== event.clientX || start.y !== event.clientY)) finish(box);
    }
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape" && points.size) {
        event.preventDefault();
        event.stopPropagation();
        return cancel();
      }
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        points.size ||
        !event.key.startsWith("Arrow")
      )
        return;
      const action = (event.target as HTMLElement).dataset?.adjust;
      if (!action || !root.contains(event.target as Node)) return;
      if (!active) return;
      event.preventDefault();
      event.stopPropagation();
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      finish(adjust(active, action, root.getBoundingClientRect(), dx, dy));
    }
    function wheel(event: WheelEvent) {
      const { zoom, onZoom, onPan } = current();
      if (points.size) return;
      const unit = event.deltaMode ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        onZoom(zoom * Math.exp(-event.deltaY * unit * 0.012), event.clientX, event.clientY);
      } else if (zoom > 1) onPan(-event.deltaX * unit, -event.deltaY * unit);
      else return;
      event.preventDefault();
      event.stopPropagation();
    }

    const controller = new AbortController();
    const { signal } = controller;
    // A second finger can land in the gutter or on another preview.
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (points.size && !root.contains(event.target as Node)) cancel();
      },
      { signal, capture: true },
    );
    root.addEventListener("pointerdown", down, { signal });
    root.addEventListener("pointermove", move, { signal });
    root.addEventListener("pointerup", end, { signal });
    root.addEventListener("pointercancel", end, { signal });
    root.addEventListener("lostpointercapture", end, { signal });
    if (!expanded) root.addEventListener("wheel", wheel, { signal, passive: false });
    // Browser pan permissions are fixed at touchstart. Claim a touchmove only
    // after a hold or second finger, leaving fast swipes to native scroll snap.
    root.addEventListener(
      "touchmove",
      (event) => {
        if ((selection || pinch) && event.cancelable) event.preventDefault();
      },
      { signal, passive: false },
    );
    window.addEventListener("keydown", keydown, { signal, capture: true });
    window.addEventListener("blur", cancel, { signal });
    document.addEventListener("visibilitychange", cancel, { signal });
    return () => {
      controller.abort();
      cancel();
    };
  }, [layer, ghost, tool, variantId, assetId, screen, theme, active, expanded]);
}
