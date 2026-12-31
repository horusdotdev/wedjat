import { memo, useEffect, useRef, useState } from "react";
import { CircleAlert, Clock3, RefreshCw } from "lucide-react";
import type { Asset, Variant } from "../contracts";
import type { InteractivePreviewProps } from "../isolation";
import type { Size } from "./layout";
import { currentScreen, readOptions, type PrototypeSettings } from "./PreviewControls";

export function label(variant: Variant) {
  const role = variant.role === "after" ? "After" : variant.role === "before" ? "Before" : "";
  return role && role.toLowerCase() !== variant.title.toLowerCase()
    ? role + " · " + variant.title
    : variant.title;
}

export function ready(variant: Variant) {
  return (!variant.status || variant.status === "ready") && variant.artifacts.length > 0;
}

export function Placeholder({ variant }: { variant: Variant }) {
  const failed = variant.status === "failed";
  return (
    <div className="media-message" role="status">
      {failed ? <CircleAlert /> : <Clock3 />}
      <strong>{failed ? "Preview failed" : "Preview pending"}</strong>
      {variant.producer && <span>{variant.producer}</span>}
    </div>
  );
}

type PreviewProps = Size &
  PrototypeSettings &
  Pick<InteractivePreviewProps, "walkthrough" | "playing" | "onWalkthroughEnd" | "expanded"> & {
    url: string;
    title: string;
    replay?: number;
  };

interface LoadedPrototype {
  Preview: typeof import("../isolation").InteractivePreview;
  html: string;
  options: ReturnType<typeof readOptions>;
}

// Load the renderer only for HTML and keep the live frame stable across edits.
const Prototype = memo(function Prototype({
  id,
  url,
  width,
  height,
  title,
  register,
  recentScreens,
  theme,
  walkthrough,
  replay,
  playing,
  expanded,
  onWalkthroughEnd,
}: PreviewProps & { id: string }) {
  const [data, setData] = useState<LoadedPrototype>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const [response, { InteractivePreview }] = await Promise.all([
          fetch(url, { signal: controller.signal, redirect: "error" }),
          import("../isolation"),
        ]);
        if (!response.ok) throw new Error("Preview unavailable");
        const html = await response.text();
        if (controller.signal.aborted) return;
        const options = readOptions(html);
        register(id, options);
        setData({ Preview: InteractivePreview, html, options });
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [id, url, attempt, register]);
  if (failed)
    return (
      <LoadError
        onRetry={() => {
          setFailed(false);
          retry((n) => n + 1);
        }}
      />
    );
  if (!data)
    return (
      <div className="media-message" role="status">
        Loading preview…
      </div>
    );
  return (
    <data.Preview
      key={replay}
      walkthrough={walkthrough}
      playing={playing}
      expanded={expanded}
      onWalkthroughEnd={onWalkthroughEnd}
      html={data.html}
      width={width}
      height={height}
      title={title}
      screen={currentScreen(data.options, recentScreens)}
      theme={data.options.themed ? theme : undefined}
    />
  );
});

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="media-message" role="alert">
      <CircleAlert />
      <strong>Couldn’t load preview</strong>
      <button type="button" onClick={onRetry}>
        <RefreshCw />
        Retry
      </button>
    </div>
  );
}

interface EvidenceProps extends PreviewProps {
  asset: Asset;
  visible: boolean;
  expanded: boolean;
  open: () => void;
  onSize: (size: Size) => void;
}

export function Evidence({
  asset,
  url,
  width,
  height,
  title,
  visible,
  expanded,
  open,
  onSize,
  ...settings
}: EvidenceProps) {
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!visible) video.current?.pause();
  }, [visible]);
  if (failed) return <LoadError onRetry={() => setFailed(false)} />;
  if (asset.mime === "text/html")
    return (
      <Prototype
        id={asset.id}
        url={url}
        width={width}
        height={height}
        title={title}
        expanded={expanded && visible}
        {...settings}
      />
    );
  if (asset.mime.startsWith("video/")) {
    return (
      <video
        ref={video}
        aria-label={title}
        src={url}
        playsInline
        controls
        preload="metadata"
        onError={() => setFailed(true)}
        onLoadedMetadata={({ currentTarget }) =>
          onSize({ width: currentTarget.videoWidth, height: currentTarget.videoHeight })
        }
      />
    );
  }
  if (asset.mime === "image/svg+xml")
    return (
      <div className="media-message" role="status">
        SVG previews are unavailable. Ask for a PNG.
      </div>
    );
  if (!asset.mime.startsWith("image/"))
    return <div className="media-message">Unsupported preview</div>;
  return (
    <img
      alt={title}
      src={url}
      draggable={false}
      onError={() => setFailed(true)}
      onLoad={({ currentTarget }) =>
        onSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })
      }
      {...(!expanded && {
        role: "button",
        "aria-label": "Open image · " + title,
        tabIndex: 0,
        onClick: open,
        onKeyDown: (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            open();
          }
        },
      })}
    />
  );
}
