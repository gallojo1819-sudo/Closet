import type { Category } from "./types.ts";

/** One subtype tile. The value is a string the rules already recognise. */
export type TypeTile = { value: string; label: string };

/**
 * Category, then the subtype words already in the closet and the classifiers.
 * Shoes is the footwear slot. Accessory and dress have no fixed subtypes.
 */
export const TYPE_CATEGORIES: readonly { value: Exclude<Category, "other">; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "outerwear", label: "Outerwear" },
  { value: "footwear", label: "Shoes" },
  { value: "accessory", label: "Accessory" },
  { value: "dress", label: "Dress" },
];

export const TYPE_TILES: Record<Exclude<Category, "other">, readonly TypeTile[]> = {
  top: [
    { value: "shirt", label: "Shirt" },
    { value: "oxford", label: "Oxford" },
    { value: "dress shirt", label: "Dress shirt" },
    { value: "polo", label: "Polo" },
    { value: "tee", label: "Tee" },
    { value: "sweater", label: "Sweater" },
    { value: "cardigan", label: "Knit" },
    { value: "zip sweater", label: "Zip sweater" },
    { value: "half-zip", label: "Half-zip" },
    { value: "hoodie", label: "Hoodie" },
    { value: "sweatshirt", label: "Sweatshirt" },
    { value: "flannel", label: "Flannel" },
    { value: "denim shirt", label: "Denim shirt" },
    { value: "camp shirt", label: "Camp shirt" },
  ],
  outerwear: [
    { value: "blazer", label: "Blazer" },
    { value: "jacket", label: "Jacket" },
    { value: "field jacket", label: "Field jacket" },
    { value: "chore jacket", label: "Chore jacket" },
    { value: "bomber", label: "Bomber" },
    { value: "overcoat", label: "Overcoat" },
    { value: "vest", label: "Vest" },
    { value: "cardigan", label: "Cardigan" },
  ],
  bottom: [
    { value: "trousers", label: "Trousers" },
    { value: "chinos", label: "Chinos" },
    { value: "jeans", label: "Jeans" },
    { value: "cords", label: "Cords" },
    { value: "shorts", label: "Shorts" },
    { value: "track pants", label: "Track pants" },
    { value: "gurkha", label: "Gurkha" },
  ],
  footwear: [
    { value: "loafers", label: "Loafers" },
    { value: "sneakers", label: "Sneakers" },
    { value: "boots", label: "Boots" },
    { value: "mules", label: "Mules" },
  ],
  accessory: [],
  dress: [],
};

export function tilesFor(category: string): readonly TypeTile[] {
  if (category === "top" || category === "bottom" || category === "outerwear" || category === "footwear" || category === "accessory" || category === "dress") {
    return TYPE_TILES[category];
  }
  return [];
}

export function subtypeIsTile(category: string, subtype: string): boolean {
  return tilesFor(category).some((tile) => tile.value === subtype);
}
