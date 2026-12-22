/**
 * Up to three real outfits around the candidate. lookbook.ts first: legal.ts and
 * matrix.ts import each other and resolve only in that order.
 */
import { looksForHero } from "../lookbook.ts";
import { isOnePiece, womenswearOn } from "../one-piece.ts";
import { ruleFails } from "../stylist/legal.ts";
import { anchorLookOk, isUnslottedLock } from "../style.ts";
import { mapOccasion, type Garment, type Look, type Season } from "../types.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import { readFrozenSeason } from "../daily-pick.ts";
import { BUY_CHECK_ID_PREFIX, type BuyCandidate } from "./candidate.ts";
import { ownedPool } from "./overlap.ts";

export type BuyCheckConditions = { highF?: number; wet?: boolean; windy?: boolean };

export type BuyOutfits = { looks: Look[]; piecesByLook: Garment[][] };

export type BuyOutfitOpts = {
  wardrobe: WardrobeMode;
  season?: Season;
  today?: string;
  conditions?: BuyCheckConditions | null;
};

export function knownBuySeason(raw: string | null | undefined, today: string): Season | undefined {
  const stored = readFrozenSeason(raw);
  if (!stored || stored.date !== today) return undefined;
  return stored.season;
}

function isBuyId(id: string): boolean {
  return id.startsWith(BUY_CHECK_ID_PREFIX);
}

function piecesOf(look: Look, pool: Garment[]): Garment[] {
  return look.garmentIds
    .map((id) => pool.find((g) => g.id === id))
    .filter((g): g is Garment => Boolean(g));
}

function lookLegal(
  pieces: Garment[],
  look: Look,
  pool: Garment[],
  opts: BuyOutfitOpts,
): boolean {
  const wardrobe = womenswearOn(opts.wardrobe) ? opts.wardrobe : undefined;
  const conditions = opts.conditions ?? undefined;
  const failed = ruleFails(pieces, {
    occasion: mapOccasion(look.occasion),
    season: opts.season,
    wardrobe,
    pool,
    conditions:
      conditions && (conditions.highF !== undefined || conditions.wet !== undefined || conditions.windy !== undefined)
        ? conditions
        : undefined,
  });
  return failed.length === 0;
}

export function buyCheckOutfits(
  candidate: BuyCandidate,
  garments: Garment[],
  opts: BuyOutfitOpts,
): BuyOutfits {
  if (isUnslottedLock(candidate.piece)) return { looks: [], piecesByLook: [] };
  if (candidate.piece.category === "accessory") {
    return { looks: [], piecesByLook: [] };
  }
  if (opts.wardrobe === "mens" && (isOnePiece(candidate.piece) || /\bskirts?\b/i.test(`${candidate.piece.name} ${candidate.piece.subtype}`))) {
    return { looks: [], piecesByLook: [] };
  }
  const owned = ownedPool(garments);
  const ownedIds = new Set(owned.map((g) => g.id));
  const pool = [...owned, candidate.piece];
  const drawn = looksForHero(candidate.piece, pool, {
    wardrobe: opts.wardrobe,
    season: opts.season,
    today: opts.today,
  });
  const looks: Look[] = [];
  const piecesByLook: Garment[][] = [];
  for (const look of drawn) {
    if (looks.length >= 3) break;
    if (!look.garmentIds.includes(candidate.piece.id)) continue;
    if (look.garmentIds.some((id) => id !== candidate.piece.id && isBuyId(id))) continue;
    if (look.garmentIds.some((id) => id !== candidate.piece.id && !ownedIds.has(id))) continue;
    const pieces = piecesOf(look, pool);
    if (pieces.length !== look.garmentIds.length) continue;
    if (!anchorLookOk(candidate.piece, pieces)) continue;
    if (!lookLegal(pieces, look, pool, opts)) continue;
    looks.push(look);
    piecesByLook.push(pieces);
  }
  return { looks, piecesByLook };
}
