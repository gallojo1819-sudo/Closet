/**
 * Gap match against What's Missing, then the seven verdict branches.
 */
import { isOnePiece } from "../one-piece.ts";
import { isLinenPiece } from "../style.ts";
import type { Garment } from "../types.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import { realPieceCount, WHATS_MISSING_MIN_PIECES, whatsMissingShell } from "../whats-missing.ts";
import type { BuyCandidate } from "./candidate.ts";
import {
  ADD_MORE_PIECES,
  BUY_HEADLINE,
  gapWhy,
  MAYBE_NO_OUTFIT,
  MAYBE_NOT_GAP,
  MAYBE_OVERLAP,
  NO_OUTFIT,
  NOT_CHECKED,
  NOT_CHECKED_WHY,
  OVERLAP_ONLY,
  SKIP_HEADLINE,
  usefulWhy,
} from "./copy.ts";
import { jobKeyOf, type Overlap } from "./overlap.ts";
import type { BuyOutfits } from "./outfits.ts";

export type GapHit = { title: string; body: string };

export type VerdictKind = "buy" | "maybe" | "skip" | "none";

export type Verdict = { verdict: VerdictKind; headline: string; why: string };

const LIGHT = new Set(["white", "ivory", "cream"]);
const BROWN = new Set(["brown", "chocolate"]);
const WINE = new Set(["burgundy", "maroon", "wine"]);
const EARTH = new Set(["khaki", "olive", "tan"]);
const NEUTRAL = new Set(["beige", "tan", "camel", "khaki", "navy", "black", "grey", "olive", "brown"]);

function colorIn(color: string | null, set: Set<string>): boolean {
  return color !== null && set.has(color);
}

function isMidi(g: Garment): boolean {
  const blob = `${g.name} ${g.subtype} ${g.cutLength ?? ""}`.toLowerCase();
  if (/\bmidi\b/.test(blob)) return true;
  return (g.category === "dress" || isOnePiece(g)) && g.cutLength === "regular";
}

function fillsGap(title: string, candidate: BuyCandidate): boolean {
  const g = candidate.piece;
  const key = jobKeyOf(g);
  switch (title) {
    case "White oxford":
      return key.slot === "top" && key.kind === "shirt" && colorIn(key.color, LIGHT);
    case "Brown loafer":
      return key.kind === "loafer" && colorIn(key.color, BROWN);
    case "Burgundy loafer":
      return key.kind === "loafer" && colorIn(key.color, WINE);
    case "Khaki chino":
      return (
        key.slot === "bottom" &&
        (key.kind === "chino" || key.kind === "tailored trouser") &&
        colorIn(key.color, EARTH)
      );
    case "Linen camp shirt":
      return key.slot === "top" && key.kind === "shirt" && isLinenPiece(g);
    case "White blouse or shirt":
      return key.slot === "top" && (key.kind === "blouse" || key.kind === "shirt") && colorIn(key.color, LIGHT);
    case "Tailored blazer":
      return key.kind === "sport coat";
    case "Classic flats or loafers":
      return key.kind === "flat" || key.kind === "loafer";
    case "Midi dress":
      return key.slot === "dress" && key.kind === "dress" && isMidi(g);
    case "Tailored trousers":
      return key.kind === "tailored trouser";
    case "Neutral trench or jacket":
      return (
        (key.kind === "coat" || key.kind === "casual jacket") &&
        colorIn(key.color, NEUTRAL)
      );
    default:
      return false;
  }
}

export function gapMatch(
  candidate: BuyCandidate,
  garments: Garment[],
  wardrobe: WardrobeMode,
): GapHit | null {
  const view = whatsMissingShell(garments, { wardrobe });
  if (!view.show) return null;
  for (const item of view.items) {
    if (fillsGap(item.title, candidate)) return { title: item.title, body: item.body };
  }
  return null;
}

function isDressOrSkirt(g: Garment): boolean {
  if (isOnePiece(g) || g.category === "dress") return true;
  return /\bskirts?\b/i.test(`${g.name} ${g.subtype}`);
}

function withFewPieces(why: string, garments: Garment[]): string {
  if (realPieceCount(garments) >= WHATS_MISSING_MIN_PIECES) return why;
  return `${why} ${ADD_MORE_PIECES}`;
}

export function verdictOf(input: {
  candidate: BuyCandidate;
  overlap: Overlap;
  outfits: BuyOutfits;
  gap: GapHit | null;
  wardrobe: WardrobeMode;
  garments: Garment[];
}): Verdict {
  const { candidate, overlap, outfits, gap, wardrobe, garments } = input;
  const same = overlap.same.length;
  const close = overlap.close.length;
  const n = outfits.looks.length;
  const accessory = candidate.piece.category === "accessory" || jobKeyOf(candidate.piece).slot === "accessory";

  if (wardrobe === "mens" && isDressOrSkirt(candidate.piece)) {
    return { verdict: "none", headline: NOT_CHECKED, why: withFewPieces(NOT_CHECKED_WHY, garments) };
  }
  if (accessory) {
    return { verdict: "none", headline: OVERLAP_ONLY, why: withFewPieces(overlap.line, garments) };
  }
  if (gap && n >= 1 && same <= 1) {
    return { verdict: "buy", headline: BUY_HEADLINE, why: withFewPieces(gapWhy(gap.title, n), garments) };
  }
  if (same >= 2 || (same === 1 && n === 0)) {
    return { verdict: "skip", headline: SKIP_HEADLINE, why: withFewPieces(overlap.line, garments) };
  }
  if (same === 1 || (same === 0 && close >= 2)) {
    const why = same === 1 ? overlap.line : (overlap.closeLine ?? overlap.line);
    return { verdict: "maybe", headline: MAYBE_OVERLAP, why: withFewPieces(why, garments) };
  }
  if (n === 0) {
    return { verdict: "maybe", headline: MAYBE_NO_OUTFIT, why: withFewPieces(NO_OUTFIT, garments) };
  }
  return { verdict: "maybe", headline: MAYBE_NOT_GAP, why: withFewPieces(usefulWhy(n), garments) };
}
