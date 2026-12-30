import { createElement, useMemo } from "react";
import dom from "linkedom/worker?raw";
import prototype from "./prototype.js?raw";
import renderer from "./renderer.js?raw";

export interface InteractivePreviewProps {
  html: string;
  title: string;
  width: number;
  height: number;
}

const policy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "worker-src blob:",
  "style-src 'unsafe-inline'",
  "img-src data:",
  "font-src data:",
  "media-src data:",
].join("; ");

function frameDocument(html: string) {
  // The trusted renderer never evaluates this string or passes it to an HTML parser.
  const input = JSON.stringify([
    "(() => {\n" + dom.slice(0, dom.lastIndexOf("export {")) + "\n" + prototype + "\n})();",
    html,
  ]).replaceAll("<", "\\u003c");
  return `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">
    <meta http-equiv="Content-Security-Policy" content="${policy}">
    <body>Interactive preview unavailable. Ask for a still or recording.
    <script>${renderer}\nrenderPreview(...${input});</script>`;
}

/** Keep the layout viewport at the prototype's target size. Scale in the parent. */
export function InteractivePreview({ html, title, width, height }: InteractivePreviewProps) {
  const srcDoc = useMemo(() => frameDocument(html), [html]);
  return createElement("iframe", {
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
