import type { Item } from "../contracts";
import type { ReactNode } from "react";

export interface MediaStripProps {
  item: Item;
  choices: string[];
  onChoose?: (variantId: string) => void;
  assetUrl: (assetId: string) => string;
  activeId?: string;
  onActive: (variantId: string) => void;
  overviewAction?: ReactNode;
}

export { default } from "./MediaStrip";
