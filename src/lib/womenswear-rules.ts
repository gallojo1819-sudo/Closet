/**
 * Pass/fail styling for womenswear looks. Called only when the wardrobe is
 * "womens" or "both", and only when the look holds a one-piece, a skirt, or
 * womenswear footwear. No scores. Absent or "mens" never reaches this file.
 */
import { cutFitOf, legOf, lengthOf } from "./cut-read.ts";
import { isOnePiece } from "./one-piece.ts";
import { slotOf } from "./style.ts";
import type { Garment } from "./types.ts";

export const W_SHOE_COLD = "W-SHOE-COLD";
export const W_SHOE_WET = "W-SHOE-WET";
export const W_PROP_1 = "W-PROP-1";

const COLD_F = 50;

function blob(g: Garment): string {
  return `${g.subtype ?? ""} ${g.name ?? ""} ${g.material ?? ""} ${g.notes ?? ""}`.toLowerCase();
}

function isSkirt(g: Garment): boolean {
  if (!/\bskirts?\b/.test(blob(g))) return false;
  return slotOf(g) === "bottom" || g.category === "bottom";
}

function isLoafer(g: Garment): boolean {
  return /\bloafers?\b/.test(blob(g));
}

function isSandal(g: Garment): boolean {
  return /\bsandals?\b/.test(blob(g));
}

function isBalletFlat(g: Garment): boolean {
  if (isSandal(g)) return false;
  return /\bballet flats?\b|\bflats?\b/.test(blob(g));
}

function isAnkleOrKneeBoot(g: Garment): boolean {
  return /\bankle boots?\b|\bknee[- ]high boots?\b/.test(blob(g));
}

function isOpenHeel(g: Garment): boolean {
  const b = blob(g);
  if (/\bopen[- ]?heels?\b/.test(b)) return true;
  if (!/\b(heels?|pumps?|stilettos?)\b/.test(b)) return false;
  return /\b(open(?:\s|-)?toe|open|strappy|peep[- ]?toe)\b/.test(b);
}

/** Heels, sandals, ballet flats, ankle boots, knee-high boots. Loafers do not count. */
function isWomenswearShoe(g: Garment): boolean {
  if (slotOf(g) !== "footwear" && g.category !== "footwear") return false;
  const b = blob(g);
  return (
    isSandal(g) ||
    /\b(heels?|pumps?|stilettos?)\b/.test(b) ||
    isBalletFlat(g) ||
    isAnkleOrKneeBoot(g)
  );
}

function lookUsesRules(pieces: readonly Garment[]): boolean {
  for (const g of pieces) {
    if (isOnePiece(g) || isSkirt(g) || isWomenswearShoe(g)) return true;
  }
  return false;
}

function measuredHigh(ctx: {
  weatherF?: number;
  conditions?: { highF?: number };
}): number | undefined {
  const high = ctx.conditions?.highF;
  if (typeof high === "number" && Number.isFinite(high)) return high;
  const f = ctx.weatherF;
  if (typeof f === "number" && Number.isFinite(f)) return f;
  return undefined;
}

function shoesOf(pieces: readonly Garment[]): Garment[] {
  return pieces.filter(
    (g) => slotOf(g) === "footwear" || g.category === "footwear",
  );
}

/** Sandals and open heels under a measured high of 50°F. Loafers, flats, and ankle or knee-high boots stay. */
function coldOpenShoe(g: Garment, high: number | undefined): boolean {
  if (high === undefined || high >= COLD_F) return false;
  if (isLoafer(g) || isBalletFlat(g) || isAnkleOrKneeBoot(g)) return false;
  return isSandal(g) || isOpenHeel(g);
}

function isSuede(g: Garment): boolean {
  const material = (g.material ?? "").toLowerCase();
  const name = `${g.name ?? ""} ${g.subtype ?? ""}`.toLowerCase();
  return material.includes("suede") || name.includes("suede");
}

