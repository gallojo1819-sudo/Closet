/**
 * The Suggest builder's verdict: the rules' pass/fail result in plain words. "Passes the rules."
 * when every rule passes (passesRules); otherwise "Fails: <the first rule's sentence>" with every
 * failing rule's sentence beside it. A better piece is one swap, drawn among the owned pieces
 * whose swap passes, never a ranked one. Pure: relative imports only, no React, no store.
 */
import { liveIdsKey } from "./daily-pick.ts";
import { drawOrder, drawSeed, pieceWeight, rngFromSalt, type WeightCtx } from "./draw.ts";
import { slotOf } from "./style.ts";
import { oversizedOf } from "./stylist/oversized.ts";
import { isShortOuter } from "./stylist/short-outer.ts";
import { passesRules, type RuleCtx } from "./stylist/legal.ts";
import { isKnitTop, isShirtLike, shirtLockedOut } from "./tuck.ts";
import { ruleSentence } from "./stylist/rule-copy.ts";
import { pairingBlocked, pieceVetoIds, type TasteMemory } from "./taste.ts";
import type { Garment, Occasion, Season, StyleFamily } from "./types.ts";
import type { House } from "./houses.ts";
import { todayNY } from "./utils.ts";

export type OpinionSlot = "top" | "bottom" | "footwear" | "outerwear";

export type OpinionSwap = {
  id: string;
  slot: OpinionSlot;
  line: string;
};

export const PASSES_LINE = "Passes the rules.";
export const FAILS_PREFIX = "Fails: ";

export type LookOpinion = {
  /** PASSES_LINE, or FAILS_PREFIX and the first failing rule's sentence. */
  headline: string;
  /** The failing rules' sentences, one line each; the pass line when none. */
  reason: string;
  /** The failing rule ids, for tests and logs. Never shown. */
  failed: string[];
  house: House | null;
  swaps: OpinionSwap[];
  stuck: string | null;
};

/**
 * The slot a swap replaces. A vest, gilet, or cropped layer is the jacket, never the only top.
 * slotOf still files a vest as a top for the Lookbook and for R6. This is the assistant path only.
 */
export function opinionSlotOf(g: Garment): OpinionSlot | null {
  if (isShortOuter(g)) return "outerwear";
  const s = slotOf(g);
  if (s === "top" || s === "dress") return "top";
  if (s === "bottom" || s === "footwear" || s === "outerwear") return s;
  return null;
}

function skipped(pieces: Garment[], taste?: TasteMemory): boolean {
  if (!taste) return false;
  if (pieces.some((g) => pieceVetoIds(taste).has(g.id))) return true;
  return pairingBlocked(pieces, taste);
}

/** One swap, drawn by rotation weight among the owned pieces whose swap passes the rules. */
function oneSwap(pieces: Garment[], pool: Garment[], taste: TasteMemory | undefined, ctx: RuleCtx, today: string): OpinionSwap | null {
  const order: OpinionSlot[] = ["footwear", "top", "bottom", "outerwear"];
  const wctx: WeightCtx = { today };
  const rng = rngFromSalt(drawSeed(today, `suggest:swap:${pieces.map((g) => g.id).sort().join(",")}`, liveIdsKey(pool)));
  for (const slot of order) {
    const current = pieces.find((g) => opinionSlotOf(g) === slot);
    if (!current) continue;
    const candidates = drawOrder(
      pool.filter((cand) => cand.id !== current.id && !pieces.some((g) => g.id === cand.id) && opinionSlotOf(cand) === slot),
      (g) => Math.max(pieceWeight(g, wctx), Number.MIN_VALUE),
      rng,
    );
    for (const cand of candidates) {
      if (taste && pieceVetoIds(taste).has(cand.id)) continue;
      const next = pieces.map((g) => (g.id === current.id ? cand : g));
      if (skipped(next, taste) || !passesRules(next, ctx).pass) continue;
      return {
        id: cand.id,
        slot,
        line: `Better: ${cand.name}, not the ${current.name}.`,
      };
    }
  }
  return null;
}

