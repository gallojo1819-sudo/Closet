/**
 * Style families for outfit generation. Part 1 owns the chips. Part 3 owns the
 * read-side correction table. This module does not write closet.v6, closet_meta,
 * or garments_v2.
 *
 * Selected family. Generation reads it from either place:
 *   - `PickOpts.family` or `PickOpts.occasion` when that string is a StyleFamily
 *   - `IdeaContext.occasion` / `weekRotationRow` / `rowWays` the same way
 *   - `dressThisPiece` / `pickDropWith` when their occasion argument is a StyleFamily
 * Old occasion ids (weekday, out, weekend, comfy, travel, client, dinner) are not
 * families. A saved look that still has one is classified by its clothes
 * (`familyOfSavedLook`), and the stored occasion is left as it was.
 *
 * Corrected types. Every family check runs pieces through `garmentForFamily`,
 * which is `readGarment` from garment-read.ts. That module is the one
 * correction table. This file does not keep a second one.
 *
 * Fields the rules read, after correction: id, category, subtype, name,
 * material, fit, warmth, colors, notes. They do not read brand.
 */
import { garmentMemo, piecesMemo } from "./garment-memo.ts";
import { readGarment } from "./garment-read.ts";
import type { Garment } from "./types.ts";
import { WEATHER_THRESHOLDS } from "./weather-core.ts";

export const STYLE_FAMILIES = ["streetwear", "preppy", "modern", "workwear", "tailored"] as const;

export type StyleFamily = (typeof STYLE_FAMILIES)[number];

/** Occasion ids saved looks still store. Not a family, and not rewritten. */
export const OLD_OCCASIONS = ["weekday", "out", "weekend", "comfy", "travel", "client", "dinner"] as const;

export type OldOccasion = (typeof OLD_OCCASIONS)[number];

/**
 * Fields family rules read on the garment `garmentForFamily` returns.
 * Part 3's correction has to supply these for the ids below.
 */
export const FAMILY_RULE_FIELDS = ["id", "category", "subtype", "name", "material", "fit", "warmth", "colors", "notes"] as const;

export function isStyleFamily(id: string | null | undefined): id is StyleFamily {
  return id === "streetwear" || id === "preppy" || id === "modern" || id === "workwear" || id === "tailored";
}

export function isOldOccasion(id: string | null | undefined): id is OldOccasion {
  return (
    id === "weekday" ||
    id === "out" ||
    id === "weekend" ||
    id === "comfy" ||
    id === "travel" ||
    id === "client" ||
    id === "dinner"
  );
}

/**
 * The garment generation classifies. The read-side table in garment-read.ts
 * supplies the photo-checked type. Same object when this id has no correction.
 * The stored closet row is not written.
 */
export function garmentForFamily(g: Garment): Garment {
  return readGarment(g);
}

export type SlotReader = (g: Garment) => string | null;

function textOf(g: Garment): string {
  return `${g.subtype ?? ""} ${g.name ?? ""} ${g.material ?? ""} ${g.notes ?? ""} ${(g.colors ?? []).join(" ")}`.toLowerCase();
}

/* Memoised per plate: garmentMemo misses when subtype, name, material, notes or colors change. */
function text(g: Garment): string {
  return garmentMemo(g, "family:text", textOf);
}

function subtype(g: Garment): string {
  return (g.subtype ?? "").toLowerCase();
}

/** Category, then the words slotTest uses, for callers that do not pass slotOf. */
export function defaultFamilySlot(g: Garment): string | null {
  const blob = text(g);
  const footwear = /\b(shoes?|loafers?|mules?|sneakers?|boots?|booties)\b/.test(blob);
  const bottom = /\b(pants?|chinos?|jeans?|trousers?|shorts?)\b/.test(blob);
  const hoodieTop = /\b(hoodies?|sweatshirts?)\b/.test(blob);
  const jacketWord = /\b(jackets?|blazers?|coats?|bombers?|chore|field|trucker|trench|harrington)\b/.test(blob);
  if (footwear && !bottom && !jacketWord) return "footwear";
  if (bottom && !jacketWord) return "bottom";
  if (hoodieTop) return "top";
  if (/\b(cardigans?|fleece|vests?)\b/.test(blob) || /zip[- ]?(up)?\s*(sweater|knit)/.test(blob) || subtype(g).includes("zip sweater")) {
    return "top";
  }
  if (jacketWord) return "outerwear";
  if (g.category === "top" || g.category === "bottom" || g.category === "footwear" || g.category === "outerwear" || g.category === "dress") {
    return g.category;
  }
  return null;
}

