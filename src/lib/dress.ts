import { liveIdsKey } from "./daily-pick.ts";
import { requireOuterFromSnap, snapIsGated } from "./jacket-weather.ts";
import { drawSeed } from "./draw.ts";
import { heroOccasionsFor, lookCountMap } from "./lookbook.ts";
import type { TasteMemory } from "./taste.ts";
import { livePool } from "./rack.ts";
import { houseLegalCombo, type House } from "./houses.ts";
import { womenswearOn } from "./one-piece.ts";
import { anchorLookOk, isUnslottedLock, pairKey, pickLookWith, slotOf, weekUniformKeys } from "./style.ts";
import { isStyleFamily, type StyleFamily } from "./style-family.ts";
import {
  mapOccasion,
  type Garment,
  type Look,
  type Occasion,
  type Season,
  type WearEntry,
  type WeatherSnap,
} from "./types.ts";
import { todayNY } from "./utils.ts";

export const WHICH_PIECE = "Which piece? Tap it on Closet.";

const OCCASION_TOKEN =
  /^(out|dinner|weekday|weekend|comfy|travel|saturday|sunday|office|work|client|tonight|afternoon)$/i;

/** Question and filler words. "wear" is never a piece, and never matches inside "outerwear". */
const QUERY_STOP =
  /\b(what|whats|should|i|wear|wearing|today|tonight|outfit|look|do|does|goes|the|a|an|for|my|me|this)\b/g;

