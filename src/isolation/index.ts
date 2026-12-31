import {
  createElement,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import dom from "linkedom/worker?raw";
import prototype from "./prototype.js?raw";
import renderer from "./renderer.js?raw";
import type { WalkthroughStep } from "../contracts";

export interface InteractivePreviewProps {
  html: string;
  title: string;
  width: number;
  height: number;
  screen?: string;
  theme?: "light" | "dark";
  quiet?: boolean;
  walkthrough?: WalkthroughStep[];
  playing?: boolean;
  expanded?: boolean;
  onWalkthroughEnd?: () => void;
}

// A classic blob worker works in opaque origins. LinkeDOM's standalone bundle
// has one trailing ESM export. Keep its lexical bindings out of the guest global.
const workerSource =
  "(() => {\n" + dom.replace(/export \{[^}]*\};?\s*$/, "") + "\n" + prototype + "\n})();";
function frameDocument(html: string, quiet?: boolean, walkthrough?: WalkthroughStep[]) {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `script-src 'nonce-${nonce}' 'unsafe-eval'`,
    "worker-src blob:",
    "style-src 'unsafe-inline'",
    "img-src data:",
    "font-src data:",
    "media-src data:",
  ].join("; ");

  // The trusted renderer never evaluates this string or passes it to an HTML parser.
  const input = JSON.stringify([workerSource, html, quiet, walkthrough]).replaceAll("<", "\\u003c");
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">
    <meta http-equiv="Content-Security-Policy" content="${policy}">
    <body>${quiet ? "" : "Interactive preview unavailable. Ask for a still or recording."}
    <script nonce="${nonce}">${renderer}\nrenderPreview(...${input});</script>`;
}

/** Keep the layout viewport at the prototype's target size. Scale in the parent. */
export function InteractivePreview({
  html,
  title,
  width,
  height,
  screen,
  theme,
  quiet,
  walkthrough,
  playing = false,
  expanded = false,
  onWalkthroughEnd,
}: InteractivePreviewProps) {
  // The host keys frames by revision and replay. Pin its immutable steps
  // across feedback snapshots so a new array never reloads a live frame.
  const [steps] = useState(walkthrough);
  const srcDoc = useMemo(() => frameDocument(html, quiet, steps), [html, quiet, steps]);
  const ref = useRef<HTMLIFrameElement>(null);
  const [visible, setVisible] = useState(false);
  const configure = useCallback(() => {
    // Opaque origins require "*". Send only public display parameters, never credentials.
    ref.current?.contentWindow?.postMessage(
      { type: "wedjat", screen, theme, visible: visible || expanded, playing },
      "*",
    );
  }, [screen, theme, visible, expanded, playing]);
  useEffect(configure, [configure]);
  const ended = useEffectEvent(() => onWalkthroughEnd?.());
  useEffect(() => {
    if (!steps?.length) return;
    function receive({ source, data }: MessageEvent) {
      if (
        source &&
        source === ref.current?.contentWindow &&
        data?.type === "wedjat-walkthrough" &&
        data.state === "ended"
      )
        ended();
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [steps]);
  useEffect(() => {
    if (!steps?.length) return;
    // Expanded previews can be deliberately zoomed beyond this threshold.
    // The host selects exactly one visible direction in the viewer.
    const observer = new IntersectionObserver(
      // Entering and leaving fullscreen can queue multiple crossings in one frame.
      (entries) => setVisible(entries[entries.length - 1].intersectionRatio >= 0.6),
      { threshold: 0.6 },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [steps]);
  return createElement("iframe", {
    ref,
    onLoad: configure,
    title,
    width,
    height,
    srcDoc,
    sandbox: "allow-scripts",
    referrerPolicy: "no-referrer",
    allow:
      "camera 'none'; microphone 'none'; geolocation 'none'; fullscreen 'none'; payment 'none'; clipboard-read 'none'; clipboard-write 'none'",
    style: { display: "block", border: 0, width, height },
  });
}
