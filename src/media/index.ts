import type { Annotation, Item } from "../contracts";
import type { ReactNode } from "react";

export interface CommentControls {
  annotations: Annotation[];
  active?: Annotation;
  onOpen: (mark: Annotation, rect: DOMRect) => void;
  onClose: () => void;
  onAnchor: (rect: DOMRect) => void;
}

export interface MediaStripProps {
  item: Item;
  /** Original finding, if visible to the reviewer, for a linked change's Before image. */
  sourceFinding?: Item;
  choices: string[];
  onChoose?: (variantId: string) => void;
  assetUrl: (assetId: string) => string;
  activeId?: string;
  onActive: (variantId: string) => void;
  overviewAction?: ReactNode;
  comments?: CommentControls;
}

export { default } from "./MediaStrip";
