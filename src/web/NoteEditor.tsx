import { createEmptyHistoryState, registerHistory } from "@lexical/history";
import { registerPlainText } from "@lexical/plain-text";
import {
  $appendAll,
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $nodesOfType,
  BEFORE_INPUT_COMMAND,
  COMMAND_PRIORITY_LOW,
  COMPOSITION_END_TAG,
  COMPOSITION_START_TAG,
  CUT_COMMAND,
  createEditor,
  DecoratorNode,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  KEY_DOWN_COMMAND,
  mergeRegister,
  RootNode,
  SKIP_DOM_SELECTION_TAG,
  type LexicalNode,
  type NodeKey,
  type ParagraphNode,
  type SerializedLexicalNode,
} from "lexical";
import { LockKeyhole, Maximize2, Pencil, X } from "lucide-react";
import {
  useEffectEvent,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import { Button, Dialog, DialogTrigger, Popover } from "react-aria-components";
import { createPortal, flushSync } from "react-dom";
import type { Annotation, Decision } from "../contracts";
import { sameFeedback } from "./review";
import "./NoteEditor.css";

type Position = { offset: number; index: number };
type Note = { note: string; annotations: Annotation[] };
export interface NoteEditorHandle {
  focus(): void;
  insertion(): Position;
}
interface Props extends Note {
  ref?: Ref<NoteEditorHandle>;
  onChange: (note: string, annotations: Annotation[], base: Note) => void;
  onConflict?: (message: string) => void;
  onEdit: (id: string) => void;
  activeId?: string;
  placeholder: string;
  label?: string;
  onBlur?: () => void;
}
const maxLength = 65536;
const external = "wedjat-note";

// The decorator contributes no text. Keeping the full annotation in the node
// lets undo restore a deleted region even after it has left the parent's draft.
class TagNode extends DecoratorNode<string> {
  constructor(
    public __annotation: Annotation,
    key?: NodeKey,
  ) {
    super(key);
  }

  static getType() {
    return "annotation";
  }
  static clone(node: TagNode) {
    return new TagNode(node.__annotation, node.__key);
  }
  static importJSON(data: SerializedLexicalNode & { annotation: Annotation }) {
    return new TagNode(data.annotation);
  }
  exportJSON() {
    return { ...super.exportJSON(), annotation: this.__annotation };
  }
  createDOM() {
    return document.createElement("span");
  }
  updateDOM() {
    return false;
  }
  isKeyboardSelectable() {
    return false;
  }
  decorate() {
    return this.__annotation.id;
  }
}

// registerPlainText uses one paragraph with LineBreakNodes, including for paste.
function $readNote() {
  const paragraph = $getRoot().getFirstChild() as ParagraphNode | null;
  const selection = $getSelection();
  const point = $isRangeSelection(selection) ? selection.focus : null;
  let note = "";
  const annotations: Annotation[] = [];
  let caret: Position | undefined;
  const children = paragraph?.getChildren() ?? [];
  for (const [i, child] of children.entries()) {
    if (point?.key === child.getKey())
      caret = { offset: note.length + point.offset, index: annotations.length };
    if (point?.key === paragraph?.getKey() && point?.offset === i)
      caret = { offset: note.length, index: annotations.length };
    if (child instanceof TagNode) annotations.push({ ...child.__annotation, offset: note.length });
    else note += child.getTextContent();
  }
  if (point && !caret)
    caret =
      point.key === "root" && point.offset === 0
        ? { offset: 0, index: 0 }
        : { offset: note.length, index: annotations.length };
  return { note, annotations, caret };
}

function $select({ offset, index }: Position) {
  const paragraph = $getRoot().getFirstChildOrThrow() as ParagraphNode;
  for (const [i, node] of paragraph.getChildren().entries()) {
    if (offset === 0 && (index <= 0 || !(node instanceof TagNode))) return paragraph.select(i, i);
    if (node instanceof TagNode) index--;
    else {
      const length = node.getTextContentSize();
      if ($isTextNode(node) && offset < length) return node.select(offset, offset);
      offset -= length;
    }
  }
  return paragraph.selectEnd();
}

// On an empty line just before a noneditable tag, the browser can report
// a beforeinput target range *after* the tag. Use the actual caret instead.
function $insertBeforeTag(event: InputEvent) {
  const selection = $getSelection();
  if (event.isComposing || !$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const { anchor } = selection;
  if (
    anchor.type !== "element" ||
    !(anchor.getNode().getChildAtIndex(anchor.offset) instanceof TagNode)
  )
    return false;
  if (event.inputType === "insertText" && event.data) selection.insertText(event.data);
  else if (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak")
    selection.insertLineBreak(false);
  else return false;
  event.preventDefault();
  return true;
}

function $writeNote({ note, annotations }: Note, caret: Position) {
  const nodes: LexicalNode[] = [];
  let start = 0;
  function textUntil(end: number) {
    note
      .slice(start, end)
      .split("\n")
      .forEach((line, i) => {
        if (i) nodes.push($createLineBreakNode());
        if (line) nodes.push($createTextNode(line));
      });
    start = end;
  }
  for (const annotation of annotations) {
    textUntil(annotation.offset);
    nodes.push(new TagNode(annotation));
  }
  textUntil(note.length);
  const paragraph = $createParagraphNode();
  $appendAll(paragraph, nodes);
  $getRoot().clear().append(paragraph);
  $select(caret);
}

// Trim only the excess just inserted, preserving the text and tags after a
// mid-note paste. A UTF-16 limit must not split a surrogate pair.
function $limitLength(root: RootNode) {
  const overflow = root.getTextContentSize() - maxLength;
  if (overflow <= 0) return;
  const { note, annotations, caret } = $readNote();
  const end = caret?.offset ?? note.length;
  let start = Math.max(0, end - overflow);
  if (/[\uD800-\uDBFF]/.test(note.charAt(start - 1))) start--;
  $writeNote(
    {
      note: note.slice(0, start) + note.slice(end),
      annotations: annotations.map((a) => ({
        ...a,
        offset: Math.min(a.offset, Math.max(start, a.offset - (end - start))),
      })),
    },
    { offset: start, index: caret?.index ?? annotations.length },
  );
}

function sameNote(a: Note, b: Note) {
  return a.note === b.note && (a.annotations === b.annotations || sameFeedback(a, b));
}

function InlineEditor({
  initial,
  restoreFocus,
  ref,
  note,
  annotations,
  onChange,
  onConflict,
  onEdit,
  activeId,
  placeholder,
  expanded,
  label,
  onBlur,
}: Props & { initial: Note; restoreFocus: boolean; expanded: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [editor] = useState(() =>
    createEditor({
      namespace: "WedjatNote",
      nodes: [TagNode],
      onError(error) {
        throw error;
      },
    }),
  );
  const [tags, setTags] = useState<Record<NodeKey, string>>({});
  const [composition, setComposition] = useState<Note | null>(null);
  const current = useRef(initial);
  const caret = useRef<Position>({
    offset: initial.annotations.length
      ? initial.note.length
      : (annotations[0]?.offset ?? initial.note.length),
    index: initial.annotations.length,
  });
  const changing = useRef<string | undefined>(undefined);
  const change = useEffectEvent(onChange);
  const notify = useEffectEvent((message: string) => onConflict?.(message));

  useImperativeHandle(
    ref,
    () => ({
      focus() {
        editor.update(
          () => {
            $select(caret.current);
          },
          { discrete: true },
        );
      },
      insertion: () => caret.current,
    }),
    [editor],
  );

  useLayoutEffect(() => {
    editor.setRootElement(root.current);
    const unregister = mergeRegister(
      registerPlainText(editor),
      registerHistory(editor, createEmptyHistoryState(), 500, Date.now, undefined, 100),
      editor.registerCommand(BEFORE_INPUT_COMMAND, $insertBeforeTag, COMMAND_PRIORITY_LOW),
      editor.registerCommand(
        CUT_COMMAND,
        (event) => {
          const selection = $getSelection();
          if (
            !$isRangeSelection(selection) ||
            selection.isCollapsed() ||
            !selection.getNodes().some((node) => node instanceof TagNode)
          )
            return false;
          // Plain-text paste cannot restore region metadata. Copy instead,
          // then collapse so a subsequent paste can't overwrite these tags.
          event?.preventDefault();
          const clipboard = event instanceof ClipboardEvent && event.clipboardData;
          const text = selection.getTextContent();
          if (clipboard && text) clipboard.setData("text/plain", text);
          const { anchor, focus } = selection;
          if (selection.isBackward()) focus.set(anchor.key, anchor.offset, anchor.type);
          else anchor.set(focus.key, focus.offset, focus.type);
          notify(
            clipboard && text
              ? "Copied text only. The selection includes comments, so nothing was cut."
              : "Nothing was cut. The selection includes comments.",
          );
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(
        KEY_DOWN_COMMAND,
        (event) => event.target instanceof HTMLButtonElement,
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerDecoratorListener<string>(setTags),
      editor.registerNodeTransform(RootNode, $limitLength),
      editor.registerUpdateListener(({ editorState, dirtyElements, tags }) => {
        if (tags.has(COMPOSITION_START_TAG)) setComposition(current.current);
        if (tags.has(COMPOSITION_END_TAG)) setComposition(null);
        if (tags.has(external) || editor.isComposing()) return;
        const { note, annotations, caret: position } = editorState.read($readNote);
        if (position) caret.current = position;
        if (!dirtyElements.size && !tags.has(COMPOSITION_END_TAG)) return;
        const next = { note, annotations };
        const base = current.current;
        if (sameNote(base, next)) return;
        current.current = next;
        changing.current = undefined;
        change(note, annotations, base);
      }),
    );
    editor.update(() => $writeNote(current.current, caret.current), {
      discrete: true,
      tag: [external, HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG],
    });
    return () => {
      unregister();
      editor.setRootElement(null);
    };
  }, [editor]);

  useLayoutEffect(() => {
    // Ignore controlled echoes, including drafts reloaded as fresh objects.
    const next = { note, annotations };
    const previous = current.current;
    if (!activeId) changing.current = undefined;
    // Keep the whole base, including tag metadata, until the IME commits.
    // On cancellation the effect runs again and applies the refreshed draft.
    if (composition || editor.isComposing() || sameNote(previous, next)) return;
    const merge = activeId && changing.current === activeId;
    const tag = [external, merge ? HISTORY_MERGE_TAG : HISTORY_PUSH_TAG];
    if (
      note === previous.note &&
      annotations.length === previous.annotations.length &&
      annotations.every(
        (a, i) =>
          a.id === previous.annotations[i].id && a.offset === previous.annotations[i].offset,
      )
    ) {
      // Editing a comment never needs to disturb the text selection or IME.
      changing.current = activeId;
      current.current = next;
      editor.update(
        () => {
          for (const node of $nodesOfType(TagNode)) {
            const value = annotations.find((a) => a.id === node.__annotation.id);
            if (value && value !== node.__annotation) node.getWritable().__annotation = value;
          }
        },
        { discrete: true, tag: [...tag, SKIP_DOM_SELECTION_TAG] },
      );
      return;
    }
    const added = annotations.findIndex((a) => !previous.annotations.some((b) => b.id === a.id));
    if (added >= 0) caret.current = { offset: annotations[added].offset, index: added + 1 };
    else if (note !== previous.note)
      caret.current = { offset: note.length, index: annotations.length };
    else {
      const offset = caret.current.offset;
      const before = previous.annotations.slice(0, caret.current.index);
      caret.current = {
        offset,
        index: annotations.filter(
          (a) => a.offset < offset || (a.offset === offset && before.some((b) => b.id === a.id)),
        ).length,
      };
    }
    changing.current = activeId;
    current.current = next;
    if (root.current !== document.activeElement && !(previous === initial && restoreFocus))
      tag.push(SKIP_DOM_SELECTION_TAG);
    editor.update(() => $writeNote(next, caret.current), {
      discrete: true,
      tag,
    });
  }, [editor, note, annotations, activeId, initial, restoreFocus, composition]);

  useLayoutEffect(() => {
    // WebKit can leave the caret offscreen after inserting a long text run.
    // Scroll only the editor, including when a popover edits a distant tag.
    const input = root.current!;
    const selection = document.getSelection();
    const target = activeId
      ? input.querySelector('.note-tag[aria-current="true"]')
      : document.activeElement === input && selection?.isCollapsed && selection.rangeCount
        ? selection.getRangeAt(0)
        : null;
    if (!target || input.scrollHeight <= input.clientHeight) return;
    const bounds = input.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (!rect.height) return;
    if (rect.top < bounds.top) input.scrollTop -= Math.ceil(bounds.top - rect.top);
    else if (rect.bottom > bounds.bottom) input.scrollTop += Math.ceil(rect.bottom - bounds.bottom);
  }, [note, activeId, tags, annotations, expanded]);

  const visible = composition ?? { note, annotations };
  return (
    <div className="note-editor">
      <div
        ref={root}
        className="note-input"
        role="textbox"
        aria-label={label}
        aria-multiline="true"
        data-composing={!!composition}
        aria-placeholder={placeholder}
        data-empty={!visible.note && !visible.annotations.length && !composition}
        contentEditable
        onBlur={onBlur}
      />
      {Object.entries(tags).map(([key, id]) => {
        const host = editor.getElementByKey(key);
        const index = visible.annotations.findIndex((a) => a.id === id);
        if (!host || index < 0) return null;
        const text = visible.annotations[index].text;
        return createPortal(
          <button
            type="button"
            className="note-tag"
            aria-label={`Edit annotation ${index + 1}: ${text}`}
            aria-current={activeId === id}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onEdit(id)}
          >
            <span className="note-number">{index + 1}</span>
            <span className="note-excerpt">{text}</span>
            <Pencil />
          </button>,
          host,
          key,
        );
      })}
    </div>
  );
}

function EditableNote(props: Props & { expanded: boolean }) {
  const { ref, note, annotations, onChange, placeholder, onBlur, label = placeholder } = props;
  const textarea = useRef<HTMLTextAreaElement>(null);
  const focused = useRef(false);
  const visited = useRef(false);
  const [composition, setComposition] = useState<{ base: string; text: string } | null>(null);
  // Start with native editing. Once promoted, remain in Lexical so deleting
  // the last tag does not discard the undo stack.
  const [initial, setInitial] = useState<Note | null>(() =>
    annotations.length ? { note, annotations } : null,
  );
  if (!initial && !composition && annotations.length) setInitial({ note, annotations: [] });

  useImperativeHandle(
    initial ? undefined : ref,
    () => ({
      focus: () => textarea.current?.focus(),
      insertion: () => ({
        offset: visited.current ? textarea.current!.selectionEnd : note.length,
        index: 0,
      }),
    }),
    [note],
  );

  if (initial)
    return (
      <InlineEditor {...props} label={label} initial={initial} restoreFocus={focused.current} />
    );
  return (
    <textarea
      ref={textarea}
      className="note-input"
      rows={1}
      aria-label={label}
      placeholder={placeholder}
      data-composing={!!composition}
      value={composition?.text ?? note}
      maxLength={maxLength}
      onCompositionStart={() => setComposition({ base: note, text: note })}
      onCompositionEnd={(event) => {
        setComposition(null);
        if (composition && event.currentTarget.value !== composition.base)
          onChange(event.currentTarget.value, [], { note: composition.base, annotations: [] });
      }}
      onChange={(event) => {
        const text = event.target.value;
        if (composition) setComposition({ ...composition, text });
        else onChange(text, [], { note, annotations });
      }}
      onFocus={() => {
        focused.current = visited.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        onBlur?.();
      }}
    />
  );
}

function decisionReason(decision?: Decision) {
  if (decision === "approve") return "Editing an approved item requires decision access.";
  if (decision === "discard") return "Editing a discarded item requires decision access.";
  if (decision === "choose") return "Editing an item with a selection requires decision access.";
  return "Editing an item with a previous decision requires decision access.";
}

export function FeedbackAccess() {
  return (
    <DialogTrigger>
      <Button className="feedback-access" aria-label="Feedback only">
        <LockKeyhole />
        <span>Feedback only</span>
      </Button>
      <Popover className="access-details" placement="bottom end">
        <Dialog aria-label="Feedback only">
          <Button slot="close" aria-label="Close access details">
            <X />
          </Button>
          <h3>Feedback only</h3>
          <p>You can leave feedback on items without a decision.</p>
          <p>Ask the review owner for decision access to edit this note.</p>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

function LockedNote({
  note,
  annotations,
  label,
  decision,
}: Note & { label?: string; decision?: Decision }) {
  const reason = useId();
  // Include complete comment text in the selection, even for long annotations.
  const text =
    annotations
      .map(
        (mark, i) =>
          note.slice(annotations[i - 1]?.offset ?? 0, mark.offset) + `[${i + 1}. ${mark.text}]`,
      )
      .join("") + note.slice(annotations.at(-1)?.offset ?? 0);
  return (
    <>
      <div className="note-reason" id={reason}>
        <LockKeyhole />
        <strong>Read-only</strong>
        <span>{decisionReason(decision)}</span>
      </div>
      <textarea
        className="note-input"
        readOnly
        rows={1}
        aria-label={label}
        aria-describedby={reason}
        placeholder="No note"
        value={text}
      />
    </>
  );
}

export default function NoteEditor({
  disabled,
  decision,
  ...props
}: Props & { disabled: boolean; decision?: Decision }) {
  const [open, setOpen] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const title = disabled ? "Read-only note" : "Edit note";

  useLayoutEffect(() => {
    if (!open) return;
    // Keep the native field or Lexical root mounted with its selection and undo
    // stack. Only the surrounding review becomes inert while writing.
    const background = document.querySelectorAll<HTMLElement>(
      ".app > .sidebar, .app > .receipt, .workspace > :not(.composer), .composer > :not(.note)",
    );
    const inactive = [...background].filter((node) => !node.inert);
    for (const node of inactive) node.inert = true;
    return () => {
      for (const node of inactive) node.inert = false;
    };
  }, [open]);

  function resize(value: boolean) {
    const input = surface.current?.querySelector<HTMLElement>(".note-input");
    // A textarea retains the old pixel offset after reflow. Refocusing at
    // the new width brings the same selection into view, even mid-paragraph.
    if (input instanceof HTMLTextAreaElement) input.blur();
    flushSync(() => setOpen(value));
    input?.focus();
  }

  return (
    <div
      ref={surface}
      className="note-surface"
      role={open ? "dialog" : undefined}
      aria-label={open ? title : undefined}
      aria-modal={open || undefined}
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (open) resize(false);
        else (event.target as HTMLElement).blur();
      }}
    >
      {open && (
        <div className="note-heading">
          <h2>{title}</h2>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => resize(false)}
          >
            Done
          </button>
        </div>
      )}
      {disabled ? (
        <LockedNote {...props} decision={decision} />
      ) : (
        <EditableNote
          {...props}
          expanded={open}
          onEdit={(id) => {
            setOpen(false);
            props.onEdit(id);
          }}
        />
      )}
      {!open && (
        <button
          type="button"
          className="note-expand"
          aria-label="Expand note"
          aria-haspopup="dialog"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => resize(true)}
        >
          <Maximize2 />
        </button>
      )}
    </div>
  );
}
