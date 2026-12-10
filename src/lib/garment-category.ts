import { wordsCategory } from "./camera-tag.ts";
import { readCorrection } from "./garment-read.ts";
import { styleNotes } from "./garment-notes.ts";
import type { Category } from "./types.ts";

/**
 * The category a piece shows and filters under. A photo-checked id
 * (`readCorrection`) wins, so the brown jeans filed as "Cream knit" filter as a
 * bottom. Otherwise a stored "other" that the words name (a cream knit, a
 * cardigan, a crewneck, a pair of loafers) is re-derived at read. Stored rows
 * are not rewritten. Any other stored category stands.
 */
export function derivedCategory(g: {
  id?: string;
  category: Category;
  name: string;
  subtype?: string;
  notes?: string;
}): Category {
  if (g.id) {
    const fixed = readCorrection(g.id);
    if (fixed) return fixed.category;
  }
  if (g.category !== "other") return g.category;
  const text = `${g.name} ${g.subtype ?? ""} ${styleNotes(g.notes)}`;
  return wordsCategory(text) ?? "other";
}