export function notAJacket(g: Garment): boolean {
  const blob = text(garmentForFamily(g));
  if (/\bhoodies?\b|\bsweatshirts?\b/.test(blob) && !/\bjacket\b/.test(blob)) return true;
  if (/\b(cardigans?|fleece)\b/.test(blob) && !/\b(jacket|blazer|coat)\b/.test(blob)) return true;
  if (/zip[- ]?(up)?\s*(sweater|knit)/.test(blob) || /zip sweater/.test(subtype(g))) return true;
  return false;
}

export function isSneaker(g: Garment): boolean {
  return /\bsneakers?\b|\btrainers?\b/.test(text(g));
}

/** The modern exception: a plain leather sneaker. Suede, star, and distressed stay streetwear. */
export function isPlainLeatherSneaker(g: Garment): boolean {
  if (!isSneaker(g)) return false;
  const blob = text(g);
  if (/suede|star|distressed|canvas|mesh/.test(blob)) return false;
  return /leather/.test(blob);
}

export function isLoafer(g: Garment): boolean {
  return /\bloafers?\b/.test(text(g));
}

export function isBrownLeatherBoot(g: Garment): boolean {
  const blob = text(g);
  if (!/\bboots?\b/.test(blob) || /sneaker/.test(blob)) return false;
  if (/suede|shearling|sherpa/.test(blob)) return false;
  const brown = /brown|tan/.test(blob) || (g.colors ?? []).some((c) => /brown|tan/.test(c.toLowerCase()));
  const leather = /leather/.test(blob) || (g.material ?? "").toLowerCase().includes("leather");
  return brown && leather;
}

export function isBlazer(g: Garment): boolean {
  return /\bblazers?\b|\bsport\s*coats?\b/.test(text(g));
}

/**
 * Preppy and Tailored may wear a field jacket, a suede jacket, or a Harrington
 * when the dress-outer temperature is strictly under this line. It is the
 * engine's winter line (MILD_WINTER_F). 55F and warmer stays on blazers.
 * Owner ruling, 2026-12-10.
 */
export const COLD_DRESS_OUTER_F = WEATHER_THRESHOLDS.MILD_WINTER_F;

export function coldDressOuterWeather(weatherF: number | undefined): boolean {
  return typeof weatherF === "number" && Number.isFinite(weatherF) && weatherF < COLD_DRESS_OUTER_F;
}

/**
 * The one temperature the cold-dress gate reads. A frozen daily high wins.
 * Otherwise the measured reading. A bucket degree is not a reading.
 */
export function dressOuterTempF(
  weather?: { highF?: number; f?: number; measured?: boolean } | null,
): number | undefined {
  const high = weather?.highF;
  if (typeof high === "number" && Number.isFinite(high)) return high;
  if (weather?.measured === true && typeof weather.f === "number" && Number.isFinite(weather.f)) return weather.f;
  return undefined;
}

/**
 * A field jacket, a suede jacket, or a Harrington. Category, subtype, name, and
 * material only: a suede shoe is not one, and a blazer is not one.
 */
export function isColdDressJacket(g: Garment): boolean {
  const piece = garmentForFamily(g);
  if (isBlazer(piece) || notAJacket(piece) || piece.category === "footwear") return false;
  const blob = `${piece.subtype ?? ""} ${piece.name ?? ""} ${piece.material ?? ""} ${piece.category ?? ""}`.toLowerCase();
  if (/\b(loafers?|sneakers?|trainers?|boots?|mules?|shoes?)\b/.test(blob) && !/\bjacket\b/.test(blob)) return false;
  const outer = piece.category === "outerwear" || /\b(jackets?|coats?)\b/.test(blob);
  if (!outer) return false;
  if (/\bharrington\b/.test(blob)) return true;
  if (/\bfield\b/.test(blob)) return true;
  return /\bsuede\b/.test(`${piece.material ?? ""} ${piece.subtype ?? ""} ${piece.name ?? ""}`.toLowerCase());
}

/** A blazer, or, on a cold reading, a field, suede, or Harrington jacket. */
function dressOuter(jacket: Garment, cold: boolean): boolean {
  return isBlazer(jacket) || (cold && isColdDressJacket(jacket));
}

