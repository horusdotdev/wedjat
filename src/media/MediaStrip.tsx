import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Hand,
  Maximize,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import { Press } from "../web/controls";
import { Evidence, label, Placeholder, ready } from "./Evidence";
import type { MediaStripProps } from "./index";
import type { Size } from "./layout";
import { usePreviewControls } from "./PreviewControls";
import { useStrip } from "./useStrip";
import { useViewer } from "./useViewer";
import "./media.css";

export default function MediaStrip(props: MediaStripProps) {
  const { item } = props;
  if (!item.variants.length)
    return (
      <div className="media-area">
        <div role="status">No previews yet</div>
      </div>
    );
  return <Comparison key={JSON.stringify([item.id, item.revision])} {...props} />;
}

function Comparison(props: MediaStripProps) {
  const {
    item: { variants, scope, kind, title, suggestion },
    choices,
    onChoose,
    assetUrl,
  } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [sizes, setSizes] = useState(new Map<string, Size>());
  // A sibling still may be a 2x/3x capture. Never use its pixel dimensions
  // as the CSS viewport of a live overview.
  const liveOverview =
    kind === "overview" && variants.some((v) => v.artifacts[0]?.mime === "text/html");
  const first = liveOverview ? undefined : variants.find(ready)?.artifacts[0];
  const natural = first && sizes.get(first.id);
  function rememberSize(id: string, size: Size) {
    if (size.width && size.height)
      setSizes((old) => (old.has(id) ? old : new Map(old).set(id, size)));
  }
  const fallback =
    scope.orientation === "landscape" ? { width: 812, height: 375 } : { width: 375, height: 812 };
  const source = natural ?? fallback;
  const target = {
    width:
      scope.width ??
      (scope.height
        ? Math.round((scope.height * source.width) / source.height) || 1
        : source.width),
    height:
      scope.height ??
      (scope.width ? Math.round((scope.width * source.height) / source.width) || 1 : source.height),
  };
  const [frames, setFrames] = useState<number[]>([]);
  const [replays, setReplays] = useState<{ count: number; screens: string[] }[]>([]);
  const { controls, register, recentScreens, theme } = usePreviewControls(scope.theme);
  // Replay just this direction from its starting screen. A subsequent
  // explicit screen choice applies to the whole comparison again.
  const screensFor = (i: number) => (replays[i]?.screens === recentScreens ? [] : recentScreens);
  const assets = variants.map((variant, i) => variant.artifacts[frames[i] ?? 0]?.id);
  const comparisonControls = controls(assets);
  const { root, track, navigation, index, layout, scrollable, show, storyboard } = useStrip(
    props,
    target,
    expanded,
    !!comparisonControls,
  );
  const current = variants[index];
  const count = variants.length;
  const frame = frames[index] ?? 0;
  const overview = kind === "overview" && !expanded;

  // Keep the entire strip in the same DOM tree. Promoting it to the top layer
  // preserves iframe navigation, video playback, and storyboard positions.
  useLayoutEffect(() => {
    const node = dialog.current!;
    if (expanded) {
      node.showModal();
    } else if (node.open) {
      node.close();
      const origin = trigger.current;
      const card = track.current?.children[index];
      const fallback = card?.querySelector<HTMLElement>(".media-expand") ?? track.current;
      const focus = origin && card?.contains(origin) ? origin : fallback;
      focus?.focus({ preventScroll: true });
    }
  }, [expanded]);

  // A full-resolution still may contain several image pixels per target CSS pixel.
  const viewerSize = sizes.get(current.artifacts[frame]?.id) ?? target;
  const viewer = useViewer(expanded ? current.id : null, viewerSize);

  function open(i: number, element: HTMLElement | null) {
    trigger.current = element;
    show(i);
    viewer.setPan(false);
    setExpanded(true);
  }
  function changeFrame(i: number, n: number) {
    if (!variants[i].artifacts[n]) return;
    show(i);
    setFrames((previous) => {
      const updated = previous.slice();
      updated[i] = n;
      return updated;
    });
  }
  function keydown(event: KeyboardEvent) {
    if (
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.target as Element).closest("video,select")
    )
      return;
    const key = event.key;
    if (expanded && event.shiftKey && key.startsWith("Arrow")) {
      viewer.move(
        key === "ArrowLeft" ? 60 : key === "ArrowRight" ? -60 : 0,
        key === "ArrowUp" ? 60 : key === "ArrowDown" ? -60 : 0,
      );
    } else if (key === "ArrowLeft" || key === "ArrowRight") {
      show((index + (key === "ArrowLeft" ? -1 : 1) + count) % count, true);
    } else if (key === "Home" || key === "End") show(key === "Home" ? 0 : count - 1, true);
    else if (key === "PageDown" || key === "PageUp")
      changeFrame(index, frame + (key === "PageDown" ? 1 : -1));
    else if (!expanded) {
      if (key === "Enter" && event.target === track.current && ready(current))
        open(index, track.current);
      else return;
    } else if (key === "+" || key === "=") viewer.zoom(1.5);
    else if (key === "-") viewer.zoom(1 / 1.5);
    else if (key === "0") viewer.zoom("fit");
    else if (key === "1") viewer.zoom("actual");
    else if (key === "r" || key === "R") viewer.rotate();
    else if (key === "Escape") setExpanded(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const interactive =
    current.artifacts[frame] && !current.artifacts[frame].mime.startsWith("image/");
  const switcher = (
    <div className="media-switcher">
      {count > 1 ? (
        <>
          <button
            type="button"
            aria-label="Previous variant"
            onClick={() => show((index + count - 1) % count, true)}
          >
            <ChevronLeft />
          </button>
          <select
            aria-label="Variant"
            value={current.id}
            onChange={(e) => show(e.currentTarget.selectedIndex, true)}
          >
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {label(variant)}
                {suggestion?.choices.includes(variant.id) && " · Suggested"}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Next variant"
            onClick={() => show((index + 1) % count, true)}
          >
            <ChevronRight />
          </button>
        </>
      ) : (
        <strong>
          {label(current)}
          {suggestion?.choices.includes(current.id) && " · Suggested"}
        </strong>
      )}
    </div>
  );

  const pagination = scrollable && (
    <div className="media-pages">
      {count <= 7
        ? variants.map((variant, i) => (
            <button
              type="button"
              key={variant.id}
              aria-current={index === i}
              aria-label={"Show " + label(variant)}
              aria-description={suggestion?.choices.includes(variant.id) ? "Suggested" : undefined}
              onClick={() => show(i, true)}
            >
              {suggestion?.choices.includes(variant.id) ? <Sparkles /> : <span />}
            </button>
          ))
        : switcher}
    </div>
  );

  return (
    <div ref={root} className="media-area">
      <dialog
        ref={dialog}
        className="media-strip"
        role={expanded ? "dialog" : "region"}
        aria-label={expanded ? "Preview · " + title : "Screen previews"}
        onKeyDown={keydown}
        onCancel={(e) => {
          e.preventDefault();
          setExpanded(false);
        }}
      >
        {expanded && (
          <div className="media-tools">
            <button type="button" aria-label="Close viewer" onClick={() => setExpanded(false)}>
              <X />
            </button>
            {switcher}
            <div className="media-zoom" hidden={!ready(current)}>
              {interactive && (
                <button
                  type="button"
                  aria-label="Pan preview"
                  title="Pan preview"
                  aria-pressed={viewer.pan}
                  onClick={() => viewer.setPan(!viewer.pan)}
                >
                  <Hand />
                </button>
              )}
              <button
                type="button"
                aria-label="Rotate clockwise"
                title="Rotate clockwise (R)"
                onClick={viewer.rotate}
              >
                <RotateCw />
              </button>
              <button
                type="button"
                aria-label="Actual size (100%)"
                aria-keyshortcuts="1"
                title="Actual size (1)"
                ref={viewer.actual}
                onClick={() => viewer.zoom("actual")}
              >
                100%
              </button>
              <button type="button" aria-label="Zoom out" onClick={() => viewer.zoom(1 / 1.5)}>
                <Minus />
              </button>
              <button
                type="button"
                aria-label="Fit to window"
                ref={viewer.percent}
                title="Fit to window (0)"
                aria-keyshortcuts="0"
                onClick={() => viewer.zoom("fit")}
              >
                Fit
              </button>
              <button type="button" aria-label="Zoom in" onClick={() => viewer.zoom(1.5)}>
                <Plus />
              </button>
            </div>
          </div>
        )}
        {/* The walkthrough opens directly on the product. State and theme
            shortcuts remain available in the expanded viewer. */}
        {!overview &&
          (expanded || scrollable
            ? controls([assets[index]], screensFor(index))
            : comparisonControls)}
        <div
          ref={track}
          className={overview ? "media-track overview-track" : "media-track"}
          data-scrollable={scrollable}
          tabIndex={!expanded ? 0 : -1}
          role="group"
          aria-label="Compare previews"
          style={
            !expanded
              ? {
                  gap: layout.gap,
                  paddingInline: scrollable ? `calc(50% - ${layout.card / 2}px)` : 12,
                }
              : undefined
          }
        >
          {variants.map((variant, i) => {
            const name = label(variant);
            const page = frames[i] ?? 0;
            const asset = variant.artifacts[page];
            const walkthrough =
              kind === "overview" && asset?.mime === "text/html" ? variant.walkthrough : undefined;
            const pages = variant.artifacts.length;
            const selected = choices.includes(variant.id);
            const suggested = suggestion?.choices.includes(variant.id);
            const viewing = expanded && index === i;
            const available = ready(variant);
            const choose = kind === "concept" && onChoose && available;
            const caption = !available || count > 1 || choose || suggested;
            const description = (
              <span className="media-name">
                <span>{name}</span>
                {suggested && (
                  <small>
                    <Sparkles /> Suggested
                  </small>
                )}
              </span>
            );
            const openPreview = () => open(i, document.activeElement as HTMLElement);
            return (
              <div
                key={variant.id}
                className="media-card"
                role="group"
                aria-label={name}
                aria-description={
                  overview && asset?.mime === "text/html"
                    ? "Interactive"
                    : suggested
                      ? "Suggested"
                      : undefined
                }
                data-suggested={suggested}
                hidden={expanded && !viewing}
                style={!expanded ? { width: layout.card } : undefined}
              >
                <div
                  className="media-plane"
                  ref={viewing ? viewer.plane : undefined}
                  data-pan={viewing && available && (viewer.pan || !interactive)}
                  style={
                    !expanded
                      ? {
                          width: layout.width,
                          height: layout.height,
                          borderRadius: Math.min(
                            target.height > 1.5 * target.width ? layout.width * 0.11 : 12,
                            32,
                          ),
                        }
                      : undefined
                  }
                >
                  {available ? (
                    <div
                      className="media-surface"
                      ref={viewing ? viewer.surface : undefined}
                      style={{
                        ...(viewing ? viewerSize : target),
                        scale: expanded ? undefined : layout.width / target.width,
                      }}
                    >
                      <Evidence
                        key={asset.id}
                        asset={asset}
                        url={assetUrl(asset.id)}
                        {...target}
                        walkthrough={walkthrough}
                        replay={replays[i]?.count ?? 0}
                        register={register}
                        recentScreens={screensFor(i)}
                        theme={theme}
                        visible={index === i || (!expanded && !scrollable)}
                        title={name + (pages > 1 ? " · Frame " + (page + 1) : "")}
                        expanded={expanded}
                        open={openPreview}
                        onSize={(size) => rememberSize(asset.id, size)}
                      />
                    </div>
                  ) : (
                    <Placeholder variant={variant} />
                  )}
                </div>
                {storyboard && (!expanded || pages > 1) && (
                  <div className="media-frames">
                    {available && pages > 1 && (
                      <>
                        <button
                          type="button"
                          aria-label={"Previous frame · " + name}
                          disabled={page === 0}
                          onClick={() => changeFrame(i, page - 1)}
                        >
                          <ChevronLeft />
                        </button>
                        <span aria-live="polite">
                          {page + 1} / {pages}
                        </span>
                        <button
                          type="button"
                          aria-label={"Next frame · " + name}
                          disabled={page === pages - 1}
                          onClick={() => changeFrame(i, page + 1)}
                        >
                          <ChevronRight />
                        </button>
                      </>
                    )}
                  </div>
                )}
                {!expanded && (
                  <div className="media-caption">
                    {choose ? (
                      <Press
                        className="media-choice"
                        label={name}
                        pressed={selected}
                        onPress={() => {
                          show(i);
                          onChoose(variant.id);
                        }}
                      >
                        <span className="media-check">{selected && <Check />}</span>
                        {description}
                      </Press>
                    ) : overview ? (
                      <h2>{name}</h2>
                    ) : (
                      caption && <strong title={name}>{description}</strong>
                    )}
                    {walkthrough?.length ? (
                      <button
                        type="button"
                        aria-label={"Replay walkthrough · " + name}
                        title={"Replay " + name + " from the start"}
                        onClick={() =>
                          setReplays((prior) => {
                            const next = [...prior];
                            next[i] = { count: (prior[i]?.count ?? 0) + 1, screens: recentScreens };
                            return next;
                          })
                        }
                      >
                        <RotateCcw />
                      </button>
                    ) : null}
                    {available && (
                      <button
                        type="button"
                        className="media-expand"
                        aria-label={"Expand " + name}
                        title={"Expand " + name}
                        onClick={openPreview}
                      >
                        <Maximize />
                        {!caption && !overview && "Expand"}
                      </button>
                    )}
                  </div>
                )}
                {overview && <p className="direction-description">{variant.description}</p>}
              </div>
            );
          })}
        </div>
        {overview ? (
          <div ref={navigation} className="overview-navigation">
            {pagination}
            {props.overviewAction}
          </div>
        ) : (
          pagination
        )}
      </dialog>
    </div>
  );
}
