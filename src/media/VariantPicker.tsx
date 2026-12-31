import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Variant } from "../contracts";
import { label } from "./Evidence";

interface Props {
  variants: Variant[];
  displayName: string;
  inline?: boolean;
  index: number;
  choices: string[];
  suggested?: string[];
  show: (index: number, smooth?: boolean) => void;
}

export function position(index: number, total: number) {
  return `Variant ${index + 1} of ${total}`;
}

// Reveal the distinguishing part of long titles that start with the same
// words. Keep the complete producer title in the list and accessible name.
export function shortNames(variants: Variant[]) {
  const names = variants.map(label);
  if (names.length < 2) return names;
  const first = names[0];
  let length = first.length;
  for (const name of names) {
    let i = 0;
    while (i < length && first[i] === name[i]) i++;
    length = i;
  }
  const prefix = first.slice(0, length);
  const divider = prefix.match(/.*(?: [—–·-] |: )/u);
  const start = divider?.[0].length ?? prefix.lastIndexOf(" ") + 1;
  return names.map((name) => (name.length > 24 && start >= 12 && name.slice(start)) || name);
}

function status({ choices, suggested }: Props, id: string) {
  return [choices.includes(id) && "Chosen", suggested?.includes(id) && "Suggested"]
    .filter(Boolean)
    .join(" · ");
}

export function VariantPicker(props: Props) {
  const { variants, index, show } = props;
  const [browsing, setBrowsing] = useState(false);
  const count = variants.length;
  const current = variants[index];
  const name = label(current);
  const where = position(index, count);
  const summary = (
    <>
      <span>
        <small>{props.inline ? index + 1 + " / " + count : where}</small>
        <strong>{props.displayName}</strong>
      </span>
      <ChevronDown />
    </>
  );
  return (
    <div className="media-switcher">
      {count === 1 ? (
        <strong title={name}>{name}</strong>
      ) : (
        <>
          <button
            type="button"
            aria-label="Previous variant"
            onClick={() => show((index + count - 1) % count, true)}
          >
            <ChevronLeft />
          </button>
          {count > 7 ? (
            <button
              type="button"
              className="variant-picker"
              title={name}
              aria-label={`Browse variants. ${where}. ${name}`}
              aria-haspopup="dialog"
              onClick={() => setBrowsing(true)}
            >
              {summary}
            </button>
          ) : (
            <label className="variant-picker" title={name}>
              {summary}
              <select
                aria-label="Variant"
                aria-description={where}
                value={current.id}
                onChange={(e) => show(e.currentTarget.selectedIndex)}
              >
                {variants.map((variant) => {
                  const tags = status(props, variant.id);
                  return (
                    <option key={variant.id} value={variant.id}>
                      {label(variant)}
                      {tags && " · " + tags}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
          <button
            type="button"
            aria-label="Next variant"
            onClick={() => show((index + 1) % count, true)}
          >
            <ChevronRight />
          </button>
          {browsing && <VariantList {...props} close={() => setBrowsing(false)} />}
        </>
      )}
    </div>
  );
}

// A nested native dialog stays above the expanded viewer and returns focus
// to the picker. Browsing can change only the active variant.
function VariantList(props: Props & { close: () => void }) {
  const { variants, index, show, close } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.setAttribute("closedby", "any");
    node.showModal();
    node.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    return () => node.close();
  }, []);
  const search = query.trim().toLowerCase();
  const matches = variants.flatMap((variant, i) => {
    const tags = status(props, variant.id);
    const name = label(variant);
    const terms = [i + 1, variant.id, name, tags].join(" ").toLowerCase();
    if (!terms.includes(search)) return [];
    return (
      <button
        type="button"
        key={variant.id}
        aria-current={index === i}
        onClick={() => {
          close();
          show(i);
        }}
      >
        <span>{i + 1}</span>
        <span>
          {name}
          {tags && <small>{tags}</small>}
        </span>
      </button>
    );
  });
  return (
    <dialog
      className="variant-list"
      aria-label="Browse variants"
      ref={dialog}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          close();
        }
      }}
      onCancel={(event) => {
        event.stopPropagation();
        close();
      }}
    >
      <div>
        <h2>Browse variants</h2>
        <button type="button" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <input
        type="search"
        aria-label="Search variants"
        placeholder="Search by name or number"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          dialog.current?.querySelector("section")?.scrollTo(0, 0);
        }}
      />
      <section>{matches.length ? matches : <p role="status">No matching variants</p>}</section>
    </dialog>
  );
}