export function isHeavySweater(g: Garment): boolean {
  const blob = text(g);
  if (/\bhoodies?\b|\bfleece\b/.test(blob)) return true;
  if (/\bcable\b|\bchunky\b|\bfair\s*isle\b|\bfairisle\b|\btextured\b/.test(blob)) return true;
  const ribbed = /\bribb?ed\b/.test(blob) || (g.material ?? "").toLowerCase().includes("rib");
  if (ribbed && (g.warmth ?? 0) >= 4 && !/\bpolos?\b/.test(blob)) return true;
  return false;
}

/** Subtype sweater wins over a stored name that still says sweatshirt. */
export function isSweatshirt(g: Garment): boolean {
  const sub = subtype(g);
  if (/\bsweater\b/.test(sub) && !/sweatshirt/.test(sub)) return false;
  return /\bsweatshirts?\b/.test(`${sub} ${g.name ?? ""}`.toLowerCase());
}

export function isHoodie(g: Garment): boolean {
  return /\bhoodies?\b/.test(text(g));
}

export function isGraphicTop(g: Garment): boolean {
  const blob = text(garmentForFamily(g));
  return /\bgraphic\b|\blogo\b|\bflag\b/.test(blob);
}

/**
 * A collarless tee or henley. A graphic, a hoodie, and a sweatshirt stay out.
 * The book may use one as a Modern or Workwear top. Today and the engine page do not.
 */
export function isPlainTee(g: Garment): boolean {
  if (isGraphicTop(g) || isHoodie(g) || isSweatshirt(g)) return false;
  return /\bt-?shirts?\b|\btees?\b|\bhenleys?\b/.test(text(g));
}

/** Book supply only. Absent, the family rules stay as written. */
export type FamilyFitOptions = {
  widen?: boolean;
  /** Experiment: a dressable piece from another lane may join the draw. */
  experiment?: boolean;
  /** Absent or "mens" keeps the family rules as they are. */
  wardrobe?: "mens" | "womens" | "both";
};

export function isStreetwearTop(g: Garment): boolean {
  if (isHoodie(g) || isSweatshirt(g)) return true;
  if (isGraphicTop(g)) return true;
  /* A fleece pullover is the sweatshirt's neighbour. It is still not a jacket. */
  if (/\bfleece\b/.test(text(g)) && !/\bjacket\b/.test(text(g))) return true;
  return false;
}

/** Worn open over another top it is the jacket. Alone, it is the shirt. */
export function isOvershirt(g: Garment): boolean {
  return /\bovershirts?\b/.test(text(g));
}

export function isFineKnit(g: Garment): boolean {
  if (isHeavySweater(g) || isHoodie(g) || isSweatshirt(g)) return false;
  const blob = text(g);
  return /\bcrewneck\b|\bcrew neck\b|\bmock[- ]neck\b|\bmerino\b|\bfine knit\b|\bsweaters?\b|\bknits?\b/.test(blob);
}

export function isZipLayer(g: Garment): boolean {
  const blob = text(garmentForFamily(g));
  return /zip/.test(blob) && /sweater|knit|fleece/.test(blob);
}

export function isCollaredShirt(g: Garment): boolean {
  if (isGraphicTop(g) || isHoodie(g) || isSweatshirt(g) || isFineKnit(g)) return false;
  const blob = text(g);
  if (/\bflannels?\b|\bdenim shirt\b|\btees?\b|\bt-?shirts?\b/.test(blob)) return false;
  return /\bpolos?\b|\bgingham\b|\bcamp\b|\bbutton[- ]?downs?\b|\bbutton[- ]?ups?\b|\boxfords?\b|\bshirts?\b/.test(blob);
}

export function isPreppyTop(g: Garment): boolean {
  const blob = text(g);
  if (/\bpolos?\b|\bgingham\b|\bcamp\b|\bbutton[- ]?downs?\b|\bbutton[- ]?ups?\b|\boxfords?\b/.test(blob) && !isGraphicTop(g)) {
    return true;
  }
  if (isCollaredShirt(g)) return true;
  if (/\bcable\b/.test(blob)) return true;
  if (isFineKnit(g) && !isZipLayer(g)) return true;
  return false;
}

