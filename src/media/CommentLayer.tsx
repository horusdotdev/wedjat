import { useEffectEvent, useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import type { Annotation } from "../contracts";
import type { CommentControls } from "./index";
import {
  anchorRect,
  position,
  rotateBox,
  useCommentGesture,
  type GestureOptions,
} from "./useCommentGesture";
import "./comment-layer.css";

interface Props extends GestureOptions {
  comments: CommentControls;
  turns: number;
  onFinish: () => void;
}

const corners = { nw: "top left", ne: "top right", sw: "bottom left", se: "bottom right" };

export default function CommentLayer(props: Props) {
  const { comments, variantId, assetId, screen, theme, zoom, tool, turns, expanded, onFinish } =
    props;
  const { annotations, active } = comments;
  const layer = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const matches = (mark: Annotation) =>
    mark.assetId === assetId &&
    mark.variantId === variantId &&
    mark.screen === screen &&
    mark.theme === theme;
  const editing = active && matches(active) ? active : undefined;
  const projected = useMemo(
    () => editing && { ...editing, ...rotateBox(editing, turns) },
    [editing, turns],
  );
  const marks =
    active && !annotations.some((mark) => mark.id === active.id)
      ? [...annotations, active]
      : annotations;

  function open(mark: Annotation) {
    comments.onOpen(mark, anchorRect(layer.current!, rotateBox(mark, turns)));
  }

  useCommentGesture(layer, ghost, props, projected, (selection) => {
    const box = rotateBox(selection, (4 - turns) % 4);
    if (editing) return open({ ...editing, ...box });
    const id = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-");
    open({ id, variantId, assetId, screen, theme, text: "", offset: 0, ...box });
    onFinish();
  });

  // Transforms change the client rect without triggering ResizeObserver.
  const previous = useRef<DOMRect | null>(null);
  const measure = useEffectEvent(() => {
    if (!projected || !layer.current) return;
    const rect = anchorRect(layer.current, projected);
    const last = previous.current;
    if (
      last &&
      last.x === rect.x &&
      last.y === rect.y &&
      last.width === rect.width &&
      last.height === rect.height
    )
      return;
    previous.current = rect;
    comments.onAnchor(rect);
  });
  useLayoutEffect(() => {
    if (!editing) return;
    const observer = new ResizeObserver(measure);
    observer.observe(layer.current!);
    const content = layer.current!.closest(expanded ? ".media-plane" : ".media-content");
    const pan = new MutationObserver(measure);
    if (content) pan.observe(content, { attributeFilter: ["style"] });
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      previous.current = null;
      pan.disconnect();
      observer.disconnect();
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [editing?.id, expanded]);
  useLayoutEffect(() => {
    measure();
  });

  return (
    <div
      ref={layer}
      className="comment-layer"
      data-tool={tool}
      data-zoomed={zoom > 1}
      style={{ "--comment-unit": expanded ? 1 : 1 / zoom } as CSSProperties}
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (active && event.target === event.currentTarget) comments.onClose();
      }}
    >
      {marks.map((saved, index) => {
        const selected = editing?.id === saved.id;
        const mark = selected ? editing : saved;
        if (!matches(mark)) return null;
        const number = index + 1;
        const label = (mark.width ? "area " : "pin ") + number;
        return (
          <div
            className="comment-mark"
            key={mark.id}
            data-active={selected}
            data-point={!mark.width}
            style={position(rotateBox(mark, turns))}
            // A stationary touch can synthesize a mouse press on the new pin
            // after pointerup has already focused the floating editor.
            onMouseDown={selected ? (event) => event.preventDefault() : undefined}
          >
            <button
              type="button"
              className="comment-target"
              data-adjust={selected ? "move" : undefined}
              aria-label={selected ? "Move " + label + " with arrow keys" : "Edit " + label}
              aria-description={mark.text || undefined}
              title={mark.text}
              onClick={() => {
                if (selected) return;
                open(mark);
                onFinish();
              }}
            >
              <span className="comment-badge" aria-hidden="true">
                {number}
              </span>
            </button>
            {selected &&
              !!mark.width &&
              Object.entries(corners).map(([corner, name]) => (
                <button
                  key={corner}
                  type="button"
                  className="comment-handle"
                  data-adjust={corner}
                  aria-label={`Resize ${name} of area ${number} with arrow keys`}
                />
              ))}
          </div>
        );
      })}
      <div hidden ref={ghost} className="comment-mark comment-ghost" aria-hidden="true">
        <span className="comment-badge">{annotations.length + 1}</span>
      </div>
    </div>
  );
}
