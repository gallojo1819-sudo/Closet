import { looseColor, nameLeadColor } from "../garment-color.ts";
import { readGarment } from "../garment-read.ts";
import { defaultFamilySlot, isStyleFamily, lookFitsFamily, pieceCanJoin, type StyleFamily } from "../style-family.ts";
import { slotOf } from "../style.ts";
import type { Garment, Occasion, Season } from "../types.ts";
import { jacketRequired, wearSlot } from "../stylist/jackets.ts";
import { colorClash, hardSeasonFail, isLegal, passesRules } from "../stylist/legal.ts";

export type UsualResult = { looks: Garment[][]; reason: string };

function finiteTemp(n: unknown): number | undefined {
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function isJacket(g: Garment): boolean {
  return wearSlot(g) === "outer" || slotOf(g) === "outerwear";
}

function isTop(g: Garment): boolean {
  if (wearSlot(g) === "outer" || wearSlot(g) === "mid") return false;
  const slot = slotOf(g);
  return slot === "top" || slot === "dress";
}

function label(occasion: string, season: string): string {
  const occ = occasion.charAt(0).toUpperCase() + occasion.slice(1);
  const sea = season.charAt(0).toUpperCase() + season.slice(1);
  return `${occ} · ${sea}`;
}

/**
 * A legal outfit from the live pool. Not the first six of each slot, and not
 * every detector ban at once. A jacket is added only when the rule still requires one.
 */
/** `salt` rotates a slot's start index; 0 leaves the order as stored. */
/** Same fields as twinKey, so a family fallback does not put one blazer on every card. */
function repeatKey(g: Garment): string {
  const view = readGarment(g);
  const words = (view.name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const noun = (words.at(-1) ?? "").replace(/(?<!s)s$/, "");
  const color = nameLeadColor(view.name) ?? looseColor(view.colors?.[0]) ?? (view.colors?.[0] ?? "").trim().toLowerCase();
  const material = (view.material ?? "").trim().toLowerCase() || words.at(-2) || "";
  return `${slotOf(view)}|${color}|${material}|${noun}`;
}

function rotate<T>(list: T[], by: number): T[] {
  if (!list.length || !by) return list;
  const k = ((by % list.length) + list.length) % list.length;
  return k ? [...list.slice(k), ...list.slice(0, k)] : list;
}

export function usualFromCloset(
  garments: Garment[],
  opts: {
    occasion: Occasion | string;
    season: Season | string;
    weatherF?: number;
    max?: number;
    salt?: number;
    conditions?: { highF?: number; wet?: boolean; windy?: boolean };
  },
): UsualResult {
  const max = opts.max ?? 3;
  const salt = opts.salt ?? 0;
  /* The 240-try cap stays for the default three; a longer row may look further, bounded. */
  const tryCap = max > 3 ? Math.min(800, 240 + (max - 3) * 112) : 240;
  const familyId: StyleFamily | null = isStyleFamily(opts.occasion) ? opts.occasion : null;
  const weatherF = finiteTemp(opts.weatherF) ?? finiteTemp(opts.conditions?.highF);
  const live = garments.filter((g) => !g.archived && (!familyId || pieceCanJoin(g, familyId, slotOf(g), weatherF)));
  const tops = rotate(live.filter(isTop), salt);
  const bottoms = rotate(live.filter((g) => slotOf(g) === "bottom"), salt * 7);
  const shoes = rotate(live.filter((g) => slotOf(g) === "footwear"), salt * 13);
  const jackets = live.filter(isJacket);
  const high = finiteTemp(opts.conditions?.highF);
  const ctx = {
    occasion: opts.occasion,
    season: opts.season,
    ...((high ?? weatherF) !== undefined ? { weatherF: high ?? weatherF } : {}),
    ...(opts.conditions ? { conditions: opts.conditions } : {}),
  };
  const need = jacketRequired(String(opts.occasion), String(opts.season), high ?? weatherF, opts.conditions);
  const where = label(String(opts.occasion), String(opts.season));
  if (!tops.length || !bottoms.length || !shoes.length) {
    return { looks: [], reason: `${where} needs a top, a bottom, and a shoe from this closet.` };
  }
  if (need && jackets.length === 0) {
    return {
      looks: [],
      reason: `${where} still needs a jacket, and this closet has no jacket that finishes the look.`,
    };
  }
  const looks: Garment[][] = [];
  const seen = new Set<string>();
  let tries = 0;
  const family = familyId !== null;
  const coldTailored =
    (opts.occasion === "preppy" || opts.occasion === "tailored") &&
    (weatherF !== undefined ? weatherF <= 38 : String(opts.season) === "winter");
  if (family) {
    /* Change the top and the bottom before repeating a pair. A warm day does not add a jacket. */
    const usedPairs = new Set<string>();
    const usedKeys = new Map<string, number>();
    const span = Math.max(tops.length, bottoms.length, 1);
    const limit = Math.min(tryCap, span * Math.max(shoes.length, 1) * 2);
    const consider = (top: Garment, bottom: Garment, shoe: Garment) => {
      if (tries >= tryCap || looks.length >= max) return;
      tries += 1;
      if (new Set([top.id, bottom.id, shoe.id]).size < 3) return;
      const pair = `${repeatKey(top)}|${repeatKey(bottom)}`;
      if (usedPairs.has(pair)) return;
      const core = [top, bottom, shoe];
      if (core.some((g) => (usedKeys.get(repeatKey(g)) ?? 0) >= 2)) return;
      const candidates: Garment[][] = need ? [] : [core];
      if (need) {
        for (const jacket of jackets) {
          if (core.some((g) => g.id === jacket.id)) continue;
          candidates.push([...core, jacket]);
        }
      }
      for (const pieces of candidates) {
        if (pieces.some((g) => (usedKeys.get(repeatKey(g)) ?? 0) >= 2)) continue;
        if (!isLegal(pieces, ctx) || (familyId && !lookFitsFamily(pieces, familyId, defaultFamilySlot, weatherF))) continue;
        if (hardSeasonFail(pieces, ctx) || colorClash(pieces, ctx)) continue;
        if (coldTailored && !passesRules(pieces, ctx).pass) continue;
        const key = pieces.map((g) => g.id).sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        usedPairs.add(pair);
        for (const piece of pieces) usedKeys.set(repeatKey(piece), (usedKeys.get(repeatKey(piece)) ?? 0) + 1);
        looks.push(pieces);
        return;
      }
    };
    for (let k = 0; k < limit && looks.length < max; k += 1) {
      const top = tops[k % tops.length];
      const bottom = bottoms[Math.floor(k / tops.length) % bottoms.length];
      const shoe = shoes[(k * 2 + 1) % shoes.length];
      if (!top || !bottom || !shoe) continue;
      consider(top, bottom, shoe);
    }
  } else for (const top of tops) {
    for (const bottom of bottoms) {
      for (const shoe of shoes) {
        if (tries >= tryCap || looks.length >= max) break;
        tries += 1;
        if (new Set([top.id, bottom.id, shoe.id]).size < 3) continue;
        const core = [top, bottom, shoe];
        const candidates: Garment[][] = need ? [] : [core];
        for (const jacket of jackets) {
          if (core.some((g) => g.id === jacket.id)) continue;
          candidates.push([...core, jacket]);
        }
        for (const pieces of candidates) {
          if (!isLegal(pieces, ctx)) continue;
          const key = pieces
            .map((g) => g.id)
            .sort()
            .join("|");
          if (seen.has(key)) continue;
          seen.add(key);
          looks.push(pieces);
          break;
        }
      }
    }
  }
  if (looks.length) return { looks, reason: "" };
  if (need) {
    return { looks: [], reason: `${where} still needs a jacket, and none of these jackets finish a look.` };
  }
  return { looks: [], reason: `Nothing in this closet is legal for ${where}.` };
}