export function isWorkwearTop(g: Garment): boolean {
  const blob = text(garmentForFamily(g));
  if (/\bflannels?\b/.test(blob) && !/\btrousers?\b|\bpants?\b/.test(subtype(g))) return true;
  if (/\bdenim shirt\b/.test(blob)) return true;
  if (/\bdenim\b/.test(blob) && /\bshirts?\b/.test(blob)) return true;
  return false;
}

export function isJeans(g: Garment): boolean {
  const blob = text(garmentForFamily(g));
  if (/\btrousers?\b/.test(blob) && !/\bjeans?\b/.test(blob)) return false;
  return /\bjeans?\b|\bdenim\b/.test(blob);
}

export function isRelaxedJeans(g: Garment): boolean {
  return isJeans(g) && (g.fit === "relaxed" || /\brelaxed\b/.test(text(g)));
}

export function isDistressedJeans(g: Garment): boolean {
  return isJeans(g) && /\bdistressed\b|\bfrayed\b|\bripped\b/.test(text(g));
}

export function isChinos(g: Garment): boolean {
  return /\bchinos?\b/.test(text(g));
}

export function isCords(g: Garment): boolean {
  return /\bcords?\b|\bcorduroy\b/.test(text(g));
}

export function isPleatedDressTrouser(g: Garment): boolean {
  const blob = text(g);
  if (/\bjeans?\b/.test(blob)) return false;
  return /\bpleat/.test(blob) && /\btrousers?\b|\bslacks?\b|\bdress pants?\b|\bpants?\b/.test(blob);
}

export function isPinstripeTrouser(g: Garment): boolean {
  const blob = text(g);
  return /\bpinstripe\b|\bpin[- ]stripe\b|\bchalk[- ]?stripe\b/.test(blob) && /\btrousers?\b|\bpants?\b/.test(blob);
}

export function isCleanTrouser(g: Garment): boolean {
  if (isJeans(g) || isChinos(g) || isCords(g) || isPleatedDressTrouser(g) || isPinstripeTrouser(g)) return false;
  return /\btrousers?\b/.test(text(g));
}

/**
 * Pleated wool that is not a dress trouser and not linen. Modern can wear it.
 * Workwear still refuses every pleated dress trouser, including these.
 */
export function isCleanPleatedWool(g: Garment): boolean {
  if (isLinen(g) || isJeans(g) || isChinos(g) || isCords(g)) return false;
  const blob = text(g);
  if (!/\bpleat/.test(blob) || !/\btrousers?\b/.test(blob)) return false;
  if (/\bdress\b/.test(blob)) return false;
  const material = (g.material ?? "").trim().toLowerCase();
  const woolCloth = !material || /\bwool\b|\bwoven\b|\bworsted\b|\bflannel\b/.test(`${material} ${blob}`);
  if (/\bwool\b/.test(`${material} ${blob}`)) return true;
  return (/\bgrey\b|\bgray\b/.test(blob)) && woolCloth;
}

export function isTrackPant(g: Garment): boolean {
  return /\btrack pants?\b|\bsweatpants?\b|\bjoggers?\b/.test(text(g));
}

export function isBlackFleeceTrack(g: Garment): boolean {
  if (!isTrackPant(g) && !/\btrack pants?\b/.test(text(g))) return false;
  const blob = text(g);
  return /\bfleece\b/.test(blob) && /\bblack\b/.test(blob);
}

export function isLinen(g: Garment): boolean {
  return /\blinen\b/.test(text(g));
}

export function isFlannel(g: Garment): boolean {
  return /\bflannels?\b/.test(text(g));
}

function isStreetwearJacket(g: Garment): boolean {
  if (isBlazer(g) || notAJacket(g)) return false;
  const blob = text(g);
  if (/\bvarsity\b|\bletterman\b/.test(blob)) return true;
  if (/\bdenim\b/.test(blob) && /\bjacket\b|\btrucker\b|\bovershirt\b/.test(blob)) return true;
  if (/\bbomber\b|\btoggle\b/.test(blob)) return true;
  return false;
}

function isCasualJacket(g: Garment): boolean {
  if (isBlazer(g) || notAJacket(g)) return false;
  const blob = text(g);
  if (/\bvarsity\b|\bletterman\b/.test(blob)) return false;
  return /\bjacket\b|\bchore\b|\bfield\b|\btrucker\b|\bbomber\b|\btoggle\b|\bharrington\b|\bovershirt\b|\bsuede\b|\bshearling\b/.test(blob);
}