function suedeHeelOrBoot(g: Garment): boolean {
  if (!isSuede(g)) return false;
  return /\b(heels?|pumps?|stilettos?|boots?)\b/.test(blob(g));
}

function hemOf(g: Garment): "cropped" | "regular" | "long" | undefined {
  const stored = lengthOf(g);
  if (stored) return stored;
  const b = blob(g);
  if (/\bmini\b/.test(b)) return "cropped";
  if (/\bmidi\b/.test(b)) return "regular";
  if (/\bmaxi\b/.test(b)) return "long";
  return undefined;
}

function isCroppedPiece(g: Garment): boolean {
  return hemOf(g) === "cropped" || /\bcropped\b/.test(blob(g));
}

function isTucked(g: Garment): boolean {
  if (g.tuck === "in") return true;
  return /\btucked\b|\btuck in\b/.test(`${g.notes ?? ""}`.toLowerCase());
}

function voluminousTop(g: Garment): boolean {
  const fit = cutFitOf(g);
  if (fit === "oversized" || fit === "boxy") return true;
  if (g.fit === "oversized") return true;
  return /\b(oversized|voluminous|billowy|balloon)\b/.test(blob(g));
}

function voluminousBottom(g: Garment): boolean {
  if (legOf(g) === "wide") return true;
  const b = blob(g);
  if (/\b(wide[- ]?leg|voluminous|palazzo|balloon|baggy|barrel)\b/.test(b))
    return true;
  return /\bskirts?\b/.test(b) && /\b(full|circle|voluminous)\b/.test(b);
}

function isMidiSkirt(g: Garment): boolean {
  return isSkirt(g) && /\bmidi\b/.test(blob(g));
}

function isMidiOrMaxiDress(g: Garment): boolean {
  if (!isOnePiece(g)) return false;
  const b = blob(g);
  return /\bdress(?:es)?\b/.test(b) && /\b(midi|maxi)\b/.test(b);
}

function croppedJacketWithMidi(pieces: readonly Garment[]): boolean {
  const jacket = pieces.find(
    (g) =>
      (slotOf(g) === "outerwear" || g.category === "outerwear") &&
      isCroppedPiece(g),
  );
  if (!jacket) return false;
  return pieces.some((g) => isMidiSkirt(g) || isMidiOrMaxiDress(g));
}

function proportionFail(pieces: readonly Garment[]): boolean {
  if (croppedJacketWithMidi(pieces)) return false;
  const tops = pieces.filter((g) => {
    const slot = slotOf(g);
    return (slot === "top" || g.category === "top") && !isOnePiece(g);
  });
  const bottoms = pieces.filter(
    (g) => slotOf(g) === "bottom" || g.category === "bottom",
  );
  for (const top of tops) {
    if (!voluminousTop(top)) continue;
    for (const bottom of bottoms) {
      if (!voluminousBottom(bottom)) continue;
      if (
        isTucked(top) ||
        isTucked(bottom) ||
        isCroppedPiece(top) ||
        isCroppedPiece(bottom)
      )
        continue;
      return true;
    }
  }
  return false;
}

/**
 * Hard ids for one look. Empty when the look is not a womenswear shape.
 * Weather is a measured high or a wet flag. Nothing here invents a temperature.
 */
export function womenswearRuleIds(
  pieces: readonly Garment[],
  ctx: { weatherF?: number; conditions?: { highF?: number; wet?: boolean } },
): string[] {
  if (!lookUsesRules(pieces)) return [];
  const ids: string[] = [];
  const high = measuredHigh(ctx);
  const shoes = shoesOf(pieces);
  for (const shoe of shoes) {
    if (coldOpenShoe(shoe, high)) {
      ids.push(W_SHOE_COLD);
      break;
    }
  }
  if (ctx.conditions?.wet === true) {
    for (const shoe of shoes) {
      if (suedeHeelOrBoot(shoe)) {
        ids.push(W_SHOE_WET);
        break;
      }
    }
  }
  if (proportionFail(pieces)) ids.push(W_PROP_1);
  return ids;
}