/**
 * A passing vest look still has a shirt to swap. checkSwaps returns nothing once the look
 * passes, and slotOf would have treated the vest as the top. This is the one top swap
 * closet_suggest_swap can fall back to: a shirt he tucks, or a regular knit.
 */
function vestTopSwap(pieces: Garment[], pool: Garment[], taste: TasteMemory | undefined, ctx: RuleCtx, today: string): OpinionSwap | null {
  const current = pieces.find((g) => opinionSlotOf(g) === "top");
  if (!current || isShortOuter(current)) return null;
  const wctx: WeightCtx = { today };
  const rng = rngFromSalt(drawSeed(today, `suggest:vest-top:${pieces.map((g) => g.id).sort().join(",")}`, liveIdsKey(pool)));
  const candidates = drawOrder(
    pool.filter((cand) => {
      if (cand.id === current.id || pieces.some((g) => g.id === cand.id)) return false;
      if (opinionSlotOf(cand) !== "top" || isShortOuter(cand) || oversizedOf(cand)) return false;
      if (isKnitTop(cand)) return true;
      return isShirtLike(cand) && !shirtLockedOut(cand);
    }),
    (g) => Math.max(pieceWeight(g, wctx), Number.MIN_VALUE),
    rng,
  );
  for (const cand of candidates) {
    if (taste && pieceVetoIds(taste).has(cand.id)) continue;
    const next = pieces.map((g) => (g.id === current.id ? cand : g));
    if (skipped(next, taste) || !passesRules(next, ctx).pass) continue;
    return {
      id: cand.id,
      slot: "top",
      line: `Better: ${cand.name}, not the ${current.name}.`,
    };
  }
  return null;
}

/**
 * Two pieces or more. The rules' verdict in plain words, and one owned swap that passes, or
 * nothing. No shop, no rank.
 */
export function lookOpinion(
  pieces: Garment[],
  pool: Garment[],
  opts?: {
    occasion?: Occasion | StyleFamily;
    season?: Season;
    house?: House | null;
    taste?: TasteMemory;
    today?: string;
  },
): LookOpinion | null {
  void opts?.house;
  if (pieces.length < 2) return null;
  const taste = opts?.taste;
  const today = opts?.today ?? todayNY();
  const ctx: RuleCtx = { house: null, occasion: opts?.occasion ?? "weekday", season: opts?.season ?? "fall", pool, taste };
  const verdict = passesRules(pieces, ctx);
  if (verdict.pass) {
    const swap = pieces.some(isShortOuter) ? vestTopSwap(pieces, pool, taste, ctx, today) : null;
    return { headline: PASSES_LINE, reason: PASSES_LINE, failed: [], house: null, swaps: swap ? [swap] : [], stuck: null };
  }
  const sentences = [...new Set(verdict.failed.map(ruleSentence))];
  const swap = oneSwap(pieces, pool, taste, ctx, today);
  return {
    headline: `${FAILS_PREFIX}${sentences[0] ?? ruleSentence("CLASH")}`,
    reason: sentences.join(" "),
    failed: verdict.failed,
    house: null,
    swaps: swap ? [swap] : [],
    stuck: swap ? null : "Nothing you own swaps in to pass.",
  };
}

/** One line. A better piece is named only when this closet already has it. */
export function suggestLine(opinion: LookOpinion, pool: Garment[]): string {
  if (opinion.headline === PASSES_LINE) return PASSES_LINE;
  const owned = new Set(pool.map((g) => g.id));
  const swap = opinion.swaps.find((row) => owned.has(row.id));
  const piece = swap ? pool.find((g) => g.id === swap.id) : undefined;
  if (piece) return `${opinion.headline} Better: ${piece.name}`;
  return opinion.headline;
}
