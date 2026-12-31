import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Trash2, Undo2, X } from "lucide-react";
import type { Annotation, Item } from "../contracts";
import type { CommentControls } from "../media";
import type { NoteEditorHandle } from "./NoteEditor";
import { itemKey, sameFeedback, type Review } from "./review";
import "./comments.css";

interface Editing {
  key: string;
  index: number;
  mark: Annotation;
  original?: Annotation;
  anchor?: DOMRect;
}

// The field may temporarily be empty. Clearing it only drops a new pin.
// Removing an existing comment takes an explicit delete.
function savedMark({ mark, original }: Editing) {
  const text = mark.text.trim();
  return text ? { ...mark, text } : original;
}

// Refreshes can insert tags or edit text ahead of the open comment. Follow
// an existing tag by identity. For a new pin use the caret index only to
// break ties between tags at the same text offset.
function locate(draft: Editing, marks: Annotation[], note: string) {
  let index = marks.findIndex((a) => a.id === draft.mark.id);
  let offset = marks[index]?.offset ?? Math.min(note.length, draft.mark.offset);
  if (index < 0) {
    if (/^[\uDC00-\uDFFF]$/.test(note.charAt(offset))) offset--;
    index = Math.min(draft.index, marks.length);
    while (index > 0 && marks[index - 1].offset > offset) index--;
    while (index < marks.length && marks[index].offset < offset) index++;
  }
  if (index === draft.index && offset === draft.mark.offset) return draft;
  return {
    ...draft,
    index,
    mark: { ...draft.mark, offset },
    original: draft.original && { ...draft.original, offset },
  };
}

export function useComments(
  session: Review,
  item: Item | undefined,
  note: RefObject<NoteEditorHandle | null>,
  paused: boolean,
  announce: (message: string) => void,
) {
  const [draft, setDraft] = useState<Editing>();
  const key = item && itemKey(item);
  const reply = item && session.reply(item);
  const annotations = reply?.annotations ?? [];
  const editing =
    !paused && draft && draft.key === key
      ? locate(draft, annotations, reply?.note ?? "")
      : undefined;
  const close = useCallback(() => setDraft(undefined), []);
  useLayoutEffect(() => {
    if (draft && !editing) close();
  }, [draft, editing, close]);

  const onAnchor = useCallback((anchor: DOMRect) => {
    setDraft((current) => {
      if (!current) return current;
      const r = current.anchor;
      if (
        r &&
        r.x === anchor.x &&
        r.y === anchor.y &&
        r.width === anchor.width &&
        r.height === anchor.height
      )
        return current;
      return { ...current, anchor };
    });
  }, []);

  function update(mark?: Annotation) {
    if (!item || !editing) return;
    const reply = session.reply(item);
    const marks = reply.annotations?.slice() ?? [];
    const current = locate(editing, marks, reply.note ?? "");
    const { index } = current;
    const exists = marks[index]?.id === editing.mark.id;
    // Compare against the version being edited, even if a refresh replaced
    // the server draft while the floating field had focus.
    const expected = savedMark(current);
    if (
      !sameFeedback(
        { annotations: expected ? [expected] : [] },
        { annotations: exists ? [marks[index]] : [] },
      )
    ) {
      close();
      announce("This comment changed. Open the latest tag to edit it.");
      return;
    }
    const next = mark && { ...current, mark: { ...mark, offset: current.mark.offset } };
    const saved = next && savedMark(next);
    if (exists) marks.splice(index, 1);
    if (saved) {
      if (marks.length >= 64) {
        close();
        announce("A note can have up to 64 comments.");
        return;
      }
      marks.splice(index, 0, saved);
    }
    session.edit(item, { note: reply.note, annotations: marks });
    setDraft(next);
  }

  function open(mark: Annotation, anchor?: DOMRect) {
    if (!item || !key || paused) return;
    if (editing?.mark.id === mark.id) {
      // Moving a marker must not reset its text, input focus or undo point.
      const { x, y, width, height } = mark;
      update({ ...editing.mark, x, y, width, height });
      if (anchor) onAnchor(anchor);
      return;
    }
    const index = annotations.findIndex((a) => a.id === mark.id);
    if (index >= 0) {
      const original = annotations[index];
      setDraft({ key, index, mark: original, original, anchor });
    } else if (annotations.length >= 64) {
      announce("A note can have up to 64 comments.");
    } else {
      const insertion = note.current?.insertion();
      const offset = insertion?.offset ?? session.reply(item).note?.length ?? 0;
      setDraft({
        key,
        index: insertion?.index ?? annotations.length,
        mark: { ...mark, offset },
        anchor,
      });
    }
  }

  const comments: CommentControls | undefined = item && {
    // Number an empty marker at its future insertion point, but wait
    // for words before inserting it in the note or persisting it.
    annotations:
      editing && !annotations.some((a) => a.id === editing.mark.id)
        ? annotations.toSpliced(editing.index, 0, editing.mark)
        : annotations,
    active: editing?.mark,
    onOpen: open,
    onClose: close,
    onAnchor,
  };

  function editTag(id: string) {
    const tag = annotations.find((a) => a.id === id);
    if (tag) open(tag);
  }

  const popover = editing && (
    <CommentPopover
      key={editing.mark.id}
      editing={editing}
      change={(text) => update({ ...editing.mark, text })}
      undo={() => {
        update(editing.original);
        close();
      }}
      remove={() => update()}
      close={close}
    />
  );
  // A native modal makes everything outside it inert, including the note editor.
  const viewer = popover && document.querySelector("dialog.media-strip[open]");
  return { comments, editTag, popover: viewer ? createPortal(popover, viewer) : popover };
}

