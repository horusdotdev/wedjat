import { useLayoutEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { Variant } from "../contracts";
import { label } from "./Evidence";

type Run = {
  state: "idle" | "playing" | "paused" | "ended";
  replay: number;
  screensAtReplay?: string[];
};

const action = { idle: "Play", playing: "Pause", paused: "Resume", ended: "Replay" };

// Each revision owns one run per direction. Pausing never replaces the live
// frame. Replay alone resets its prototype and restores the starting screen.
export function useWalkthroughs(
  variants: Variant[],
  recentScreens: string[],
  current: number,
  reveal: (index: number) => void,
) {
  const [runs, setRuns] = useState<Run[]>(() => variants.map(() => ({ state: "idle", replay: 0 })));
  const active = runs.findIndex((run) => run.state === "playing");

  useLayoutEffect(() => {
    if (active < 0) return;
    function pause() {
      setRuns((prev) => prev.map((run, i) => (i === active ? { ...run, state: "paused" } : run)));
    }
    if (current !== active) return pause();
    function visibility() {
      if (document.hidden) pause();
    }
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [current, active]);

  function toggle(index: number) {
    if (active !== index) reveal(index);
    setRuns((prev) =>
      prev.map((run, i) => {
        if (run.state === "playing") return { ...run, state: "paused" };
        if (i !== index) return run;
        if (run.state === "ended")
          return { state: "playing", replay: run.replay + 1, screensAtReplay: recentScreens };
        return { ...run, state: "playing" };
      }),
    );
  }

  function button(i: number) {
    const variant = variants[i];
    if (!variant.walkthrough?.length) return null;
    const { state } = runs[i];
    const name = action[state] + " walkthrough · " + label(variant);
    const Icon = state === "playing" ? Pause : state === "ended" ? RotateCcw : Play;
    return (
      <button
        type="button"
        className="media-playback"
        aria-label={name}
        title={name}
        onClick={() => toggle(i)}
      >
        <Icon fill={state === "ended" ? "none" : "currentColor"} />
        {state !== "idle" && <span role="status">{action[state]}</span>}
      </button>
    );
  }

  function settings(i: number) {
    const { state, replay, screensAtReplay } = runs[i];
    return {
      walkthrough: variants[i].walkthrough,
      playing: state === "playing",
      replay,
      // Later explicit screen choices apply to all directions again.
      recentScreens: screensAtReplay === recentScreens ? [] : recentScreens,
      onWalkthroughEnd: () =>
        setRuns((prev) => prev.map((run, j) => (i === j ? { ...run, state: "ended" } : run))),
    };
  }

  return { active, button, settings };
}
