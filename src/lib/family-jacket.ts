/**
 * A family chip that requires a jacket, when no jacket in the pool can pass
 * this weather. The pick uses this to stop before the wide search. It is not
 * a new rule: WARMTH-FIT, JKT-COV-2 and JKT-WET-1 already fail those looks,
 * and none of those fails is waived.
 *
 * The outers are the ones the family already accepts. Under the mild-winter
 * line (55F) that list includes a field, suede, or Harrington jacket for
 * Preppy and Tailored (style-family.ts). A light shell or a wet suede still
 * fails here.
 */
import { seasonWarmth, type Season } from "./season.ts";
import { countsAsOuter, jacketInfo } from "./stylist/jackets.ts";
import type { StyleFamily } from "./style-family.ts";
import type { Garment } from "./types.ts";

function wetCloth(g: Garment): boolean {
  return /suede|shearling|sherpa/.test(`${g.material ?? ""} ${g.subtype ?? ""} ${g.name ?? ""}`.toLowerCase());
}

/** True when this jacket can be the outermost layer on a look the weather accepts. */
function jacketCanFaceWeather(g: Garment, season: Season, target: number, maxTop: number, wet: boolean): boolean {
  if (!countsAsOuter(g)) return false;
  if (wet && wetCloth(g)) return false;
  if (Math.abs((g.warmth ?? 0) - target) >= 2) return false;
  if (season === "winter") {
    const weight = jacketInfo(g).weight;
    if (weight === "heavy") return true;
    if (weight === "light") return false;
    if (maxTop + (g.warmth ?? 0) < 6) return false;
  }
  return true;
}

export function familyHasNoLegalJacket(args: {
  family: StyleFamily | null;
  requireOuter: boolean;
  outers: readonly Garment[];
  tops: readonly Garment[];
  season: Season;
  wet: boolean;
}): boolean {
  if (!args.family || !args.requireOuter) return false;
  const target = seasonWarmth(args.season);
  const maxTop = args.tops.reduce((max, g) => Math.max(max, g.warmth ?? 0), 0);
  return !args.outers.some((g) => jacketCanFaceWeather(g, args.season, target, maxTop, args.wet));
}