function isWorkwearJacket(g: Garment): boolean {
  if (isBlazer(g) || notAJacket(g)) return false;
  return /\bchore\b|\bfield\b/.test(text(g));
}

type LookParts = {
  tops: Garment[];
  layers: Garment[];
  jackets: Garment[];
  bottoms: Garment[];
  shoes: Garment[];
};

function partsOf(pieces: Garment[], slotOfPiece: SlotReader): LookParts | null {
  const tops: Garment[] = [];
  const layers: Garment[] = [];
  const jackets: Garment[] = [];
  const bottoms: Garment[] = [];
  const shoes: Garment[] = [];
  const overshirts: Garment[] = [];
  for (const g of pieces) {
    const slot = slotOfPiece(g);
    if (slot === "accessory") continue;
    if (slot === "bottom") {
      bottoms.push(g);
      continue;
    }
    if (slot === "footwear") {
      shoes.push(g);
      continue;
    }
    /* An overshirt is the jacket when another top is already in the look, and the top when it is alone. */
    if (isOvershirt(g)) {
      overshirts.push(g);
      continue;
    }
    if (notAJacket(g) || isZipLayer(g)) {
      layers.push(g);
      continue;
    }
    if (slot === "outerwear" || (isBlazer(g) && slot !== "top" && slot !== "bottom" && slot !== "footwear")) {
      jackets.push(g);
      continue;
    }
    if (slot === "top" || slot === "dress") {
      tops.push(g);
      continue;
    }
    return null;
  }
  if (overshirts.length) {
    if (tops.length || layers.length) jackets.push(...overshirts);
    else tops.push(...overshirts);
  }
  return { tops, layers, jackets, bottoms, shoes };
}

/** A fine knit over a collared shirt. A cable or chunky knit is not this. */
function knitOverShirt(parts: LookParts): { knit: Garment; shirt: Garment } | null {
  if (parts.tops.length !== 2 || parts.layers.length !== 0) return null;
  const knit = parts.tops.find((g) => isFineKnit(g));
  const shirt = parts.tops.find((g) => isCollaredShirt(g));
  if (!knit || !shirt || knit.id === shirt.id) return null;
  if (isHeavySweater(knit)) return null;
  return { knit, shirt };
}

function onePieceFamily(pieces: Garment[], slotOfPiece: SlotReader): boolean {
  let dress = 0;
  let shoe = 0;
  let bottom = 0;
  for (const g of pieces) {
    const slot = slotOfPiece(g);
    if (slot === "bottom") bottom += 1;
    else if (slot === "footwear") shoe += 1;
    else if (slot === "dress" || g.category === "dress" || /\b(jumpsuits?|rompers?|playsuits?)\b/.test(text(g))) dress += 1;
  }
  return dress === 1 && shoe === 1 && bottom === 0;
}

function oneCore(parts: LookParts): boolean {
  if (parts.bottoms.length !== 1 || parts.shoes.length !== 1) return false;
  if (parts.jackets.length > 1 || parts.layers.length > 1) return false;
  const primary = parts.tops.length;
  if (primary === 1) return true;
  if (primary === 2) return knitOverShirt(parts) !== null;
  return primary === 0 && parts.layers.length === 1;
}

function linenWithFlannel(pieces: Garment[]): boolean {
  return pieces.some(isLinen) && pieces.some(isFlannel);
}

function topOf(parts: LookParts): Garment | null {
  return parts.tops[0] ?? parts.layers[0] ?? null;
}

function streetwearLook(parts: LookParts): boolean {
  const top = topOf(parts);
  const bottom = parts.bottoms[0];
  const shoe = parts.shoes[0];
  const jacket = parts.jackets[0];
  if (!top || !bottom || !shoe) return false;
  if (!isStreetwearTop(top) && !(parts.tops.length === 0 && isStreetwearTop(parts.layers[0]!))) return false;
  if (isBlazer(top)) return false;
  const jeansOk = isRelaxedJeans(bottom) || isDistressedJeans(bottom);
  if (!jeansOk && !isBlackFleeceTrack(bottom)) return false;
  if (!isSneaker(shoe)) return false;
  if (jacket && !isStreetwearJacket(jacket)) return false;
  return true;
}

function heavyKnitLayer(parts: LookParts): boolean {
  return parts.layers.some((g) => isHeavySweater(g));
}

