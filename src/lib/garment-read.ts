/**
 * Read-side label and type corrections, keyed by garment id.
 * Photo check 2026-12-09. The stored closet row is never changed.
 *
 * Integrator interface (Part 2, family rules):
 * Call `readGarment` on a stored garment before reading its name, category,
 * subtype, colours, or material for a family. `readPool` does that for a list.
 * An id with no row here is returned as the same object. A second call returns
 * the same result as the first. Neither function mutates its argument.
 *
 * Already applied before slot classification:
 * - `slotOf` (`src/lib/style.ts`) and `slotOfPlate` (`src/lib/house-profiles/evaluate.ts`)
 *   correct the piece, then choose the slot. The brown jeans filed as "Cream knit"
 *   are a bottom; the name word "knit" does not run first.
 * - `blob` / `colorText` in evaluate.ts and `blobOf` in style.ts read the corrected
 *   fields, so a house or style check on a stored row sees the photo's type.
 * - `lookbookPool`, `pickLook` / `pickLookWith`, and `buildHouseMatrix` map the
 *   pool through `readPool` before they dress, so generation uses the corrected type.
 *
 * `derivedCategory` uses `readCorrection` for the rack filter and the tile's slot
 * word. The Closet grid's stored name is left as saved. Nothing here writes
 * closet.v6, closet_meta, or garments_v2.
 *
 * Not in this table, on purpose: g_ayfv9c97ohmv stays subtype gurkha. The mid layers
 * g_xc4gr022xmvm, g_k0mfejxiu5f8, g_hhbz4ghpjmd1, and g_j2id379jo424 stay as stored;
 * KNIT_LAYER_IDS already keeps them off the jacket slot.
 */
import type { Category } from "./types.ts";

/** Fields a correction may replace. Other fields are copied through. */
export type ReadCorrection = {
  name: string;
  category: Category;
  subtype: string;
  colors?: readonly string[];
  material?: string;
};

/** The minimum a stored row must have for `readGarment`. */
export type ReadGarment = {
  id: string;
  name?: string;
  category?: string;
  subtype?: string;
  material?: string;
  colors?: readonly string[];
  brand?: string;
  fit?: string;
  warmth?: number;
  formality?: number;
  notes?: string;
  seasons?: string[];
  archived?: boolean;
  wornOn?: string[];
};

/**
 * Photo-checked rows. Names are the labels generation should use. Colours are
 * set only where the stored colour word disagrees with the photo. Dusty rose
 * is pink, the nearest palette name. Blue stripes are navy, the palette name
 * a blue word already maps to. Lavender and red are not palette names; they
 * replace the wrong stored words (light blue, rust) rather than a near miss.
 */
const CORRECTIONS: Readonly<Record<string, ReadCorrection>> = {
  g_c5tgp57bcuub: {
    name: "Brown jeans",
    category: "bottom",
    subtype: "jeans",
    colors: ["brown"],
    material: "denim",
  },
  g_okvtcabq289s: {
    name: "Light grey striped shirt",
    category: "top",
    subtype: "shirt",
    colors: ["grey"],
  },
  g_j5og5jmzh5tx: {
    name: "Cream and blue sweatshirt",
    category: "top",
    subtype: "sweatshirt",
    colors: ["cream", "navy"],
  },
  g_7z48xpoqh5tx: {
    name: "Grey crewneck sweater",
    category: "top",
    subtype: "sweater",
    colors: ["grey"],
  },
  g_mq1ob9uc1npn: {
    name: "Red graphic button-down",
    category: "top",
    subtype: "shirt",
    colors: ["red"],
  },
  g_i2191l774tad: {
    name: "Rose long-sleeve shirt",
    category: "top",
    subtype: "shirt",
    colors: ["pink"],
  },
  g_dzsh3qh7v6sb: {
    name: "Navy denim trousers",
    category: "bottom",
    subtype: "trousers",
    colors: ["navy"],
    material: "denim",
  },
  g_v8836tq76i9r: {
    name: "Grey Harrington Jacket",
    category: "outerwear",
    subtype: "harrington",
  },
  g_ukietgtd0g64: {
    name: "Navy zip sweater",
    category: "top",
    subtype: "zip sweater",
  },
  g_zzrq3j5n2njk: {
    name: "Pink gingham shirt",
    category: "top",
    subtype: "shirt",
  },
  g_yo7mwga1xi3m: {
    name: "Light blue denim shirt",
    category: "top",
    subtype: "denim shirt",
    material: "denim",
  },
  g_oyyiaxx6rls7: {
    name: "Mint green field jacket",
    category: "outerwear",
    subtype: "field jacket",
  },
  g_m7bg5j5z10wc: {
    name: "Lavender henley",
    category: "top",
    subtype: "henley",
    colors: ["lavender"],
  },
  g_hslm9n4nmc79: {
    name: "Beige mock-neck sweater",
    category: "top",
    subtype: "sweater",
  },
};

/** The correction for this id, or null when the stored row is used as saved. */
export function readCorrection(id: string): ReadCorrection | null {
  return CORRECTIONS[id] ?? null;
}

/** True when this id has a photo-checked label correction. */
export function hasReadCorrection(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(CORRECTIONS, id);
}

function sameColors(colors: readonly string[] | undefined, want: readonly string[]): boolean {
  const got = colors ?? [];
  if (got.length !== want.length) return false;
  for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) return false;
  return true;
}

function matches(g: ReadGarment, patch: ReadCorrection): boolean {
  if ((g.name ?? "") !== patch.name) return false;
  if ((g.category ?? "") !== patch.category) return false;
  if ((g.subtype ?? "") !== patch.subtype) return false;
  if (patch.material !== undefined && (g.material ?? "") !== patch.material) return false;
  if (patch.colors && !sameColors(g.colors, patch.colors)) return false;
  return true;
}

function apply<T extends ReadGarment>(g: T, patch: ReadCorrection): T {
  return {
    ...g,
    name: patch.name,
    category: patch.category,
    subtype: patch.subtype,
    ...(patch.colors ? { colors: [...patch.colors] } : {}),
    ...(patch.material !== undefined ? { material: patch.material } : {}),
  };
}

/**
 * The garment slot classification and outfit generation should read.
 * Same object when this id has no correction, or the correction is already on it.
 */
export function readGarment<T extends ReadGarment>(g: T): T {
  const patch = CORRECTIONS[g.id];
  if (!patch || matches(g, patch)) return g;
  return apply(g, patch);
}

/**
 * `readGarment` on each piece. The same array when every piece is already corrected,
 * so an uncorrected closet keeps its object identity.
 */
export function readPool<T extends ReadGarment>(garments: readonly T[]): T[] {
  let changed = false;
  const out: T[] = [];
  for (const g of garments) {
    const next = readGarment(g);
    if (next !== g) changed = true;
    out.push(next);
  }
  return changed ? out : (garments as T[]);
}
