import type { Garment, Season } from "../types.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import type { BuyCandidate } from "./candidate.ts";
import { overlapOf, type Overlap } from "./overlap.ts";
import { buyCheckOutfits, type BuyCheckConditions, type BuyOutfits } from "./outfits.ts";
import { gapMatch, verdictOf, type GapHit, type Verdict } from "./verdict.ts";

export type BuyCheckResult = {
  overlap: Overlap;
  outfits: BuyOutfits;
  gap: GapHit | null;
  verdict: Verdict;
};

export function assembleBuyCheck(
  candidate: BuyCandidate,
  garments: Garment[],
  opts: {
    wardrobe: WardrobeMode;
    season?: Season;
    today?: string;
    conditions?: BuyCheckConditions | null;
  },
): BuyCheckResult {
  const overlap = overlapOf(candidate, garments, opts.wardrobe);
  const outfits = buyCheckOutfits(candidate, garments, opts);
  const gap = gapMatch(candidate, garments, opts.wardrobe);
  const verdict = verdictOf({
    candidate,
    overlap,
    outfits,
    gap,
    wardrobe: opts.wardrobe,
    garments,
  });
  return { overlap, outfits, gap, verdict };
}
