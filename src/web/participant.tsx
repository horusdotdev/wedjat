import { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { currentScreen, readOptions } from "../media/PreviewControls";
import type { InteractivePreviewProps } from "../isolation";

type Target = { width?: number; height?: number; theme?: "dark" | "light" };
type Artifact =
  | { src: string }
  | {
      Preview: typeof import("../isolation").InteractivePreview;
      props: Omit<InteractivePreviewProps, "width" | "height">;
    };

function viewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

function Screen({ artifact, target }: { artifact: Artifact; target: Target }) {
  const [room, resize] = useState(viewport);
  useLayoutEffect(() => {
    const fit = () => resize(viewport());
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const width = target.width ?? room.width;
  const height = target.height ?? room.height;
  const scale = Math.min(1, room.width / width, room.height / height);
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        overflow: "hidden",
        background: target.theme === "dark" ? "#000" : "#fff",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width,
          height,
          transform: `translate(-50%, -50%) scale(${scale})`,
        }}
      >
        {"src" in artifact ? (
          <img
            alt=""
            src={artifact.src}
            draggable={false}
            style={{ display: "block", width, height, objectFit: "contain" }}
          />
        ) : (
          <artifact.Preview {...artifact.props} width={width} height={height} />
        )}
      </div>
    </div>
  );
}

export async function present(
  token: string,
  controller: AbortController,
  container: HTMLElement,
  unavailable: () => void,
) {
  const { signal } = controller;
  if (signal.aborted) return;
  async function request(method: "GET" | "HEAD") {
    const response = await fetch("./api/participant", {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(method === "HEAD" ? 5000 : 30000)]),
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
      cache: "no-store",
      mode: "same-origin",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throw new Error();
    return response;
  }

  const response = await request("GET");
  const type = response.headers.get("content-type")?.split(";")[0];
  const theme = response.headers.get("X-Theme");
  const target: Target = {
    width: Number(response.headers.get("X-Width")) || undefined,
    height: Number(response.headers.get("X-Height")) || undefined,
    theme: theme === "light" || theme === "dark" ? theme : undefined,
  };
  let artifact: Artifact;
  if (type === "application/octet-stream") {
    const [html, { InteractivePreview }] = await Promise.all([
      response.text(),
      import("../isolation"),
    ]);
    if (signal.aborted) return;
    const options = readOptions(html);
    artifact = {
      Preview: InteractivePreview,
      props: {
        html,
        title: "",
        quiet: true,
        screen: currentScreen(options, []),
        theme: options.themed ? (target.theme ?? "light") : undefined,
      },
    };
  } else if (type && ["image/png", "image/jpeg", "image/webp", "image/avif"].includes(type)) {
    const blob = await response.blob();
    if (signal.aborted) return;
    const src = URL.createObjectURL(blob);
    signal.addEventListener("abort", () => URL.revokeObjectURL(src), { once: true });
    const still = new Image();
    still.src = src;
    await still.decode();
    if (signal.aborted) return;
    const ratio = still.naturalWidth / still.naturalHeight;
    target.width ??= target.height ? target.height * ratio : still.naturalWidth;
    target.height ??= target.width / ratio;
    artifact = { src };
  } else throw new Error();

  const root = createRoot(container);
  let timer: ReturnType<typeof setTimeout>;
  let checking = false;
  function schedule() {
    timer = setTimeout(check, 3000);
  }
  async function check() {
    clearTimeout(timer);
    if (document.hidden) {
      container.hidden = true;
      return;
    }
    if (checking || signal.aborted) return;
    checking = true;
    try {
      await request("HEAD");
      if (signal.aborted || document.hidden) return;
      container.hidden = false;
      schedule();
    } catch {
      if (signal.aborted) return;
      controller.abort();
      unavailable();
    } finally {
      checking = false;
    }
  }
  signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
      root.unmount();
    },
    { once: true },
  );
  document.addEventListener("visibilitychange", check, { signal });
  container.hidden = document.hidden;
  root.render(<Screen artifact={artifact} target={target} />);
  schedule();
}