// A layout viewport can extend underneath the software keyboard. Keep the
// input inside the visible part, close to the selection but clear of it.
function position(node: HTMLElement, anchor?: DOMRect) {
  const viewport = window.visualViewport;
  const x = (viewport?.offsetLeft ?? 0) + 12;
  const y = (viewport?.offsetTop ?? 0) + 12;
  const width = (viewport?.width ?? window.innerWidth) - 24;
  const height = (viewport?.height ?? window.innerHeight) - 24;
  node.style.maxWidth = width + "px";
  const { offsetWidth: w, offsetHeight: h } = node;
  const box = anchor ?? new DOMRect(x + width / 2, y + height / 2);
  const midX = box.x + box.width / 2;
  const midY = box.y + box.height / 2;
  const gap = 22;
  const right = box.right + gap;
  const left = box.left - gap - w;
  const side = width > 720 && (right + w <= x + width || left >= x);
  const above = !side && box.bottom + gap + h > y + height && midY > y + height / 2;
  node.toggleAttribute("data-above", above);
  const offsetX = side ? (right + w <= x + width ? right : left) : midX - w / 2;
  const offsetY = side ? midY - 28 : above ? box.top - gap - h : box.bottom + gap;
  node.style.left = Math.round(Math.max(x, Math.min(x + width - w, offsetX))) + "px";
  node.style.top = Math.round(Math.max(y, Math.min(y + height - h, offsetY))) + "px";
}

function CommentPopover({
  editing,
  change,
  undo,
  remove,
  close,
}: {
  editing: Editing;
  change: (text: string) => void;
  undo: () => void;
  remove: () => void;
  close: () => void;
}) {
  const { original, mark, anchor, index } = editing;
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const node = root.current!;
    const place = () => position(node, anchor);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(node);
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [anchor]);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    // The marker is earlier than the popover in DOM order. Bring tabbing
    // through its handles back to the field without abandoning a blank pin.
    function adjustKey(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        !(event.target instanceof Element) ||
        !event.target.matches(".comment-layer button[data-adjust]")
      )
        return;
      if (event.key !== "Tab" && event.key !== "Enter") return;
      // Safari's standard Tab order can skip buttons, including corners.
      const sibling = event.shiftKey
        ? event.target.previousElementSibling
        : event.target.nextElementSibling;
      const next =
        event.key === "Tab" && sibling instanceof HTMLButtonElement ? sibling : input.current;
      event.preventDefault();
      next?.focus({ preventScroll: true });
    }
    function dismiss(event: Event) {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        root.current?.contains(target) ||
        target.closest(".comment-layer button, .media-ink, .inline-zoom")
      )
        return;
      close();
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    document.addEventListener("keydown", adjustKey, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
      document.removeEventListener("keydown", adjustKey, true);
    };
  }, [close]);
  const dirty = original && !sameFeedback({ annotations: [original] }, { annotations: [mark] });
  return (
    <div
      ref={root}
      className="comment-popover"
      role="group"
      aria-label={"Edit comment " + (index + 1)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (
          event.key === "Tab" &&
          event.shiftKey &&
          event.target === input.current &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey
        ) {
          const move = document.querySelector<HTMLButtonElement>(
            '.comment-layer button[data-adjust="move"]',
          );
          if (move) {
            event.preventDefault();
            move.focus({ preventScroll: true });
          }
          return;
        }
        if (
          event.key === "Escape" ||
          (event.key === "Enter" &&
            event.target === input.current &&
            !event.shiftKey &&
            !event.altKey &&
            !event.ctrlKey &&
            !event.metaKey)
        ) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="comment-field">
        <span className="comment-index">{index + 1}</span>
        <label>
          <textarea
            ref={input}
            aria-label="Comment"
            aria-description="Shift and Tab to adjust the marked region. Enter to finish."
            rows={1}
            maxLength={2000}
            value={mark.text}
            placeholder="Comment…"
            onChange={(event) => change(event.currentTarget.value)}
          />
        </label>
        {dirty && (
          <button type="button" aria-label="Undo changes" title="Undo changes" onClick={undo}>
            <Undo2 />
          </button>
        )}
        {(original || mark.text.trim()) && (
          <button
            type="button"
            className="error"
            aria-label="Delete comment"
            title="Delete comment"
            onClick={remove}
          >
            <Trash2 />
          </button>
        )}
        <button type="button" aria-label="Close comment" title="Close comment" onClick={close}>
          <X />
        </button>
      </div>
      {!mark.text.trim() && (
        <div className="comment-suggestions">
          {["Remove", "Redesign", "Rename"].map((text) => (
            <button
              type="button"
              key={text}
              onClick={() => {
                change(text);
                input.current?.focus({ preventScroll: true });
              }}
            >
              {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
