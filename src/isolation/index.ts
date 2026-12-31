import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  replay?: boolean;
}

// A classic blob worker works in opaque origins. LinkeDOM's standalone bundle
// has one trailing ESM export. Keep its lexical bindings out of the guest global.
const workerSource =
  "(() => {\n" + dom.replace(/export \{[^}]*\};?\s*$/, "") + "\n" + prototype + "\n})();";
function frameDocument(
  html: string,
  quiet?: boolean,
  walkthrough?: WalkthroughStep[],
  replay?: boolean,
) {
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
  const input = JSON.stringify([workerSource, html, quiet, walkthrough, replay]).replaceAll(
    "<",
    "\\u003c",
  );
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
  replay,
}: InteractivePreviewProps) {
  // The host keys frames by revision and replay. Pin its immutable steps
  // across feedback snapshots so a new array never reloads a live frame.
  const [steps] = useState(walkthrough);
  const srcDoc = useMemo(
    () => frameDocument(html, quiet, steps, replay),
    [html, quiet, steps, replay],
  );
  const ref = useRef<HTMLIFrameElement>(null);
  const visible = useRef(false);
  const configure = useCallback(() => {
    // Opaque origins require "*". Send only public display parameters, never credentials.
    ref.current?.contentWindow?.postMessage(
      { type: "wedjat", screen, theme, visible: visible.current },
      "*",
    );
  }, [screen, theme]);
  useEffect(configure, [configure]);
  useEffect(() => {
    if (!steps?.length) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible.current = entry.intersectionRatio >= 0.6;
        configure();
      },
      { threshold: 0.6 },
    );
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [steps, configure]);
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
