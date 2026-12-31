import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Hand,
  Maximize,
  Minus,
  Plus,
  RotateCw,
  Sparkles,
  X,
} from "lucide-react";
import { Press } from "../web/controls";
import { supportsComments, useCommentTools } from "./CommentTools";
import { Evidence, label, Placeholder, ready } from "./Evidence";
import { InlinePreview } from "./InlinePreview";
import type { MediaStripProps } from "./index";
import type { Size } from "./layout";
import { usePreviewControls } from "./PreviewControls";
import { useStrip } from "./useStrip";
import { useViewer } from "./useViewer";
import { position, shortNames, VariantPicker } from "./VariantPicker";
import { useWalkthroughs } from "./Walkthroughs";
import "./media.css";

// Never project a finding onto a replacement screenshot or an After variant,
// even if a comparison happens to reuse the same file on both sides.
function findingFocus({ item, sourceFinding }: MediaStripProps, index: number, page: number) {
  if (page !== 0) return;
  if (item.kind === "finding" && index === 0) return item.finding?.focus;
  const variant = item.variants[index];
  if (
    item.kind === "change" &&
    variant.role === "before" &&
    sourceFinding?.kind === "finding" &&
    sourceFinding.id === item.sourceId &&
    sourceFinding.variants[0]?.artifacts[0]?.id === variant.artifacts[0]?.id
  )
    return sourceFinding.finding?.focus;
}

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
  const comments = kind !== "overview" ? props.comments : undefined;
  const mark = comments?.active;
  const { controls, register, recentScreens, theme, restore, state } = usePreviewControls(
    scope.theme,
    mark && comments?.onClose,
  );
  const assets = variants.map((variant, i) => variant.artifacts[frames[i] ?? 0]?.id);
  const captioned = variants.length > 1 || (kind === "concept" && !!onChoose) || !!suggestion;
  const reviewable = variants.map(
    (variant, i) =>
      !!comments && ready(variant) && supportsComments(variant.artifacts[frames[i] ?? 0]),
  );
  const {
    root,
    track,
    navigation,
    index,
    layout,
    scrollable,
    show,
    reveal,
    navigate,
    storyboard,
    compact,
  } = useStrip(
    {
      ...props,
      onActive(id) {
        if (mark && mark.variantId !== id) comments?.onClose();
        props.onActive(id);
      },
    },
    target,
    expanded,
    captioned,
  );
  const current = variants[index];
  const count = variants.length;
  const frame = frames[index] ?? 0;
  const live = variants.some(
    (variant, i) =>
      ((!expanded && !scrollable) || index === i) &&
      reviewable[i] &&
      variant.artifacts[frames[i] ?? 0].mime === "text/html",
  );
  const overview = kind === "overview" && !expanded;
  const detail = !expanded && !overview;
  const walkthroughs = useWalkthroughs(variants, recentScreens, index, reveal);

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
      const fallback =
        card?.querySelector<HTMLElement>(".media-expand") ??
        node.querySelector<HTMLElement>(".stage-commands .media-expand") ??
        track.current;
      const focus = origin && card?.contains(origin) ? origin : fallback;
      focus?.focus({ preventScroll: true });
    }
  }, [expanded]);

  // A full-resolution still may contain several image pixels per target CSS pixel.
  const viewerSize = sizes.get(current.artifacts[frame]?.id) ?? target;
  const viewer = useViewer(expanded ? JSON.stringify([current.id, frame]) : null, viewerSize);
  const inline = useCommentTools(
    (expanded ? live : reviewable[index] || live) ? comments : undefined,
    live,
    expanded ? viewer.ink.zoom : undefined,
    compact,
  );
  const trying = inline.tool === "try";

  // Only a newly selected tag navigates. Subsequent text/geometry edits must
  // leave the live preview, focus, and current crop alone.
  useLayoutEffect(() => {
    if (!mark) return;
    const i = variants.findIndex((v) => v.id === mark.variantId);
    const n = variants[i]?.artifacts.findIndex((a) => a.id === mark.assetId);
    if (i < 0 || n < 0) return;
    if ((frames[i] ?? 0) !== n) changeFrame(i, n);
    else show(i);
    restore(mark.screen, mark.theme);
    inline.finish();
  }, [mark?.id]);

  useLayoutEffect(() => {
    // Pressing a second still activates it on pointerdown. Keep an armed
    // image cursor through that change until the drag commits.
    if ((!live && (expanded || !reviewable[index] || trying)) || (live && inline.tool === "draw"))
      inline.finish();
  }, [expanded, index, frame, !!comments, live]);

  function open(i: number, element: HTMLElement | null) {
    if (mark) comments?.onClose();
    trigger.current = element;
    show(i);
    viewer.setPan(false);
    setExpanded(true);
  }
  function closeViewer() {
    if (mark) comments?.onClose();
    setExpanded(false);
  }
  function changeFrame(i: number, n: number) {
    if (!variants[i].artifacts[n]) return;
    if (mark?.variantId === variants[i].id && variants[i].artifacts[n].id !== mark.assetId)
      comments?.onClose();
    show(i);
    setFrames((previous) => {
      const updated = previous.slice();
      updated[i] = n;
      return updated;
    });
  }
  function keydown(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      (event.target as Element).closest("video,select")
    )
      return;
    const key = event.key;
    if (!expanded && inline.zoom > 1 && key.startsWith("Arrow")) return;
    if (expanded && event.shiftKey && key.startsWith("Arrow")) {
      viewer.move(
        key === "ArrowLeft" ? 60 : key === "ArrowRight" ? -60 : 0,
        key === "ArrowUp" ? 60 : key === "ArrowDown" ? -60 : 0,
      );
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(key))
      navigate(key, event.target as Element);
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
    else if (key === "Escape") {
      if (mark) comments?.onClose();
      else closeViewer();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const interactive =
    current.artifacts[frame] && !current.artifacts[frame].mime.startsWith("image/");
  const names = shortNames(variants);
  const switcher = (
    <VariantPicker
      variants={variants}
      displayName={names[index]}
      inline={detail}
      index={index}
      choices={choices}
      suggested={suggestion?.choices}
      show={show}
    />
  );
  // Keep actions tied to each card only when several previews are visible
  // together. A scrolling strip has one stationary set for the active card.
  const shared = detail && (scrollable || count === 1);
  function expandButton(i: number) {
    const name = label(variants[i]);
    return (
      ready(variants[i]) && (
        <button
          type="button"
          className="media-expand"
          aria-label={"Expand " + name}
          title={"Expand " + name}
          onClick={(event) => open(i, event.currentTarget)}
        >
          <Maximize />
        </button>
      )
    );
  }
  function choice(i: number) {
    const variant = variants[i];
    if (kind !== "concept" || !onChoose || !ready(variant)) return null;
    const selected = choices.includes(variant.id);
    return (
      <Press
        className="media-choice"
        label={label(variant)}
        pressed={selected}
        onPress={() => {
          show(i);
          onChoose(variant.id);
        }}
      >
        <span className="media-check">{selected && <Check />}</span>
        <span className="media-name">
          <span>{selected ? "Chosen" : "Choose"}</span>
          {expanded && suggestion?.choices.includes(variant.id) && (
            <small>
              <Sparkles /> Suggested
            </small>
          )}
        </span>
      </Press>
    );
  }
  const pagination = overview && scrollable && (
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
        className={detail ? "media-strip detail-strip" : "media-strip"}
        data-compact={detail && compact}
        data-footer={shared && captioned}
        role={expanded ? "dialog" : "region"}
        aria-label={expanded ? "Preview · " + title : "Screen previews"}
        onKeyDown={keydown}
        onCancel={(e) => {
          e.preventDefault();
          closeViewer();
        }}
      >
        {expanded && (
          <div className="media-tools">
            <button type="button" aria-label="Close viewer" onClick={closeViewer}>
              <X />
            </button>
            {switcher}
            <div className="media-zoom" hidden={!ready(current)}>
              {interactive && !live && (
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
        {expanded && controls([assets[index]], walkthroughs.settings(index).recentScreens, trying)}
        {detail && (
          <div className="stage-commands">
            {inline.tools}
            {controls(scrollable ? [assets[index]] : assets, recentScreens, trying, compact)}
            {inline.zoomControls}
            {shared && expandButton(index)}
          </div>
        )}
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
              liveOverview && asset?.mime === "text/html" && variant.walkthrough?.length;
            const pages = variant.artifacts.length;
            const selected = choices.includes(variant.id);
            const suggested = suggestion?.choices.includes(variant.id);
            const viewing = expanded && index === i;
            const available = ready(variant);
            const html = asset?.mime === "text/html";
            const settings = html ? state(asset.id) : undefined;
            const size = sizes.get(asset?.id);
            const editable =
              (!expanded || (viewing && html)) && reviewable[i] && (html ? settings : size)
                ? comments
                : undefined;
            const tool = html ? (trying ? "try" : "browse") : trying ? "browse" : inline.tool;
            const choose = kind === "concept" && onChoose && available;
            const caption = !available || count > 1 || choose || selected || suggested;
            const identity = detail && !shared && caption && (
              <span className="media-identity" title={name}>
                {count > 1 && <small>{position(i, count)}</small>}
                <strong>{names[i]}</strong>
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
                data-playing={overview && walkthroughs.active === i}
                onPointerDownCapture={() => {
                  if (editable && !scrollable && i !== index) show(i);
                }}
                hidden={expanded && !viewing}
                style={!expanded ? { width: layout.card } : undefined}
              >
                <div
                  className="media-plane"
                  ref={viewing ? viewer.plane : undefined}
                  data-pan={viewing && available && !live && (viewer.pan || !interactive)}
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
                    <InlinePreview
                      key={asset.id}
                      ref={i === index ? inline.preview : undefined}
                      comments={editable}
                      focus={size && findingFocus(props, i, page)}
                      variantId={variant.id}
                      assetId={asset.id}
                      {...settings}
                      room={layout}
                      size={html ? target : (size ?? target)}
                      tool={tool}
                      onFinish={inline.finish}
                      onMiss={html ? inline.miss : undefined}
                      viewer={viewing ? viewer.ink : undefined}
                      onScale={i === index ? inline.setZoom : undefined}
                    >
                      <div
                        className="media-surface"
                        inert={!!editable && html && tool !== "try"}
                        ref={viewing ? viewer.surface : undefined}
                        style={{
                          ...(viewing ? viewerSize : target),
                          scale: expanded ? undefined : layout.width / target.width,
                        }}
                      >
                        <Evidence
                          asset={asset}
                          url={assetUrl(asset.id)}
                          {...target}
                          {...(walkthrough ? walkthroughs.settings(i) : { recentScreens })}
                          register={register}
                          theme={theme}
                          visible={index === i || (!expanded && !scrollable)}
                          title={name + (pages > 1 ? " · Frame " + (page + 1) : "")}
                          expanded={expanded}
                          open={openPreview}
                          onSize={(size) => rememberSize(asset.id, size)}
                        />
                      </div>
                    </InlinePreview>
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
                          Frame {page + 1} of {pages}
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
                {kind === "concept" && identity}
                {!shared &&
                  (!expanded || (viewing && (walkthrough || choose || selected || suggested))) && (
                    <div className="media-caption">
                      {choose ? (
                        choice(i)
                      ) : overview ? (
                        <h2>{name}</h2>
                      ) : (
                        <>
                          {kind !== "concept" && identity}
                          {expanded && (selected || suggested) && (
                            <span className="media-name">
                              {selected && <span>Chosen</span>}
                              {suggested && (
                                <small>
                                  <Sparkles /> Suggested
                                </small>
                              )}
                            </span>
                          )}
                        </>
                      )}
                      {walkthrough ? walkthroughs.button(i) : null}
                      {!expanded && expandButton(i)}
                    </div>
                  )}
                {overview && <p className="direction-description">{variant.description}</p>}
              </div>
            );
          })}
        </div>
        {overview && (
          <div ref={navigation} className="overview-navigation">
            {pagination}
            {props.overviewAction}
          </div>
        )}
        {shared && captioned && (
          <div className="variant-commands">
            {switcher}
            {choice(index)}
          </div>
        )}
        {expanded && inline.tools}
      </dialog>
    </div>
  );
}
