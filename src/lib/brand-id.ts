/**
 * Brand normalisation, the anti-junk gate, and the three-signal decision.
 * Pure: no store, no network. Automatic writes go through decideBrand.
 * A hand-typed brand is kept as typed (trimmed) and is never overwritten.
 */
import { isFakeName } from "./rack.ts";

/** House and style-chip names stay internal. They are never shown as a brand. */
const HOUSE_NAMES = new Set([
  "polo",
  "purple label",
  "rrl",
  "ald",
  "faloni",
  "545",
  "sweet stable",
  "italian summer",
  "italian winter",
  "ralph",
]);

const PLACEHOLDER = /^(unknown|n\/a|none|null|unbranded|no brand|-|—)$/i;

/** Starter aliases. Keys are case-folded. Add a row only for a brand seen in the closet or returned by Lens. */
const ALIASES: Record<string, string> = {
  ami: "AMI Paris",
  "ami paris": "AMI Paris",
  kith: "Kith",
};

/** Strings the gate rejects unless a legible label or two Lens matches confirm them. */
const DENY = new Set(["sho", "art eafh", "neogoo"]);

export type BrandSignals = {
  /** Neck-label read from the garment photo (camera tag). */
  photoTag?: string;
  /** Canonical or raw brand named by each Lens visual match. */
  lensNames?: readonly string[];
  /** Hangtag read from Snap the label. */
  hangtag?: string;
};

export type BrandCurrent = {
  brand?: string;
  manualFields?: readonly string[];
};

export type BrandDecision =
  | { action: "keep"; brand: string }
  | { action: "save"; brand: string }
  | { action: "confirm"; brand: string }
  | { action: "empty" };

export function foldBrand(raw: string): string {
  return raw
    .replace(/[™®©]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function titleCase(raw: string): string {
  return raw
    .split(" ")
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ""))
    .join(" ");
}

/**
 * One display form. Aliases collapse ("AMI", "AMI PARIS" → "AMI Paris"; "KITH" → "Kith").
 * An unknown brand keeps its own casing when it is already mixed; all-caps longer than
 * four letters is title-cased. Short acronyms (RRL) stay as written.
 */
export function canonicalBrand(raw: string): string {
  const cleaned = raw.replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const alias = ALIASES[cleaned.toLowerCase()];
  if (alias) return alias;
  const letters = cleaned.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 5 && cleaned === cleaned.toUpperCase()) return titleCase(cleaned);
  if (cleaned === cleaned.toLowerCase()) return titleCase(cleaned);
  return cleaned;
}

function letterCount(raw: string): number {
  return (raw.match(/[A-Za-z]/g) ?? []).length;
}

function hasVowel(raw: string): boolean {
  return /[aeiouy]/i.test(raw);
}

/** A token with no vowel, or a long consonant run, is OCR junk. */
function junkToken(token: string): boolean {
  const letters = token.replace(/[^A-Za-z]/g, "");
  if (letters.length < 2) return false;
  if (!hasVowel(letters) && letters.length >= 5) return true;
  if (/[bcdfghjklmnpqrstvwxz]{4,}/i.test(letters)) return true;
  return false;
}

/**
 * True for empty, short, placeholder, filename, no-vowel garbage, mixed junk tokens,
 * and the unverified examples sho / ART EAFH / NEOGOO. Aliases are never junk.
 */
export function isJunkBrand(raw: string): boolean {
  const cleaned = raw.replace(/[™®©]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return true;
  const folded = cleaned.toLowerCase();
  if (ALIASES[folded]) return false;
  if (DENY.has(folded)) return true;
  if (PLACEHOLDER.test(cleaned)) return true;
  if (letterCount(cleaned) < 3) return true;
  if (isFakeName(cleaned)) return true;
  const letters = cleaned.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 5 && !hasVowel(letters)) return true;
  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.some((token) => junkToken(token))) return true;
  if (/\d/.test(cleaned) && /[A-Za-z]/.test(cleaned) && !ALIASES[folded]) {
    const digits = (cleaned.match(/\d/g) ?? []).length;
    if (digits >= 3) return true;
  }
  return false;
}

export function isHouseName(raw: string): boolean {
  return HOUSE_NAMES.has(foldBrand(raw));
}

/** A label read that may confirm a denylisted string. Placeholders and filenames still drop. */
export function labelBrand(raw: string | undefined): string {
  const cleaned = (raw ?? "").replace(/[™®©]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!cleaned || PLACEHOLDER.test(cleaned) || isFakeName(cleaned)) return "";
  if (letterCount(cleaned) < 2) return "";
  return canonicalBrand(cleaned);
}

/** A photo-tag or Lens name that may be saved only when it is not junk. */
export function verifiedBrand(raw: string | undefined): string {
  const label = labelBrand(raw);
  if (!label || isJunkBrand(label) || isJunkBrand(raw ?? "")) return "";
  return label;
}

export function lensConsensus(names: readonly string[]): { brand: string; count: number } {
  const counts = new Map<string, number>();
  for (const name of names) {
    const brand = canonicalBrand(name);
    if (!brand) continue;
    counts.set(brand, (counts.get(brand) ?? 0) + 1);
  }
  let brand = "";
  let count = 0;
  for (const [name, n] of counts) {
    if (n > count || (n === count && name.localeCompare(brand) < 0)) {
      brand = name;
      count = n;
    }
  }
  return { brand, count };
}

function manualBrand(current: BrandCurrent | undefined): boolean {
  return Boolean(current?.manualFields?.includes("brand"));
}

/**
 * Three signals. A hand-typed brand is kept. A legible hangtag wins. Else two Lens
 * matches save when the photo tag agrees or is empty. Disagreement, or one weak
 * signal, offers a confirm chip and saves nothing. Junk stays empty unless a
 * hangtag or two Lens matches confirm it.
 */
export function decideBrand(signals: BrandSignals, current: BrandCurrent = {}): BrandDecision {
  if (manualBrand(current)) return { action: "keep", brand: (current.brand ?? "").trim() };

  const hangtag = labelBrand(signals.hangtag);
  if (hangtag) return { action: "save", brand: hangtag };

  const photo = verifiedBrand(signals.photoTag);
  const lens = lensConsensus(signals.lensNames ?? []);
  const lensBrand = lens.brand;
  const lensConfirmed = lens.count >= 2 && Boolean(lensBrand);

  if (lensConfirmed) {
    if (!photo || photo === lensBrand) return { action: "save", brand: lensBrand };
    const chip = verifiedBrand(lensBrand) || lensBrand;
    return { action: "confirm", brand: chip };
  }

  if (photo && lens.count === 1 && lensBrand && photo !== lensBrand) {
    return { action: "confirm", brand: photo };
  }
  if (photo) return { action: "save", brand: photo };
  if (lens.count === 1 && lensBrand && verifiedBrand(lensBrand)) {
    return { action: "confirm", brand: verifiedBrand(lensBrand) };
  }
  return { action: "empty" };
}

/** Automatic write: the brand to store, or "" when the decision does not save. */
export function savedBrand(decision: BrandDecision): string {
  return decision.action === "save" ? decision.brand : "";
}
