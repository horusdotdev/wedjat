import type { Item } from "../contracts";

export interface MediaStripProps {
  item: Item;
  choices: string[];
  onChoose?: (variantId: string) => void;
  assetUrl: (assetId: string) => string;
  activeId?: string;
  onActive: (variantId: string) => void;
}

export { default } from "./MediaStrip";
