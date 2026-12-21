/**
 * Cross-lane mix check for Experiment. Kept apart from the storage switch so
 * the rule engine can read it without pulling React.
 */
import { sportCoatPiece } from "./outfit-rules.ts";
import type { Garment } from "./types.ts";

function blob(g: Garment): string {
  return `${g.name} ${g.subtype} ${g.category} ${g.material} ${g.notes}`.toLowerCase();
}

function isStreet(g: Garment): boolean {
  const t = blob(g);
  return /sneaker|runner|trainer/.test(t) || /hoodie|graphic|sweatshirt/.test(t);
}

function isTailored(g: Garment): boolean {
  return g.formality >= 4 || sportCoatPiece(g) || /trouser|oxford|loafer/.test(blob(g));
}

/** Soft ids Experiment may waive. Hard hits with the same ids still fail. */
export const EXPERIMENT_SOFT_IDS: ReadonlySet<string> = new Set([
  "JKT-FORM-1",
  "JKT-FORM-2",
  "TREND-BLAZER-CASUAL",
  "COLOR-HARMONY",
  "PATTERN-SCALE",
]);

/** At most this many book looks may be looks that pass only because Experiment is on. */
export const EXPERIMENT_BOOK_QUOTA = 2;

function formalityLane(g: Garment): "casual" | "tailored" | null {
  const n = g.formality;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  if (n <= 2) return "casual";
  if (n >= 4) return "tailored";
  return null;
}

/**
 * A real cross-lane mix: pieces from at least two lanes, by the street /
 * tailored readers or by formality bucket.
 */
export function isCrossLaneMix(pieces: readonly Garment[]): boolean {
  let street = false;
  let tailored = false;
  let casual = false;
  let dressy = false;
  for (const g of pieces) {
    if (isStreet(g)) street = true;
    if (isTailored(g)) tailored = true;
    const lane = formalityLane(g);
    if (lane === "casual") casual = true;
    if (lane === "tailored") dressy = true;
  }
  return (street && tailored) || (casual && dressy);
}
