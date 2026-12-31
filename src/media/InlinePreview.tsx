import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import type { Annotation, Finding } from "../contracts";
import CommentLayer from "./CommentLayer";
import { position, rotateBox, type GestureOptions } from "./useCommentGesture";
import type { CommentControls } from "./index";
import { constrain, fitScale, initialView, magnify, type Size, type View } from "./layout";

export type Tool = "browse" | "draw" | "try";
export interface InlineActions {
  zoomBy: (factor: number) => void;
  pan: (dx: number, dy: number) => void;
  start: (area: boolean) => void;
}

interface Props extends Pick<Annotation, "variantId" | "assetId" | "screen" | "theme"> {
  children: ReactNode;
  ref?: Ref<InlineActions>;
  comments?: CommentControls;
  focus?: Finding["focus"];
  room: Size;
  size: Size;
  tool: Tool;
  onFinish: () => void;
  onMiss?: () => void;
  viewer?: Pick<GestureOptions, "zoom" | "onZoom" | "onPan"> & { turns: number };
  onScale?: (zoom: number) => void;
}

// Keep the evidence and ink in the same coordinate system. The live iframe
// retains its CSS viewport, while markers use fitted CSS pixels at 1×.
export function InlinePreview({
  ref,
  children,
  comments,
  focus,
  room,
  size,
  tool,
  onFinish,
  onMiss,
  viewer,
  onScale,
  variantId,
  assetId,
  screen,
  theme,
}: Props) {
  const content = useRef<HTMLDivElement>(null);
  const ink = useRef<HTMLDivElement>(null);
  const view = useRef(initialView);
  const [zoom, setZoom] = useState(1);
  const scale = fitScale(room, size, 0);
  const width = size.width * scale;
  const height = size.height * scale;
  const active = comments?.active;
  const selected =
    active?.assetId === assetId && active.variantId === variantId ? active : undefined;

  function apply(next: View) {
    const current = constrain(next, room, size);
    const { x, y, zoom } = current;
    content.current!.style.transform =
      zoom === 1 ? "" : `translate3d(${x}px,${y}px,0) scale(${zoom})`;
    if (zoom !== view.current.zoom) setZoom(zoom);
    view.current = current;
  }
  function pan(dx: number, dy: number) {
    const v = view.current;
    apply({ ...v, x: v.x + dx, y: v.y + dy });
  }
  function zoomAt(value: number, x?: number, y?: number) {
    const rect = content.current!.parentElement!.getBoundingClientRect();
    const center = {
      x: x === undefined ? 0 : x - rect.left - rect.width / 2,
      y: y === undefined ? 0 : y - rect.top - rect.height / 2,
    };
    apply(magnify(view.current, Math.min(4, value), center));
  }

  useLayoutEffect(() => onScale?.(zoom), [zoom, onScale]);
  useLayoutEffect(() => {
    const v = view.current;
    if (comments && !viewer) apply(v);
    else content.current!.style.removeProperty("transform");
  }, [room.width, room.height, width, height, !!comments, !!viewer]);
  useLayoutEffect(() => {
    if (viewer || !selected || !comments || view.current.zoom === 1) return;
    // A note tag may refer to a region outside the current crop.
    const { x, y, zoom } = view.current;
    const left = x + (selected.x - 0.5) * width * zoom;
    const top = y + (selected.y - 0.5) * height * zoom;
    if (
      left < -room.width / 2 ||
      left + selected.width * width * zoom > room.width / 2 ||
      top < -room.height / 2 ||
      top + selected.height * height * zoom > room.height / 2
    )
      apply(initialView);
  }, [selected?.id]);

  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => zoomAt(view.current.zoom * factor),
    pan,
    start(area) {
      if (!comments || !ink.current) return;
      const rect = ink.current.getBoundingClientRect();
      const stage = content.current!.parentElement!.getBoundingClientRect();
      const cx = stage.left + stage.width / 2;
      const cy = stage.top + stage.height / 2;
      const w = area ? Math.min(stage.width, rect.width) * 0.56 : 0;
      const h = area ? Math.min(stage.height, rect.height) * 0.14 : 0;
      const anchor = new DOMRect(cx - w / 2, cy - h / 2, w, h);
      comments.onOpen(
        {
          id: crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-"),
          text: "",
          offset: 0,
          assetId,
          variantId,
          screen,
          theme,
          ...rotateBox(
            {
              x: (anchor.left - rect.left) / rect.width,
              y: (anchor.top - rect.top) / rect.height,
              width: w / rect.width,
              height: h / rect.height,
            },
            (4 - (viewer?.turns ?? 0)) % 4,
          ),
        },
        anchor,
      );
      onFinish();
    },
  }));

  return (
    <div
      className="media-content"
      ref={content}
      data-dragging-surface={!!comments && (tool === "draw" || zoom > 1)}
    >
      {children}
      {focus && (
        <div
          className="finding-overlay"
          aria-hidden="true"
          style={viewer ? undefined : { width, height }}
        >
          <div
            className="finding-focus"
            style={
              {
                ...position(rotateBox(focus, viewer?.turns ?? 0)),
                "--focus-unit": (viewer ? 1 : 1 / zoom) + "px",
              } as CSSProperties
            }
          />
        </div>
      )}
      {comments && tool !== "try" && (
        <div ref={ink} className="media-ink" style={viewer ? undefined : { width, height }}>
          <CommentLayer
            comments={comments}
            variantId={variantId}
            assetId={assetId}
            screen={screen}
            theme={theme}
            tool={tool}
            expanded={!!viewer}
            turns={viewer?.turns ?? 0}
            zoom={viewer?.zoom ?? zoom}
            onZoom={viewer?.onZoom ?? zoomAt}
            onPan={viewer?.onPan ?? pan}
            onMiss={onMiss}
            onFinish={onFinish}
          />
        </div>
      )}
    </div>
  );
}
