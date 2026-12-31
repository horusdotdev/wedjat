export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface View extends Point {
  zoom: number;
  turns: number;
}

export const initialView: View = { x: 0, y: 0, zoom: 1, turns: 0 };
const maxZoom = 6;

// Reserve the caption, then fit as many full-size alternatives as possible.
// A small reduction is worthwhile if it eliminates the need to scroll.
export function compareLayout(
  room: Size,
  target: Size,
  count: number,
  storyboard: boolean,
  caption = true,
) {
  const gap = Math.min(48, Math.max(16, room.width * 0.036));
  const available = Math.max(1, room.width - 24);
  const height = Math.max(96, room.height - 24 - (caption ? 64 : 0) - (storyboard ? 44 : 0));
  const ratio = target.width / target.height;
  const full = Math.min(available, height * ratio, Math.max(260, target.width));
  const even = (available - gap * (count - 1)) / Math.max(1, count);
  // Leave room for per-card controls when several variants fit together.
  const minimum = Math.min(storyboard || count > 7 ? 196 : 168, available);
  const fits = even >= Math.max(minimum, full * 0.9) || count < 2;
  // Shared picker and choice take one row. Fit individual captions under
  // side-by-side previews with room for their names.
  const width = fits
    ? Math.min(even, full, count > 1 ? Math.max(96, height - 12) * ratio : full)
    : Math.min(Math.max(1, room.width - Math.max(70, 2 * gap + 24)), full);
  const card = Math.max(width, minimum);
  return { gap, fits, card, width, height: width / ratio };
}

export function fitScale(room: Size, target: Size, turns: number) {
  const { width, height } = turns % 2 ? { width: target.height, height: target.width } : target;
  return Math.min(room.width / width, room.height / height);
}

export function constrain(view: View, room: Size, target: Size): View {
  const scale = fitScale(room, target, view.turns) * view.zoom;
  const limit = (offset: number, size: number, edge: number) => {
    const bound = Math.max(0, (size * scale - edge) / 2);
    return !bound ? 0 : Math.max(-bound, Math.min(bound, offset));
  };
  return {
    ...view,
    x: limit(view.x, view.turns % 2 ? target.height : target.width, room.width),
    y: limit(view.y, view.turns % 2 ? target.width : target.height, room.height),
  };
}

// The point under the pointer stays under it, even as the pinch midpoint moves.
export function magnify(view: View, next: number, from: Point, to = from, native = 1): View {
  // Always include both Fit and 100%, even for a very long screenshot.
  const zoom = Math.min(Math.max(maxZoom, native), Math.max(Math.min(1, native), next));
  return {
    ...view,
    zoom,
    x: to.x - ((from.x - view.x) * zoom) / view.zoom,
    y: to.y - ((from.y - view.y) * zoom) / view.zoom,
  };
}

export function reframe(view: View, target: Size, before: Size, after: Size, rotate = false): View {
  const turns = (view.turns + Number(rotate)) % 4;
  const previous = fitScale(before, target, view.turns);
  const next = fitScale(after, target, turns);
  const actual = view.zoom !== 1 && Math.abs(view.zoom * previous - 1) < 0.00001;
  const ratio = actual ? 1 : next / previous;
  return constrain(
    {
      ...view,
      turns,
      zoom: actual ? 1 / next : view.zoom,
      x: (rotate ? -view.y : view.x) * ratio,
      y: (rotate ? view.x : view.y) * ratio,
    },
    after,
    target,
  );
}
