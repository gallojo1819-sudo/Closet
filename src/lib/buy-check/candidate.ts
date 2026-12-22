/**
 * In-memory candidate for a buy check. Never stored. Brand stays off the piece.
 */
import { cameraPieceCategory } from "../camera-tag.ts";
import { parseFit } from "../fit-tag.ts";
import type {
  Category,
  CutFit,
  CutLength,
  Garment,
  GarmentFit,
  KnitWeight,
  LegCut,
  Tuck,
} from "../types.ts";

export const BUY_CHECK_ID_PREFIX = "buy-check:";

export type BuyCandidate = { piece: Garment; imageSrc: string; tagBrand: string };

export type BuyTag = {
  name: string;
  category: Category | string;
  subtype?: string;
  colors?: string[];
  material?: string;
  brand?: string;
  fit?: GarmentFit | string;
  formality?: 1 | 2 | 3 | 4 | 5;
  warmth?: 1 | 2 | 3 | 4 | 5;
  tuck?: Tuck;
  cutLength?: CutLength;
  cutFit?: CutFit;
  legCut?: LegCut;
  knitWeight?: KnitWeight;
};

export type ManualFields = {
  name: string;
  category: Category;
};

function shortId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function asScale(n: number | undefined, fallback: 1 | 2 | 3 | 4 | 5): 1 | 2 | 3 | 4 | 5 {
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n;
  return fallback;
}

function basePiece(
  id: string,
  name: string,
  category: Category,
  subtype: string,
  colors: string[],
  material: string,
  imageSrc: string,
  now: string,
): Garment {
  return {
    id,
    name,
    category,
    subtype,
    colors,
    material,
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: [],
    imageSrc,
    cutoutSrc: imageSrc,
    imageSource: "cutout",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: now,
  };
}

export function candidateFromTag(
  tag: BuyTag,
  imageSrc: string,
  now = new Date().toISOString(),
): BuyCandidate {
  const name = tag.name.trim().slice(0, 48);
  const subtype = (tag.subtype ?? "").trim().slice(0, 40);
  const category = cameraPieceCategory(name, subtype, String(tag.category ?? "other"));
  const piece = basePiece(
    `${BUY_CHECK_ID_PREFIX}${shortId()}`,
    name,
    category,
    subtype,
    (tag.colors ?? []).filter((c) => typeof c === "string").slice(0, 4),
    (tag.material ?? "").trim().slice(0, 32),
    imageSrc,
    now,
  );
  piece.formality = asScale(tag.formality, 3);
  piece.warmth = asScale(tag.warmth, 3);
  if (tag.fit !== undefined) piece.fit = parseFit(tag.fit);
  if (tag.tuck) piece.tuck = tag.tuck;
  if (tag.cutLength) piece.cutLength = tag.cutLength;
  if (tag.cutFit) piece.cutFit = tag.cutFit;
  if (tag.legCut) piece.legCut = tag.legCut;
  if (tag.knitWeight) piece.knitWeight = tag.knitWeight;
  return { piece, imageSrc, tagBrand: (tag.brand ?? "").trim() };
}

export function manualCandidate(
  fields: ManualFields,
  imageSrc: string,
  now = new Date().toISOString(),
): BuyCandidate {
  const name = fields.name.trim().slice(0, 48) || fields.category;
  const piece = basePiece(
    `${BUY_CHECK_ID_PREFIX}${shortId()}`,
    name,
    fields.category,
    name,
    [],
    "",
    imageSrc,
    now,
  );
  return { piece, imageSrc, tagBrand: "" };
}

export function withCategory(candidate: BuyCandidate, category: Category): BuyCandidate {
  return {
    ...candidate,
    piece: { ...candidate.piece, category, needsCategory: undefined },
  };
}
