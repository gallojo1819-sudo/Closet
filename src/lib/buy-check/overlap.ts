/**
 * Same-job overlap: slot, garment kind, and colour family. Pure.
 */
import { canonicalize, type PaletteColor } from "../color.ts";
import { derivedCategory } from "../garment-category.ts";
import { looseColor, nameLeadColor } from "../garment-color.ts";
import { isOnePiece } from "../one-piece.ts";
import { livePool } from "../rack.ts";
import { isBlazerPiece, slotOf } from "../style.ts";
import type { Garment } from "../types.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import type { BuyCandidate } from "./candidate.ts";
import { closeLine, overlapLine } from "./copy.ts";

export type JobSlot = "top" | "bottom" | "footwear" | "outerwear" | "dress" | "accessory" | "other";

export type JobKey = {
  slot: JobSlot;
  kind: string;
  color: PaletteColor | null;
  colorWord: string;
};

export type Overlap = {
  same: Garment[];
  close: Garment[];
  line: string;
  closeLine: string | null;
};

const FAMILIES: readonly (readonly PaletteColor[])[] = [
  ["maroon", "burgundy", "wine"],
  ["cream", "ivory"],
];

const NOUNS: Record<string, { one: string; many: string }> = {
  knit: { one: "knit", many: "knits" },
  tee: { one: "tee", many: "tees" },
  polo: { one: "polo", many: "polos" },
  shirt: { one: "shirt", many: "shirts" },
  hoodie: { one: "hoodie", many: "hoodies" },
  blouse: { one: "blouse", many: "blouses" },
  "other-top": { one: "top", many: "tops" },
  jeans: { one: "pair of jeans", many: "pairs of jeans" },
  chino: { one: "chino", many: "chinos" },
  "tailored trouser": { one: "tailored trouser", many: "tailored trousers" },
  shorts: { one: "pair of shorts", many: "pairs of shorts" },
  skirt: { one: "skirt", many: "skirts" },
  sweatpant: { one: "sweatpant", many: "sweatpants" },
  "other-bottom": { one: "bottom", many: "bottoms" },
  loafer: { one: "pair of loafers", many: "pairs of loafers" },
  sneaker: { one: "pair of sneakers", many: "pairs of sneakers" },
  boot: { one: "pair of boots", many: "pairs of boots" },
  mule: { one: "pair of mules", many: "pairs of mules" },
  heel: { one: "pair of heels", many: "pairs of heels" },
  flat: { one: "pair of flats", many: "pairs of flats" },
  "other-shoe": { one: "pair of shoes", many: "pairs of shoes" },
  "sport coat": { one: "sport coat", many: "sport coats" },
  "casual jacket": { one: "casual jacket", many: "casual jackets" },
  coat: { one: "coat", many: "coats" },
  "other-outer": { one: "jacket", many: "jackets" },
  dress: { one: "dress", many: "dresses" },
  jumpsuit: { one: "jumpsuit", many: "jumpsuits" },
  accessory: { one: "accessory", many: "accessories" },
  other: { one: "piece", many: "pieces" },
};

function blobOf(g: Garment): string {
  return `${g.subtype ?? ""} ${g.name ?? ""} ${g.material ?? ""}`.toLowerCase();
}

function slotOfJob(g: Garment): JobSlot {
  if (isOnePiece(g)) return "dress";
  const slot = slotOf(g);
  if (slot) return slot;
  const derived = derivedCategory(g);
  switch (derived) {
    case "top":
    case "bottom":
    case "footwear":
    case "outerwear":
    case "dress":
    case "accessory":
      return derived;
    case "other":
      return "other";
    default: {
      const neverSlot: never = derived;
      return neverSlot;
    }
  }
}