function preppyLook(parts: LookParts, cold: boolean, widen: boolean): boolean {
  const stack = knitOverShirt(parts);
  const top = stack?.shirt ?? topOf(parts);
  const bottom = parts.bottoms[0];
  const shoe = parts.shoes[0];
  const jacket = parts.jackets[0];
  if (!top || !bottom || !shoe) return false;
  if (isSneaker(shoe) || !isLoafer(shoe)) return false;
  if (!isChinos(bottom) && !isCords(bottom) && !(widen && isCleanTrouser(bottom))) return false;
  if (isPleatedDressTrouser(bottom)) return false;
  if (jacket && dressOuter(jacket, cold) && heavyKnitLayer(parts)) return false;
  if (stack && (isHeavySweater(stack.knit) || (jacket && !dressOuter(jacket, cold)))) return false;
  if (jacket) {
    if (!dressOuter(jacket, cold)) return false;
    if (isHeavySweater(top) || isHoodie(top) || isSweatshirt(top) || (stack && isHeavySweater(stack.knit)) || heavyKnitLayer(parts)) return false;
    if (stack) return true;
    if (!isCollaredShirt(top) && !/\bpolos?\b/.test(text(top)) && !isFineKnit(top)) return false;
    return true;
  }
  if (stack) return true;
  if (/\bcable\b/.test(text(top)) && !isBlazer(top)) return true;
  return isPreppyTop(top) && !isHeavySweater(top);
}

function modernLook(parts: LookParts, widen: boolean): boolean {
  const stack = knitOverShirt(parts);
  const top = stack?.knit ?? topOf(parts);
  const bottom = parts.bottoms[0];
  const shoe = parts.shoes[0];
  const jacket = parts.jackets[0];
  if (!top || !bottom || !shoe) return false;
  const knit = isFineKnit(top) || (parts.tops.length === 0 && isZipLayer(top)) || (widen && !stack && isPlainTee(top));
  if (!knit || isHeavySweater(top) || isHoodie(top) || isSweatshirt(top)) return false;
  const straightJean = isJeans(bottom) && !isRelaxedJeans(bottom) && !isDistressedJeans(bottom);
  if (!straightJean && !isCleanTrouser(bottom) && !isCleanPleatedWool(bottom)) return false;
  if (!isLoafer(shoe) && !isPlainLeatherSneaker(shoe)) return false;
  if (jacket && !isCasualJacket(jacket)) return false;
  if (jacket && isZipLayer(jacket)) return false;
  return true;
}

function workwearLook(parts: LookParts, widen: boolean): boolean {
  const top = topOf(parts);
  const bottom = parts.bottoms[0];
  const shoe = parts.shoes[0];
  const jacket = parts.jackets[0];
  if (!top || !bottom || !shoe) return false;
  if (!isWorkwearTop(top) && !(widen && isPlainTee(top))) return false;
  if (isSneaker(shoe) || isLoafer(shoe) || !isBrownLeatherBoot(shoe)) return false;
  if (isPleatedDressTrouser(bottom)) return false;
  if (!isJeans(bottom) && !isCords(bottom)) return false;
  if (jacket && !isWorkwearJacket(jacket)) return false;
  return true;
}

function tailoredLook(parts: LookParts, cold: boolean): boolean {
  const stack = knitOverShirt(parts);
  const top = stack?.shirt ?? topOf(parts);
  const bottom = parts.bottoms[0];
  const shoe = parts.shoes[0];
  const jacket = parts.jackets[0];
  if (!top || !bottom || !shoe) return false;
  if (isSneaker(shoe) || !isLoafer(shoe)) return false;
  if (isHoodie(top) || isSweatshirt(top) || isHeavySweater(top) || (stack && isHeavySweater(stack.knit))) return false;
  if (jacket && dressOuter(jacket, cold) && heavyKnitLayer(parts)) return false;
  if (!stack && !isCollaredShirt(top) && !isFineKnit(top)) return false;
  if (!isPleatedDressTrouser(bottom) && !isPinstripeTrouser(bottom)) return false;
  if (jacket && !dressOuter(jacket, cold)) return false;
  if (jacket && (isHeavySweater(top) || (stack && isHeavySweater(stack.knit)) || heavyKnitLayer(parts))) return false;
  return true;
}

/**
 * The look is one top, one bottom, and one shoe, plus a jacket only when one
 * is present. A zip knit may be the layer instead of the jacket. Linen and
 * flannel never share a look. Under the mild-winter line (55F), Preppy and
 * Tailored may wear a field, suede, or Harrington jacket. Other season and
 * weather rules are not decided here.
 */
