/**
 * Cut and proportion read from a garment photo. Pure: no store, no network.
 * Vocabularies stay apart from `fit` (slim/relaxed vs fitted/boxy). Unknown
 * never triggers a rule. A manual `cutSource` is never overwritten.
 */
import type { CutFit, CutLength, CutSource, Garment, KnitWeight, LegCut } from "./types.ts";

export const CUT_LENGTHS = ["cropped", "regular", "long"] as const;
export const CUT_FITS = ["fitted", "regular", "boxy", "oversized"] as const;
export const LEG_CUTS = ["slim", "tapered", "straight", "wide"] as const;
export const KNIT_WEIGHTS = ["light", "mid", "heavy"] as const;

export const CUT_FIELDS = ["cutLength", "cutFit", "legCut", "knitWeight"] as const;
export type CutField = (typeof CUT_FIELDS)[number];

const LENGTH_CATS = new Set<string>(["top", "outerwear", "dress"]);
const FIT_CATS = new Set<string>(["top", "outerwear", "dress"]);
const WEIGHT_CATS = new Set<string>(["top", "outerwear"]);
const LEG_CATS = new Set<string>(["bottom"]);

export type CutRead = {
  cutLength?: CutLength;
  cutFit?: CutFit;
  legCut?: LegCut;
  knitWeight?: KnitWeight;
};

export type CutPiece = {
  name?: string;
  subtype?: string;
  material?: string;
  category?: string;
  cutLength?: string;
  cutFit?: string;
  legCut?: string;
  knitWeight?: string;
  cutSource?: CutSource;
};

function oneOf<T extends string>(raw: unknown, allowed: readonly T[]): T | undefined {
  if (typeof raw !== "string") return undefined;
  const v = raw.trim().toLowerCase();
  return (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}

function blobOf(g: CutPiece): string {
  return `${g.name ?? ""} ${g.subtype ?? ""} ${g.material ?? ""}`.toLowerCase();
}

/**
 * Valid enum values for fields that apply to the category. Anything else is
 * dropped. Bottoms get `legCut` only. Footwear and accessories get nothing.
 * Accepts the vision keys (`length`, `cut`, `leg`, `weight`) and the stored names.
 */
function skirtPiece(category: string, subtype: string | undefined): boolean {
  return category === "bottom" && /\bskirts?\b/i.test(subtype ?? "");
}

/** Dresses, and skirts, may answer mini / midi / maxi. Stored values stay cropped / regular / long. */
function hemLength(raw: unknown, category: string, subtype: string | undefined): CutLength | undefined {
  const direct = oneOf(raw, CUT_LENGTHS);
  if (direct) return direct;
  if (typeof raw !== "string") return undefined;
  if (category !== "dress" && !skirtPiece(category, subtype)) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === "mini") return "cropped";
  if (v === "midi") return "regular";
  if (v === "maxi") return "long";
  return undefined;
}

export function parseCutRead(raw: unknown, category: string | undefined, subtype?: string): CutRead {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const cat = String(category ?? "");
  const out: CutRead = {};
  if (LENGTH_CATS.has(cat) || skirtPiece(cat, subtype)) {
    const length = hemLength(o.cutLength ?? o.length, cat, subtype);
    if (length) out.cutLength = length;
  }
  if (FIT_CATS.has(cat)) {
    const cut = oneOf(o.cutFit ?? o.cut, CUT_FITS);
    if (cut) out.cutFit = cut;
  }
  if (LEG_CATS.has(cat)) {
    const leg = oneOf(o.legCut ?? o.leg, LEG_CUTS);
    if (leg) out.legCut = leg;
  }
  if (WEIGHT_CATS.has(cat)) {
    const weight = oneOf(o.knitWeight ?? o.weight, KNIT_WEIGHTS);
    if (weight) out.knitWeight = weight;
  }
  return out;
}

/** Short visual phrases for search. No empty strings. Never displayed. */
export function parseCues(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const cue = item.replace(/\s+/g, " ").trim().slice(0, 48);
    if (!cue || out.includes(cue)) continue;
    out.push(cue);
    if (out.length >= 8) break;
  }
  return out;
}

/**
 * Patch of cut fields from a vision read. Skips every cut field when the row
 * was set by hand. Does not write `fit`.
 */
export function cutPatchFromRead(
  row: { cutSource?: CutSource; category?: string; subtype?: string } | undefined,
  read: CutRead | unknown,
  category?: string,
): Partial<Pick<Garment, CutField | "cutSource">> {
  if (row?.cutSource === "manual") return {};
  const parsed = parseCutRead(read, category ?? row?.category, row?.subtype);
  if (!parsed.cutLength && !parsed.cutFit && !parsed.legCut && !parsed.knitWeight) return {};
  return { ...parsed, cutSource: "vision" };
}

/** A tap on a cut chip. Later reads leave these fields alone. */
export function stampCutManual<T extends Partial<Garment>>(patch: T): T & { cutSource: "manual" } {
  return { ...patch, cutSource: "manual" };
}

const LENGTH_LABEL: Record<CutLength, string> = {
  cropped: "Cropped",
  regular: "Regular length",
  long: "Long",
};
const HEM_LABEL: Record<CutLength, string> = {
  cropped: "Mini",
  regular: "Midi",
  long: "Maxi",
};

