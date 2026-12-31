import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import {
  ChevronDown,
  Crosshair,
  MapPin,
  MessageSquare,
  Minus,
  Plus,
  Pointer,
  Scan,
} from "lucide-react";
import type { Asset } from "../contracts";
import type { CommentControls } from "./index";
import type { InlineActions, Tool } from "./InlinePreview";

export function supportsComments(asset?: Asset) {
  return (
    !!asset &&
    ["text/html", "image/png", "image/jpeg", "image/webp", "image/avif"].includes(asset.mime)
  );
}

export function useCommentTools(
  comments: CommentControls | undefined,
  live: boolean,
  viewerZoom: number | undefined,
  compact: boolean,
) {
  const expanded = viewerZoom !== undefined;
  const [tip, setTip] = useState<"missed" | "gesture" | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  function showTip(next: typeof tip) {
    clearTimeout(timeout.current);
    setTip(next);
    if (next) timeout.current = setTimeout(() => setTip(null), 3600);
  }
  useEffect(() => {
    setTip(null);
    return () => clearTimeout(timeout.current);
  }, [live, expanded]);
  const preview = useRef<InlineActions>(null);
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<Tool>("browse");
  const trying = tool === "try";
  const drawing = tool === "draw";
  function finish() {
    showTip(null);
    setTool("browse");
  }
  function change(next: Tool, explain = false) {
    if (comments?.active) comments.onClose();
    showTip(explain ? "gesture" : null);
    setTool(next);
  }
  function zoomBy(factor: number) {
    preview.current?.zoomBy(factor);
  }
  function start(close: () => void, area: boolean) {
    // Release the dialog's focus trap before the floating field takes focus.
    flushSync(close);
    preview.current?.start(area);
  }
  useEffect(() => {
    if (!comments) return;
    function keyboard(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        !(e.target instanceof Element) ||
        e.target.closest('input,textarea,select,video,[contenteditable],[role="textbox"]') ||
        (expanded
          ? !e.target.closest("dialog.media-strip[open]")
          : document.querySelector('dialog[open],[role="dialog"],[aria-modal="true"]'))
      )
        return;
      const key = e.key.toLowerCase();
      if (key === "escape" && (comments?.active || trying || drawing)) change("browse");
      else if (key === "c" && live && !e.repeat && !e.shiftKey) change("browse");
      else if (trying) return;
      else if (expanded && !["t", "p", "a"].includes(key)) return;
      else if (key === "+" || key === "=") zoomBy(1.5);
      else if (key === "-") zoomBy(1 / 1.5);
      else if (key === "0") zoomBy(0);
      else if (zoom > 1 && key.startsWith("arrow")) {
        const step = e.shiftKey ? 120 : 48;
        preview.current?.pan(
          key === "arrowleft" ? step : key === "arrowright" ? -step : 0,
          key === "arrowup" ? step : key === "arrowdown" ? -step : 0,
        );
      } else if (comments?.active || e.repeat || e.shiftKey) return;
      else if (key === "c" && !live) setTool(drawing ? "browse" : "draw");
      else if (key === "t" && live) change("try");
      else if (key === "p" || key === "a") preview.current?.start(key === "a");
      else return;
      e.preventDefault();
      e.stopPropagation();
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  });

  const missed = tip === "missed";
  const hint = trying
    ? "Interact"
    : live
      ? missed
        ? "Tap Try to interact"
        : (viewerZoom ?? zoom) > 1
          ? "Hold to pin or drag to pan"
          : "Hold to comment"
      : drawing
        ? "Click to pin or drag to outline"
        : "Press C to comment";
  const guide = (
    <span className="comment-hint" role="status" data-missed={missed}>
      {live || drawing ? (
        hint
      ) : (
        <>
          <span>{hint}</span>
          <span>Hold to pin or drag to outline</span>
        </>
      )}
    </span>
  );
  const zoomButtons = (
    <div role="group" aria-label="Zoom" className="inline-zoom">
      <button
        type="button"
        aria-label="Zoom out"
        disabled={zoom <= 1}
        onClick={() => zoomBy(1 / 1.5)}
      >
        <Minus />
      </button>
      <button
        type="button"
        aria-label="Reset zoom"
        title="Reset zoom (0)"
        onClick={() => zoomBy(0)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" aria-label="Zoom in" disabled={zoom >= 4} onClick={() => zoomBy(1.5)}>
        <Plus />
      </button>
    </div>
  );
  const zoomControls =
    comments &&
    !expanded &&
    (compact ? (
      <DialogTrigger>
        <Button
          className="zoom-trigger"
          aria-label="Zoom controls"
          aria-description={Math.round(zoom * 100) + "%"}
        >
          {Math.round(zoom * 100)}%
        </Button>
        <Popover className="zoom-popover" placement="bottom">
          <Dialog aria-label="Zoom controls">{zoomButtons}</Dialog>
        </Popover>
      </DialogTrigger>
    ) : (
      zoomButtons
    ));
  const tools = comments && (
    <div className="comment-tools">
      {(expanded || (live && tip) || drawing) && guide}
      <div role="group" aria-label="Interaction">
        {live ? (
          <button
            type="button"
            aria-pressed={!trying}
            aria-keyshortcuts="C"
            aria-description="Hold to pin or hold then drag to outline. P to place a pin, A to outline an area."
            title="Comment (C) · Place a pin (P) · Outline an area (A)"
            onClick={() => change("browse", true)}
          >
            <MessageSquare /> Comment
          </button>
        ) : (
          <DialogTrigger>
            <Button
              aria-label="Comment"
              aria-pressed="true"
              aria-keyshortcuts="C"
              aria-description={hint}
            >
              Comment <ChevronDown />
            </Button>
            <Popover className="comment-options-popover" placement="top start">
              <Dialog aria-label="Comment options">
                {({ close }) => (
                  <>
                    <Button
                      onPress={() => {
                        close();
                        change(drawing ? "browse" : "draw");
                      }}
                    >
                      <Crosshair />
                      {drawing ? "Cancel cursor" : "Click or drag"}
                      <kbd>C</kbd>
                    </Button>
                    <Button onPress={() => start(close, false)}>
                      <MapPin />
                      Place a pin<kbd>P</kbd>
                    </Button>
                    <Button onPress={() => start(close, true)}>
                      <Scan />
                      Outline an area<kbd>A</kbd>
                    </Button>
                  </>
                )}
              </Dialog>
            </Popover>
          </DialogTrigger>
        )}
        {live && (
          <button
            type="button"
            aria-pressed={trying}
            aria-keyshortcuts="T"
            title="Try the prototype (T)"
            onClick={() => change("try")}
          >
            <Pointer />
            Try
          </button>
        )}
      </div>
    </div>
  );
  return {
    tools,
    zoomControls,
    tool,
    preview,
    finish,
    setZoom,
    zoom,
    miss: () => showTip("missed"),
  };
}