/* One id per slot reader, so a memoised verdict is never read back under a different reader. */
const READERS = new WeakMap<SlotReader, number>();
let readerIds = 0;

/** Pure in the pieces (by content serial), the family and the reader: memoised, same answer. */
export function lookFitsFamily(
  pieces: Garment[],
  family: StyleFamily,
  slotOfPiece: SlotReader = defaultFamilySlot,
  weatherF?: number,
  options?: FamilyFitOptions,
): boolean {
  let reader = READERS.get(slotOfPiece);
  if (reader === undefined) {
    reader = ++readerIds;
    READERS.set(slotOfPiece, reader);
  }
  /* A cold reading is a different verdict from a warm one. No reading stays the blazer rule.
     Widening is a separate verdict, and only when the caller asks for it. */
  const gate = coldDressOuterWeather(weatherF) ? "cold" : "base";
  const wide = options?.widen ? ":wide" : "";
  const modeKey = options?.wardrobe === "womens" || options?.wardrobe === "both" ? `:${options.wardrobe}` : "";
  return piecesMemo(pieces, `family:${family}:${reader}:${gate}${wide}${modeKey}`, (list) =>
    lookFitsFamilyUncached(list, family, slotOfPiece, weatherF, options),
  );
}

function lookFitsFamilyUncached(
  pieces: Garment[],
  family: StyleFamily,
  slotOfPiece: SlotReader,
  weatherF?: number,
  options?: FamilyFitOptions,
): boolean {
  const corrected = pieces.map(garmentForFamily);
  if (linenWithFlannel(corrected)) return false;
  if ((options?.wardrobe === "womens" || options?.wardrobe === "both") && onePieceFamily(corrected, slotOfPiece)) {
    return true;
  }
  const parts = partsOf(corrected, slotOfPiece);
  if (!parts || !oneCore(parts)) return false;
  const cold = coldDressOuterWeather(weatherF);
  const widen = options?.widen === true;
  switch (family) {
    case "streetwear":
      return streetwearLook(parts);
    case "preppy":
      return preppyLook(parts, cold, widen);
    case "modern":
      return modernLook(parts, widen);
    case "workwear":
      return workwearLook(parts, widen);
    case "tailored":
      return tailoredLook(parts, cold);
    default: {
      const neverFamily: never = family;
      return neverFamily;
    }
  }
}

