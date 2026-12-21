import type { Category } from "./types.ts";
import type { WardrobeMode } from "./wardrobe-mode.ts";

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
    { value: "knit", label: "Knit" },
    { value: "cardigan", label: "Cardigan" },
    { value: "zip sweater", label: "Zip sweater" },
    { value: "half-zip sweater", label: "Half-zip" },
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

const WOMENS_ADDED: Record<Exclude<Category, "other">, readonly TypeTile[]> = {
  top: [
    { value: "blouse", label: "Blouse" },
    { value: "camisole", label: "Camisole" },
    { value: "bodysuit", label: "Bodysuit" },
    { value: "tank top", label: "Tank" },
  ],
  bottom: [
    { value: "skirt", label: "Skirt" },
    { value: "midi skirt", label: "Midi skirt" },
    { value: "mini skirt", label: "Mini skirt" },
    { value: "wide-leg trousers", label: "Wide-leg trousers" },
  ],
  outerwear: [
    { value: "trench", label: "Trench" },
    { value: "cropped jacket", label: "Cropped jacket" },
    { value: "wool coat", label: "Wool coat" },
  ],
  footwear: [
    { value: "loafers", label: "Loafers" },
    { value: "ballet flats", label: "Ballet flats" },
    { value: "heels", label: "Heels" },
    { value: "ankle boots", label: "Ankle boots" },
    { value: "knee-high boots", label: "Knee-high boots" },
    { value: "sandals", label: "Sandals" },
    { value: "sneakers", label: "Sneakers" },
    { value: "boots", label: "Boots" },
  ],
  accessory: [
    { value: "handbag", label: "Handbag" },
    { value: "tote", label: "Tote" },
  ],
  dress: [
    { value: "dress", label: "Dress" },
    { value: "midi dress", label: "Midi dress" },
    { value: "maxi dress", label: "Maxi dress" },
    { value: "mini dress", label: "Mini dress" },
    { value: "jumpsuit", label: "Jumpsuit" },
    { value: "romper", label: "Romper" },
  ],
};

function knownCategory(category: string): category is Exclude<Category, "other"> {
  return category === "top" || category === "bottom" || category === "outerwear" || category === "footwear" || category === "accessory" || category === "dress";
}

function mergeTiles(first: readonly TypeTile[], second: readonly TypeTile[]): TypeTile[] {
  const out = [...first];
  for (const tile of second) {
    if (!out.some((have) => have.value === tile.value)) out.push(tile);
  }
  return out;
}

export function tilesFor(category: string): readonly TypeTile[] {
  return tilesForMode(category, "mens");
}

/** "mens" is today's tiles. "womens" adds womenswear words. "both" keeps menswear first. */
export function tilesForMode(category: string, mode: WardrobeMode = "mens"): readonly TypeTile[] {
  if (!knownCategory(category)) return [];
  const mens = TYPE_TILES[category];
  if (mode === "mens") return mens;
  if (mode === "womens") {
    if (category === "footwear" || category === "dress" || category === "accessory") return WOMENS_ADDED[category];
    return mergeTiles(mens, WOMENS_ADDED[category]);
  }
  if (mode === "both") {
    if (category === "footwear") return mergeTiles(mens, WOMENS_ADDED.footwear);
    return mergeTiles(mens, WOMENS_ADDED[category]);
  }
  const neverMode: never = mode;
  return neverMode;
}

export function categoriesForMode(mode: WardrobeMode = "mens"): typeof TYPE_CATEGORIES {
  void mode;
  return TYPE_CATEGORIES;
}

/**
 * Stored wording that should light a tile. Display only: nothing here is written back.
 * The Half-zip tile's value is already `half-zip sweater`, so that stored subtype matches exactly.
 */
const TILE_SYNONYMS: Record<string, string> = {
  "top|oxford shirt": "oxford",
  "top|t-shirt": "tee",
  "top|flannel shirt": "flannel",
  "top|button-up": "shirt",
  "outerwear|bomber jacket": "bomber",
};

/** The tile value to light for a stored subtype, or null when Other… should open. */
export function tileFor(category: string, subtype: string, mode: WardrobeMode = "mens"): string | null {
  const tiles = tilesForMode(category, mode);
  const raw = subtype.trim().toLowerCase();
  if (tiles.some((tile) => tile.value === raw)) return raw;
  const mapped = TILE_SYNONYMS[`${category}|${raw}`];
  if (mapped && tiles.some((tile) => tile.value === mapped)) return mapped;
  return null;
}

export function subtypeIsTile(category: string, subtype: string, mode: WardrobeMode = "mens"): boolean {
  return tileFor(category, subtype, mode) !== null;
}