export function tokenizeDressQuery(q: string): string[] {
  return q
    .toLowerCase()
    .replace(/^(wear|put on|outfit with|dress|style)\s+(the\s+)?/i, "")
    .split(/[,&+/]| and | with /i)
    .map((s) =>
      s
        .replace(/[?!.;:]+/g, " ")
        .replace(QUERY_STOP, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((s) => s.length >= 2 && !OCCASION_TOKEN.test(s));
}

export function pieceSearchBlob(g: Garment): string {
  return `${g.name} ${g.subtype} ${g.colors.join(" ")} ${g.category} ${g.notes ?? ""}`.toLowerCase();
}

function stemWord(w: string): string {
  if (w.length > 3 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.length > 3 && w.endsWith("es") && /[sxz]es$|[cs]hes$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

function blobWords(blob: string): string[] {
  return blob.split(/[^a-z0-9]+/).filter(Boolean);
}

function wordIn(words: readonly string[], w: string): boolean {
  const s = stemWord(w);
  return words.some((bw) => bw === w || stemWord(bw) === s);
}

/** Whole words only, plural-tolerant. A phrase matches only as a whole-word sequence in the blob; the count is how much of the query the name holds, not a style rank. */
export function scoreNameMatch(query: string, g: Garment): number {
  const blob = pieceSearchBlob(g);
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const seq = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^a-z0-9]+");
    if (new RegExp(`(?:^|[^a-z0-9])${seq}(?:[^a-z0-9]|$)`).test(blob)) return 10 + q.length;
  }
  const bag = blobWords(blob);
  let n = 0;
  for (const w of words) {
    if (w.length >= 3 && wordIn(bag, w)) n += 3;
  }
  return n;
}

/** Fuzzy names against livePool. Never invent a SKU. */
export function resolvePiecesFromText(text: string, garments: Garment[]): Garment[] {
  const pool = livePool(garments);
  const parts = tokenizeDressQuery(text);
  const found: Garment[] = [];
  const used = new Set<string>();
  for (const part of parts) {
    let best: Garment | null = null;
    let bestS = 0;
    for (const g of pool) {
      if (used.has(g.id)) continue;
      const s = scoreNameMatch(part, g);
      if (s > bestS) {
        bestS = s;
        best = g;
      }
    }
    if (best && bestS >= 3) {
      found.push(best);
      used.add(best.id);
    }
  }
  return found;
}

export function occasionFromDressPrompt(
  prompt: string,
  fallback?: Occasion | StyleFamily | null,
): Occasion | StyleFamily {
  const p = prompt.toLowerCase();
  if (/client|dinner|\bout\b/.test(p)) return "out";
  if (/comfy|couch|at home|off duty/.test(p)) return "comfy";
  if (/saturday|weekend/.test(p)) return "weekend";
  if (/travel/.test(p)) return "travel";
  if (/weekday|work|office/.test(p)) return "weekday";
  if (isStyleFamily(fallback)) return fallback;
  if (fallback) return mapOccasion(fallback);
  return "out";
}

const PIECE_WORD =
  /cable|loafer|oxford|knit|jean|chino|hoodie|polo|blazer|coat|mule|sneaker|trouser|camp|rugby|sweater|merino|boot|cap|belt|tee|shirt|990|sangallo|serafino/;

export function looksLikePieceAsk(prompt: string): boolean {
  const p = prompt.toLowerCase();
  const tokens = tokenizeDressQuery(p);
  if (/^(wear|put on|outfit with)\b/.test(p)) return tokens.length > 0;
  return tokens.some((t) => PIECE_WORD.test(t));
}

export type DressResult = {
  garmentIds: string[];
  occasion: Occasion | StyleFamily;
  pieces: Garment[];
  lockedIds: string[];
  /** Rule ids the draw had to waive (the relax ladder) to dress the piece; empty when the look passes every rule. */
  relaxed: string[];
};

export function bottomShoePair(pieces: Garment[]): string | null {
  const b = pieces.find((g) => slotOf(g) === "bottom");
  const s = pieces.find((g) => slotOf(g) === "footwear");
  if (!b || !s) return null;
  return pairKey(b.id, s.id);
}

/** Dress one or more locked pieces: a draw among the rule-passing looks that hold them, seeded by the day, the pieces and the closet. */
export function dressThisPiece(opts: {
  lockedIds: string[];
  garments: Garment[];
  looks?: Look[];
  occasion?: Occasion | StyleFamily | null;
  weather?: WeatherSnap;
  journal?: WearEntry[];
  previousIds?: string[];
  repeatPairs?: Set<string>;
  house?: House | "all" | null;
  taste?: TasteMemory;
  /** A counter mixed into the seed (another turn for the same piece). */
  turn?: number;
  today?: string;
  /**
   * Used with a gated weather snap (measured, high, rain or wind) to set
   * requireOuter. An unmeasured snap keeps the draw as it was.
   */
  season?: Season;
  /** Absent or "mens" dresses as today. */
  wardrobe?: "mens" | "womens" | "both";
}): DressResult | null {
  const pool = livePool(opts.garments);
  const lockedIds = [...new Set(opts.lockedIds)].filter((id) =>
    pool.some((g) => g.id === id),
  );
  if (
    lockedIds.some((id) => {
      const g = pool.find((x) => x.id === id);
      return g ? isUnslottedLock(g) : false;
    })
  ) {
    return null;
  }
  const house = opts.house && opts.house !== "all" ? opts.house : undefined;
  if (!lockedIds.length && !house) return null;
  const rawOccasion = opts.occasion ?? "out";
  const occasion = isStyleFamily(rawOccasion) ? rawOccasion : mapOccasion(rawOccasion);
  const usedCount = lookCountMap(opts.looks ?? []);
  const repeats =
    opts.repeatPairs ?? weekUniformKeys(opts.journal ?? [], pool);
  const today = opts.today ?? todayNY();
  const gated = snapIsGated(opts.weather) && opts.season !== undefined;
  const picked = pickLookWith(pool, {
    occasion,
    weather: opts.weather ?? { f: 68, label: "Fair", code: 2 },
    ...(gated && opts.weather && opts.season
      ? { season: opts.season, requireOuter: requireOuterFromSnap(occasion, opts.season, opts.weather) }
      : womenswearOn(opts.wardrobe) && opts.season
        ? { season: opts.season }
        : {}),
    lockedIds,
    previousIds: opts.previousIds,
    repeatPairs: repeats,
    usedCount,
    house,
    taste: opts.taste,
    salt: drawSeed(today, `dress:${occasion}:${[...lockedIds].sort().join(",")}`, liveIdsKey(pool), opts.turn ?? 0),
    today,
    journal: opts.journal,
    ...(opts.wardrobe === "womens" || opts.wardrobe === "both" ? { wardrobe: opts.wardrobe } : {}),
    legalCombo:
      house && !isStyleFamily(occasion)
        ? (p) => houseLegalCombo(p, house, occasion, undefined, pool)
        : undefined,
  });
  const ids = picked.ids;
  /* The draw checked the whole look: a locked piece it could not seat is not added back unchecked; there is no look. */
  if (lockedIds.length && !lockedIds.every((id) => ids.includes(id))) return null;
  const ordered = [...lockedIds, ...ids.filter((id) => !lockedIds.includes(id))];
  const pieces = ordered
    .map((id) => pool.find((g) => g.id === id))
    .filter((g): g is Garment => Boolean(g));
  if (pieces.length < 2) return null;
  if (lockedIds.some((id) => {
    const anchor = pieces.find((g) => g.id === id);
    return !anchor || !anchorLookOk(anchor, pieces);
  })) {
    return null;
  }
  if (house && !isStyleFamily(occasion) && !houseLegalCombo(pieces, house, occasion)) return null;
  return { garmentIds: pieces.map((g) => g.id), occasion, pieces, lockedIds, relaxed: picked.relaxed };
}

/** The detail sheet's line when no occasion holds a rule-passing look around the piece. */
export const NO_OUTFIT_NOTE = "No look in your closet works with this piece yet.";

/** Under that note, when the piece has no wear slot. */
export const PICK_CATEGORY_NUDGE = "Pick a category.";

/** The sheet's line when the camera tag never named the piece. */
export const NOT_NAMED_YET = "Not named yet: pick a category";

/**
 * "Outfit with this": dressThisPiece for the asked occasion, then each hero occasion the piece
 * can be dressed for (heroOccasionsFor, in its fixed order), so a piece the asked occasion
 * cannot hold still gets a look where one passes. Season, weather, occasion and the clashes
 * are never relaxed. Null when no occasion holds a rule-passing look.
 */
export function dressAcrossOccasions(opts: Parameters<typeof dressThisPiece>[0]): DressResult | null {
  const first = dressThisPiece(opts);
  if (first) return first;
  const pool = livePool(opts.garments);
  const hero = pool.find((g) => g.id === opts.lockedIds[0]);
  if (!hero) return null;
  const rawAsked = opts.occasion ?? "out";
  const asked = isStyleFamily(rawAsked) ? rawAsked : mapOccasion(rawAsked);
  for (const occasion of heroOccasionsFor(hero, pool)) {
    if (occasion === asked) continue;
    const next = dressThisPiece({ ...opts, occasion });
    if (next) return next;
  }
  return null;
}

export function moreOutfitsForLook(opts: {
  seedIds: string[];
  lockedIds: string[];
  garments: Garment[];
  looks?: Look[];
  occasion: Occasion;
  weather?: WeatherSnap;
  n?: number;
  house?: House | "all" | null;
}): DressResult[] {
  const n = opts.n ?? 3;
  const pool = livePool(opts.garments);
  const seedPieces = opts.seedIds
    .map((id) => pool.find((g) => g.id === id))
    .filter((g): g is Garment => Boolean(g));
  const usedPairs = new Set<string>();
  const seedPair = bottomShoePair(seedPieces);
  if (seedPair) usedPairs.add(seedPair);
  const usedLooks = new Set<string>([[...opts.seedIds].sort().join("|")]);
  const banned = new Set<string>();
  for (const g of seedPieces) {
    const s = slotOf(g);
    if ((s === "bottom" || s === "footwear") && !opts.lockedIds.includes(g.id)) {
      banned.add(g.id);
    }
  }
  const out: DressResult[] = [];
  for (let i = 0; i < 16 && out.length < n; i++) {
    const dressed = dressThisPiece({
      lockedIds: opts.lockedIds,
      garments: pool,
      looks: opts.looks,
      occasion: opts.occasion,
      weather: opts.weather,
      previousIds: [...banned],
      repeatPairs: usedPairs,
      house: opts.house,
      turn: i + 1,
    });
    if (!dressed) break;
    const key = [...dressed.garmentIds].sort().join("|");
    if (usedLooks.has(key)) continue;
    const pair = bottomShoePair(dressed.pieces);
    if (pair && usedPairs.has(pair)) continue;
    usedLooks.add(key);
    if (pair) usedPairs.add(pair);
    for (const g of dressed.pieces) {
      const s = slotOf(g);
      if ((s === "bottom" || s === "footwear") && !opts.lockedIds.includes(g.id)) {
        banned.add(g.id);
      }
    }
    out.push(dressed);
  }
  return out;
}

export function dressReply(
  pieces: Garment[],
  occasion: Occasion,
  lockedIds: string[],
): string {
  const star =
    pieces.find((g) => lockedIds.includes(g.id)) ?? pieces[0];
  if (!star) return occasion;
  const rest = pieces.filter((g) => g.id !== star.id).map((g) => g.name);
  return [`${star.name} · ${occasion}`, ...rest].join("\n");
}

export function dressOccasionFallback(dropOccasion?: Occasion | null): Occasion {
  return dropOccasion ? mapOccasion(dropOccasion) : "out";
}