function hemWordsOn(wardrobe: string | null | undefined): boolean {
  return wardrobe === "womens" || wardrobe === "both";
}

/** Dresses, and skirts, say Mini / Midi / Maxi in womenswear and both. Stored values stay cropped / regular / long. */
function showHemWords(
  g: { category?: string; subtype?: string; name?: string },
  wardrobe?: string | null,
): boolean {
  if (!hemWordsOn(wardrobe)) return false;
  const cat = String(g.category ?? "");
  if (cat === "dress") return true;
  if (cat !== "bottom") return false;
  return /\bskirts?\b/i.test(`${g.subtype ?? ""} ${g.name ?? ""}`);
}
const FIT_LABEL: Record<CutFit, string> = {
  fitted: "Fitted",
  regular: "Regular cut",
  boxy: "Boxy",
  oversized: "Oversized cut",
};
const LEG_LABEL: Record<LegCut, string> = {
  slim: "Slim leg",
  tapered: "Tapered leg",
  straight: "Straight leg",
  wide: "Wide leg",
};
const WEIGHT_LABEL: Record<KnitWeight, string> = {
  light: "Light knit",
  mid: "Mid knit",
  heavy: "Heavy knit",
};

export type CutChip = { field: CutField; value: string; label: string };

/** Applicable chip options for the sheet, in plain English. */
export function cutChipOptions(
  category: string | undefined,
  opts?: { wardrobe?: string | null; subtype?: string; name?: string },
): CutChip[] {
  const cat = String(category ?? "");
  const out: CutChip[] = [];
  const hem = showHemWords({ category: cat, subtype: opts?.subtype, name: opts?.name }, opts?.wardrobe);
  if (LENGTH_CATS.has(cat) || hem) {
    const labels = hem ? HEM_LABEL : LENGTH_LABEL;
    for (const value of CUT_LENGTHS) out.push({ field: "cutLength", value, label: labels[value] });
  }
  if (FIT_CATS.has(cat)) {
    for (const value of CUT_FITS) out.push({ field: "cutFit", value, label: FIT_LABEL[value] });
  }
  if (LEG_CATS.has(cat)) {
    for (const value of LEG_CUTS) out.push({ field: "legCut", value, label: LEG_LABEL[value] });
  }
  if (WEIGHT_CATS.has(cat)) {
    for (const value of KNIT_WEIGHTS) out.push({ field: "knitWeight", value, label: WEIGHT_LABEL[value] });
  }
  return out;
}

/** Labels for the values currently stored. Empty when nothing is stored. */
export function cutLabels(g: CutPiece, opts?: { wardrobe?: string | null }): string[] {
  const labels: string[] = [];
  const length = oneOf(g.cutLength, CUT_LENGTHS);
  const cut = oneOf(g.cutFit, CUT_FITS);
  const leg = oneOf(g.legCut, LEG_CUTS);
  const weight = oneOf(g.knitWeight, KNIT_WEIGHTS);
  if (length) labels.push((showHemWords(g, opts?.wardrobe) ? HEM_LABEL : LENGTH_LABEL)[length]);
  if (cut) labels.push(FIT_LABEL[cut]);
  if (leg) labels.push(LEG_LABEL[leg]);
  if (weight) labels.push(WEIGHT_LABEL[weight]);
  return labels;
}

export function cutFieldsApply(category: string | undefined): boolean {
  const cat = String(category ?? "");
  return LENGTH_CATS.has(cat) || LEG_CATS.has(cat);
}

/** Stored length, else a cropped name. Unknown is undefined and never trips a rule. */
export function lengthOf(g: CutPiece): CutLength | undefined {
  const stored = oneOf(g.cutLength, CUT_LENGTHS);
  if (stored) return stored;
  if (/\bcropped\b/i.test(blobOf(g))) return "cropped";
  return undefined;
}

/** Stored body cut. No text fallback: unknown stays unknown. */
export function cutFitOf(g: CutPiece): CutFit | undefined {
  return oneOf(g.cutFit, CUT_FITS);
}

/** Stored leg, else a wide-leg name. */
export function legOf(g: CutPiece): LegCut | undefined {
  const stored = oneOf(g.legCut, LEG_CUTS);
  if (stored) return stored;
  if (/\bwide[- ]?leg\b/i.test(blobOf(g))) return "wide";
  return undefined;
}

/** Stored weight, else cable/chunky/aran/fisherman. */
export function weightOf(g: CutPiece): KnitWeight | undefined {
  const stored = oneOf(g.knitWeight, KNIT_WEIGHTS);
  if (stored) return stored;
  if (/cable|chunky|aran|fisherman/.test(blobOf(g))) return "heavy";
  return undefined;
}

export function isCutLength(v: unknown): v is CutLength {
  return typeof v === "string" && (CUT_LENGTHS as readonly string[]).includes(v);
}
export function isCutFit(v: unknown): v is CutFit {
  return typeof v === "string" && (CUT_FITS as readonly string[]).includes(v);
}
export function isLegCut(v: unknown): v is LegCut {
  return typeof v === "string" && (LEG_CUTS as readonly string[]).includes(v);
}
export function isKnitWeight(v: unknown): v is KnitWeight {
  return typeof v === "string" && (KNIT_WEIGHTS as readonly string[]).includes(v);
}