function kindOf(slot: JobSlot, g: Garment): string {
  const b = blobOf(g);
  switch (slot) {
    case "top":
      if (/\bpolos?\b/.test(b)) return "polo";
      if (/\b(t-?shirts?|tees?)\b/.test(b)) return "tee";
      if (/\b(hoodies?|sweatshirts?)\b/.test(b)) return "hoodie";
      if (/\bblouses?\b/.test(b)) return "blouse";
      if (/\b(shirts?|oxfords?|button[- ]?downs?)\b/.test(b)) return "shirt";
      if (/\b(knits?|sweaters?|cardigans?|crewnecks?|jumpers?|pullovers?)\b/.test(b)) return "knit";
      return "other-top";
    case "bottom":
      if (/\bjeans?\b/.test(b) || /\bdenim\b/.test(b)) return "jeans";
      if (/\bchinos?\b/.test(b)) return "chino";
      if (/\bshorts\b/.test(b)) return "shorts";
      if (/\bskirts?\b/.test(b)) return "skirt";
      if (/\b(sweatpants?|joggers?)\b/.test(b)) return "sweatpant";
      if (/\b(trousers?|slacks|dress pants?)\b/.test(b)) return "tailored trouser";
      return "other-bottom";
    case "footwear":
      if (/\bloafers?\b/.test(b)) return "loafer";
      if (/\b(sneakers?|trainers?)\b/.test(b)) return "sneaker";
      if (/\bboots?\b/.test(b)) return "boot";
      if (/\bmules?\b/.test(b)) return "mule";
      if (/\b(heels?|pumps?)\b/.test(b)) return "heel";
      if (/\b(flats?|sandals?)\b/.test(b)) return "flat";
      return "other-shoe";
    case "outerwear":
      if (isBlazerPiece(g)) return "sport coat";
      if (/\b(overcoats?|trench(?:es| coats?)?|parkas?)\b/.test(b)) return "coat";
      if (/\b(chore|field|bombers?|truckers?|overshirts?|denim jackets?)\b/.test(b)) return "casual jacket";
      return "other-outer";
    case "dress":
      if (/\b(jumpsuits?|rompers?|playsuits?)\b/.test(b)) return "jumpsuit";
      return "dress";
    case "accessory":
      return (g.subtype || "accessory").trim().toLowerCase() || "accessory";
    case "other":
      return "other";
    default: {
      const neverSlot: never = slot;
      return neverSlot;
    }
  }
}

function colorOf(g: Garment): PaletteColor | null {
  for (const raw of g.colors ?? []) {
    const hit = canonicalize(raw);
    if (hit) return hit;
  }
  const lead = nameLeadColor(g.name);
  if (lead) return lead;
  for (const word of (g.name ?? "").toLowerCase().split(/\s+/)) {
    const hit = canonicalize(word) ?? looseColor(word);
    if (hit) return hit;
  }
  return null;
}

function sameFamily(a: PaletteColor | null, b: PaletteColor | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a === b) return true;
  return FAMILIES.some((family) => family.includes(a) && family.includes(b));
}

function nounsOf(kind: string): { one: string; many: string } {
  return NOUNS[kind] ?? { one: kind, many: `${kind}s` };
}

function byId(a: Garment, b: Garment): number {
  return a.id.localeCompare(b.id);
}

export function jobKeyOf(g: Garment): JobKey {
  const slot = slotOfJob(g);
  const kind = kindOf(slot, g);
  const color = colorOf(g);
  return { slot, kind, color, colorWord: color ?? "" };
}

export function ownedPool(garments: Garment[]): Garment[] {
  return livePool(garments).filter((g) => !g.archived && g.demo !== true);
}

export function overlapOf(candidate: BuyCandidate, garments: Garment[], wardrobe: WardrobeMode): Overlap {
  void wardrobe;
  const key = jobKeyOf(candidate.piece);
  const pool = ownedPool(garments);
  const same: Garment[] = [];
  const close: Garment[] = [];
  for (const g of pool) {
    const other = jobKeyOf(g);
    if (other.slot !== key.slot || other.kind !== key.kind) continue;
    if (sameFamily(key.color, other.color)) same.push(g);
    else close.push(g);
  }
  same.sort(byId);
  close.sort(byId);
  const nouns = nounsOf(key.kind);
  return {
    same,
    close,
    line: overlapLine(same.length, key.colorWord, nouns.one, nouns.many),
    closeLine: close.length ? closeLine(close.length, nouns.one, nouns.many) : null,
  };
}