/** A piece the draw may use while building this family. A locked piece is the caller's exception. */
export function pieceCanJoin(
  g: Garment,
  family: StyleFamily,
  slot: string | null,
  weatherF?: number,
  options?: FamilyFitOptions,
): boolean {
  const piece = garmentForFamily(g);
  const widen = options?.widen === true;
  const worn = slot ?? defaultFamilySlot(piece);
  if (worn === "accessory" || worn === null) return false;
  if (options?.wardrobe === "womens" || options?.wardrobe === "both") {
    if (worn === "dress" || piece.category === "dress" || /\b(jumpsuits?|rompers?|playsuits?)\b/.test(text(piece))) return true;
    if (worn === "outerwear") return true;
    if (worn === "footwear" && /\b(heels?|pumps?|stilettos?|flats|sandals?)\b/.test(text(piece))) return true;
  }
  if (options?.experiment) return worn === "top" || worn === "dress" || worn === "bottom" || worn === "footwear" || worn === "outerwear";
  if (worn === "footwear") {
    if (isSneaker(piece)) return family === "streetwear" || (family === "modern" && isPlainLeatherSneaker(piece));
    if (isLoafer(piece)) return family === "preppy" || family === "modern" || family === "tailored";
    if (isBrownLeatherBoot(piece)) return family === "workwear";
    return false;
  }
  if (worn === "bottom") {
    if (isBlackFleeceTrack(piece)) return family === "streetwear";
    if (isTrackPant(piece)) return false;
    if (isPinstripeTrouser(piece)) return family === "tailored";
    if (isPleatedDressTrouser(piece)) {
      if (family === "tailored") return true;
      if (family === "modern" && isCleanPleatedWool(piece)) return true;
      return false;
    }
    if (isChinos(piece)) return family === "preppy";
    if (isCords(piece)) return family === "preppy" || family === "workwear";
    if (isJeans(piece)) {
      if (family === "preppy" || family === "tailored") return false;
      if (family === "modern") return !isRelaxedJeans(piece) && !isDistressedJeans(piece);
      if (family === "streetwear") return isRelaxedJeans(piece) || isDistressedJeans(piece);
      return family === "workwear";
    }
    if (isCleanTrouser(piece)) return family === "modern" || (widen && family === "preppy");
    return false;
  }
  if (isOvershirt(piece)) return family === "streetwear" || family === "modern";
  if (notAJacket(piece) || isZipLayer(piece)) {
    if (isStreetwearTop(piece)) return family === "streetwear";
    if (/\bcable\b/.test(text(piece))) return family === "preppy";
    if (isZipLayer(piece) || isFineKnit(piece)) return family === "modern" || family === "preppy" || family === "tailored";
    return false;
  }
  if (worn === "outerwear" || isBlazer(piece)) {
    if (isBlazer(piece)) return family === "preppy" || family === "tailored";
    if (coldDressOuterWeather(weatherF) && isColdDressJacket(piece) && (family === "preppy" || family === "tailored")) return true;
    if (isWorkwearJacket(piece)) return family === "workwear" || family === "modern";
    if (isStreetwearJacket(piece)) return family === "streetwear" || (family === "modern" && isCasualJacket(piece));
    if (isCasualJacket(piece)) return family === "modern";
    return false;
  }
  if (isStreetwearTop(piece)) return family === "streetwear";
  if (isWorkwearTop(piece)) return family === "workwear";
  if (widen && isPlainTee(piece)) return family === "modern" || family === "workwear";
  if (isCollaredShirt(piece) || /\bpolos?\b|\bgingham\b|\bcamp\b/.test(text(piece))) {
    return family === "preppy" || family === "tailored";
  }
  if (/\bcable\b/.test(text(piece))) return family === "preppy";
  if (isFineKnit(piece)) return family === "modern" || family === "preppy" || family === "tailored";
  return false;
}

/**
 * Which family the clothes are. One match wins. Several matches prefer the
 * family whose marker is on the look (a blazer, a work boot, a sneaker).
 * Null when the clothes are not one of the five.
 */
export function familyOfClothes(pieces: Garment[], slotOfPiece: SlotReader = defaultFamilySlot): StyleFamily | null {
  const fits = STYLE_FAMILIES.filter((family) => lookFitsFamily(pieces, family, slotOfPiece));
  if (fits.length === 0) return null;
  if (fits.length === 1) return fits[0]!;
  const corrected = pieces.map(garmentForFamily);
  const has = (test: (g: Garment) => boolean) => corrected.some(test);
  if (fits.includes("tailored") && has(isBlazer)) return "tailored";
  if (fits.includes("workwear") && has(isBrownLeatherBoot)) return "workwear";
  if (fits.includes("streetwear") && has((g) => isSneaker(g) || isHoodie(g) || isGraphicTop(g))) return "streetwear";
  if (fits.includes("preppy")) return "preppy";
  if (fits.includes("modern")) return "modern";
  return fits[0]!;
}

/**
 * A saved look keeps its occasion string. An old occasion is not mapped onto
 * a family chip: the clothes decide. A look that already stores a family id
 * stays on that family.
 */
export function familyOfSavedLook(
  look: { occasion?: string | null; garmentIds: readonly string[] },
  garments: readonly Garment[],
  slotOfPiece: SlotReader = defaultFamilySlot,
): StyleFamily | null {
  if (isStyleFamily(look.occasion)) return look.occasion;
  if (look.occasion != null && look.occasion !== "" && !isOldOccasion(look.occasion)) return null;
  const byId = new Map(garments.map((g) => [g.id, g]));
  const pieces = look.garmentIds.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  if (pieces.length < 3) return null;
  return familyOfClothes(pieces, slotOfPiece);
}

/** Pieces that are not an accessory and join none of the five families. */
export function unclassifiedPieces(garments: readonly Garment[], slotOfPiece: SlotReader = defaultFamilySlot): Garment[] {
  const out: Garment[] = [];
  for (const g of garments) {
    const piece = garmentForFamily(g);
    const slot = slotOfPiece(piece);
    if (slot === "accessory" || piece.category === "accessory") continue;
    if (STYLE_FAMILIES.some((family) => pieceCanJoin(piece, family, slot))) continue;
    out.push(g);
  }
  return out;
}
