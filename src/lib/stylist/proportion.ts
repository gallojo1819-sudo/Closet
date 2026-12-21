/**
 * Hem and proportion clashes from the photo-read cut fields.
 * Unknown fields produce no hit. Existing text rules (isShortOuter, JKT-LAY-9,
 * JKT-LAY-10) stay as they are.
 */
import { cutFitOf, legOf, lengthOf, weightOf } from "../cut-read.ts";
import { sportCoatPiece } from "../outfit-rules.ts";
import type { Garment } from "../types.ts";
import { wearSlot } from "./jackets.ts";

export type ProportionHits = { hard: string[]; soft: string[] };

function slotOfPiece(g: Garment): string {
  const worn = wearSlot(g);
  if (worn) return worn;
  if (g.category === "outerwear") return "outer";
  if (g.category === "bottom") return "bottom";
  if (g.category === "footwear") return "shoe";
  if (g.category === "top" || g.category === "dress") return "top";
  return "";
}

function isOuter(g: Garment): boolean {
  return slotOfPiece(g) === "outer";
}

function isTopOrMid(g: Garment): boolean {
  const slot = slotOfPiece(g);
  return slot === "top" || slot === "mid";
}

function isKnit(g: Garment): boolean {
  const b = `${g.subtype ?? ""} ${g.name ?? ""} ${g.material ?? ""}`.toLowerCase();
  if (/hoodie|\bpolos?\b/.test(b) && !/knit|sweater/.test(b)) return false;
  return /knit|sweater|cable|cardigan|crew|merino|cashmere/.test(b) || g.knitWeight != null;
}

function croppedOuter(pieces: readonly Garment[]): Garment | undefined {
  return pieces.find((g) => isOuter(g) && lengthOf(g) === "cropped");
}

/** Older rows with no stored cut fields skip the regex readers. */
function hasStoredCut(g: Garment): boolean {
  return g.cutLength != null || g.cutFit != null || g.legCut != null || g.knitWeight != null;
}

function anyStoredCut(pieces: readonly Garment[]): boolean {
  for (const g of pieces) if (hasStoredCut(g)) return true;
  return false;
}

/**
 * Hard and soft proportion ids for one look. Empty when every cut field is unknown.
 */
export function proportionHits(pieces: readonly Garment[]): ProportionHits {
  if (!anyStoredCut(pieces)) return { hard: [], soft: [] };
  const hard: string[] = [];
  const soft: string[] = [];
  const outer = pieces.find(isOuter);
  const unders = pieces.filter(isTopOrMid);
  const bottom = pieces.find((g) => slotOfPiece(g) === "bottom");

  if (outer && sportCoatPiece(outer)) {
    for (const knit of unders.filter(isKnit)) {
      const heavy = weightOf(knit) === "heavy";
      const roomy = cutFitOf(knit) === "oversized" || cutFitOf(knit) === "boxy";
      if (heavy || roomy) {
        hard.push("CUT-KNIT-1");
        break;
      }
    }
  }

  const cropped = croppedOuter(pieces);
  if (cropped) {
    for (const top of unders) {
      if (lengthOf(top) === "long") {
        if (!soft.includes("CUT-LEN-1")) soft.push("CUT-LEN-1");
        if (isKnit(top) && weightOf(top) === "heavy" && !hard.includes("CUT-LEN-2")) {
          hard.push("CUT-LEN-2");
        }
      }
    }
    if (bottom && legOf(bottom) === "wide") {
      const bulkyTop = unders.some((t) => cutFitOf(t) === "oversized" || cutFitOf(t) === "boxy");
      if (bulkyTop) soft.push("CUT-LEG-1");
    }
  }

  return { hard, soft };
}

/** Cropped outer with a tapered or straight leg: a draw nudge, never a fail. */
export function croppedLegNudge(pieces: readonly Garment[]): boolean {
  if (!anyStoredCut(pieces)) return false;
  const cropped = croppedOuter(pieces);
  if (!cropped) return false;
  const bottom = pieces.find((g) => slotOfPiece(g) === "bottom");
  if (!bottom) return false;
  const leg = legOf(bottom);
  return leg === "tapered" || leg === "straight";
}
