/**
 * The chapter the Lookbook shows. Pure: it only chooses among looks the page
 * already has. It does not dress or rank. Pass 1 drops every rule hit. Pass 2
 * may keep a soft hit from the supply while the chapter is still under four.
 * The preference used while picking stays in this function and is never returned.
 */
import { looseColor, nameLeadColor } from "./garment-color.ts";
import { collageSlots, leadPiece } from "./look-collage.ts";
import { colorFamily, twinGroups } from "./detectors.ts";
import { EXPERIMENT_BOOK_QUOTA } from "./experiment-mix.ts";
import { experimentOnlyLook, ruleFails, ruleHits, type RuleCtx } from "./stylist/legal.ts";
import { OCCASIONS, type Garment, type StyleFamily } from "./types.ts";

export type BookPick = {
  looks: Garment[][];
  /** How many looks short of four. Zero when the chapter has four or five. */
  shortBy: number;
};

export type BookOpts = {
  season: string;
  weatherF?: number;
  /** The family the cards were dressed for. The rule re-check uses it. */
  occasion?: string;
  max?: number;
  pool?: readonly Garment[];
  conditions?: RuleCtx["conditions"];
  taste?: RuleCtx["taste"];
  /** bookSupply looks, in that order. Pass 2 fills from these. */
  supply?: readonly (readonly Garment[])[];
  /** Experiment. Absent or false is today's path. */
  experiment?: boolean;
  /** Absent or "mens" keeps today's book. */
  wardrobe?: "mens" | "womens" | "both";
  /**
   * bookSupply looks kept with Experiment off. Pass 2 may still admit one of
   * these when it is experiment-only, so an Experiment-off look stays.
   */
  baseSupply?: readonly (readonly Garment[])[];
};

const LIGHT = new Set([
  "white",
  "ivory",
  "cream",
  "beige",
  "light blue",
  "pink",
  "blush",
  "khaki",
  "tan",
  "camel",
  "gold",
]);

const OUTER_WORDS: readonly (readonly [RegExp, string])[] = [
  [/blazer|sport\s?coat/, "blazers"],
  [/field/, "field jackets"],
  [/chore/, "chore jackets"],
  [/bomber/, "bombers"],
  [/truck/, "trucker jackets"],
  [/overcoat|topcoat|\bcoat\b/, "coats"],
  [/jacket/, "jackets"],
];

const TOP_WORDS: readonly (readonly [RegExp, string])[] = [
  [/polo/, "polos"],
  [/oxford/, "oxfords"],
  [/\btees?\b|t-shirt/, "tees"],
  [/knit|sweater|cardigan/, "knits"],
  [/shirt/, "shirts"],
];

const BOTTOM_WORDS: readonly (readonly [RegExp, string])[] = [
  [/cord/, "cords"],
  [/chino/, "chinos"],
  [/jean/, "jeans"],
  [/trouser|pant/, "trousers"],
];

const SHOE_WORDS: readonly (readonly [RegExp, string])[] = [
  [/loafer/, "loafers"],
  [/sneaker/, "sneakers"],
  [/boot/, "boots"],
  [/mule/, "mules"],
  [/derby/, "derbies"],
];

const COUNT_WORD = ["Zero", "One", "Two", "Three", "Four", "Five"];

export function bookShortBy(count: number): number {
  return Math.max(0, 4 - count);
}

export function chapterIndex(family: string): number {
  const at = OCCASIONS.findIndex((row) => row.id === family);
  return at < 0 ? 1 : at + 1;
}

export function nextChapter(family: string): StyleFamily {
  const at = OCCASIONS.findIndex((row) => row.id === family);
  const next = OCCASIONS[(at + 1 + OCCASIONS.length) % OCCASIONS.length] ?? OCCASIONS[0];
  return next.id;
}

export function lookNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}

/** "Look 01" or "Look 01-04". Empty when the chapter has no look. */
export function lookRangeLabel(count: number): string {
  if (count <= 0) return "";
  if (count === 1) return "Look 01";
  return `Look 01-${lookNumber(count - 1)}`;
}

export function chapterKicker(family: string, seasonLabel: string, weatherF?: number, measured = false): string {
  const num = String(chapterIndex(family)).padStart(2, "0");
  const temp = measured && weatherF !== undefined && Number.isFinite(weatherF) ? ` · ${Math.round(weatherF)}°F` : "";
  return `Chapter ${num} · ${seasonLabel}${temp}`;
}

export function shortBookLine(count: number, familyLabel: string, seasonLabel: string): string {
  const noun = count === 1 ? "look" : "looks";
  return `${count} ${noun} here for ${familyLabel} · ${seasonLabel}. Your closet has no more legal looks for it.`;
}

export function jacketOnLine(weatherF: number, conditions?: { wet?: boolean; windy?: boolean }): string {
  const sky = conditions?.wet ? "wet" : "dry";
  const air = conditions?.windy ? "windy" : "calm";
  return `Jacket on: ${Math.round(weatherF)}°F, ${sky}, ${air}.`;
}

function pieceBlob(g: Garment): string {
  return `${g.subtype ?? ""} ${g.name ?? ""} ${g.material ?? ""}`.toLowerCase();
}

function slotPiece(look: readonly Garment[], slot: "outer" | "top" | "bottom" | "shoes"): Garment | null {
  return collageSlots([...look]).find((piece) => piece.slot === slot)?.g ?? null;
}

function wordsOf(
  looks: readonly (readonly Garment[])[],
  slot: "outer" | "top" | "bottom" | "shoes",
  table: readonly (readonly [RegExp, string])[],
): string[] {
  const out: string[] = [];
  for (const look of looks) {
    const piece = slotPiece(look, slot);
    if (!piece) continue;
    const blob = pieceBlob(piece);
    const hit = table.find(([re]) => re.test(blob));
    const word = hit?.[1];
    if (word && !out.includes(word)) out.push(word);
  }
  return out;
}

function joinWords(words: readonly string[]): string {
  if (words.length === 0) return "";
  if (words.length === 1) return words[0]!;
  if (words.length === 2) return `${words[0]} and ${words[1]}`;
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** One sentence from the looks' own garment words. No house, no brand, no score. */
export function bookConcept(looks: readonly (readonly Garment[])[]): string {
  if (!looks.length) return "";
  const n = looks.length;
  const lead = n < COUNT_WORD.length ? `${COUNT_WORD[n]} ${n === 1 ? "look" : "looks"}` : `${n} looks`;
  const outers = wordsOf(looks, "outer", OUTER_WORDS);
  const tops = wordsOf(looks, "top", TOP_WORDS);
  const bottoms = wordsOf(looks, "bottom", BOTTOM_WORDS);
  const shoes = wordsOf(looks, "shoes", SHOE_WORDS);
  const head = outers.length && tops.length ? `${joinWords(outers)} over ${joinWords(tops)}` : joinWords(tops.length ? tops : outers);
  const parts = [head, joinWords(bottoms), shoes.length ? `${joinWords(shoes)} throughout` : ""].filter(Boolean);
  const body = parts.join(", ");
  const sentence = body ? `${body.charAt(0).toUpperCase()}${body.slice(1)}` : "";
  return sentence ? `${lead} from your closet. ${sentence}.` : `${lead} from your closet.`;
}

/** Top and bottom colours, in book order, six at most. Palette names, not css. */
export function bookSwatchColours(looks: readonly (readonly Garment[])[]): string[] {
  const out: string[] = [];
  for (const look of looks) {
    for (const slot of ["top", "bottom"] as const) {
      const piece = slotPiece(look, slot);
      if (!piece) continue;
      const color = nameLeadColor(piece.name) ?? looseColor(piece.colors?.[0]);
      if (!color || out.includes(color)) continue;
      out.push(color);
      if (out.length >= 6) return out;
    }
  }
  return out;
}

function idKey(look: readonly Garment[]): string {
  return look.map((g) => g.id).filter(Boolean).sort().join(".");
}

function topKind(g: Garment | null): string {
  if (!g) return "";
  const blob = pieceBlob(g);
  if (/polo/.test(blob)) return "polo";
  if (/tee|t-shirt|henley/.test(blob)) return "tee";
  if (/knit|sweater|cardigan/.test(blob)) return "knit";
  if (/oxford|shirt|button/.test(blob)) return "shirt";
  return "top";
}

function bottomKind(g: Garment | null): string {
  if (!g) return "";
  const blob = pieceBlob(g);
  if (/jean|denim/.test(blob)) return "jeans";
  if (/cord/.test(blob)) return "cord";
  if (/chino/.test(blob)) return "chino";
  return "trouser";
}

function dominantFamily(look: readonly Garment[]): string {
  const lead = leadPiece([...look]);
  const fromLead = lead ? colorFamily(lead) : null;
  if (fromLead) return fromLead;
  const counts = new Map<string, number>();
  for (const g of look) {
    const family = colorFamily(g);
    if (!family) continue;
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  let best = "";
  let n = 0;
  for (const [family, count] of counts) {
    if (count > n) {
      best = family;
      n = count;
    }
  }
  return best;
}

function paletteOf(g: Garment | null): string {
  if (!g) return "";
  return nameLeadColor(g.name) ?? looseColor(g.colors?.[0]) ?? "";
}

function isLight(look: readonly Garment[]): boolean {
  const lead = paletteOf(leadPiece([...look]));
  if (lead) return LIGHT.has(lead);
  let light = 0;
  let dark = 0;
  for (const g of look) {
    const color = paletteOf(g);
    if (!color) continue;
    if (LIGHT.has(color)) light += 1;
    else dark += 1;
  }
  return light > dark;
}

function isTailored(look: readonly Garment[]): boolean {
  const blob = look.map(pieceBlob).join(" ");
  if (/jean|sneaker|hoodie|cargo|chore/.test(blob)) return false;
  if (/blazer|sport\s?coat|oxford|loafer|trouser/.test(blob)) return true;
  const avg = look.reduce((sum, g) => sum + (g.formality ?? 2), 0) / Math.max(1, look.length);
  return avg >= 3;
}

function bookHits(look: Garment[], opts: BookOpts, pool: readonly Garment[]): { hard: string[]; soft: string[] } {
  return ruleHits(look, {
    occasion: opts.occasion ?? "weekday",
    season: opts.season,
    ...(opts.weatherF !== undefined ? { weatherF: opts.weatherF } : {}),
    ...(opts.conditions ? { conditions: opts.conditions } : {}),
    pool,
    ...(opts.taste ? { taste: opts.taste } : {}),
    ...(opts.experiment ? { experiment: true as const } : {}),
    ...(opts.wardrobe === "womens" || opts.wardrobe === "both" ? { wardrobe: opts.wardrobe } : {}),
  });
}

function hitsAny(look: Garment[], opts: BookOpts, pool: readonly Garment[]): boolean {
  const hits = bookHits(look, opts, pool);
  return hits.hard.length > 0 || hits.soft.length > 0;
}

/** Light change, then a tailored/relaxed change, then the earlier card. */
function beforeAlternate(look: Garment[], other: Garment[], prev: Garment[], index: number, otherIndex: number): boolean {
  const light = isLight(look) !== isLight(prev);
  const otherLight = isLight(other) !== isLight(prev);
  if (light !== otherLight) return light;
  const cut = isTailored(look) !== isTailored(prev);
  const otherCut = isTailored(other) !== isTailored(prev);
  if (cut !== otherCut) return cut;
  return index < otherIndex;
}

function alternate(middle: Garment[][], previous: Garment[]): Garment[][] {
  const left = [...middle];
  const out: Garment[][] = [];
  let prev = previous;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i += 1) {
      if (beforeAlternate(left[i]!, left[best]!, prev, i, best)) best = i;
    }
    const [next] = left.splice(best, 1);
    out.push(next!);
    prev = next!;
  }
  return out;
}

/**
 * Up to five looks from `cards`, week row first.
 * Pass 1 keeps the variety picks: same hero never twice, and at most two looks
 * share a bottom, a pair of shoes, or a dominant colour family. A new top type
 * comes first, then a new bottom type, then the earlier card. Any rule hit is left out.
 * Pass 2, when those picks are shorter than the supply, adds the remaining supply
 * looks in order. Shared shoes and colours are kept, a bottom is used at most twice,
 * and a combo is never repeated. A variety pick that is not itself a supply look
 * gives up its bottom when that is what lets a supply look in. A hard hit stays out,
 * except the widened family gate on a supply look. A soft hit is added only while
 * the chapter still has fewer than four looks.
 * The first card leads when it was kept. The next pick closes the variety run.
 * The middle alternates light and dark, then tailored and relaxed. Pass 2 follows.
 */
export function selectBook(cards: readonly (readonly Garment[])[], opts: BookOpts): BookPick {
  const max = opts.max ?? 5;
  const pool = opts.pool ?? cards.flat();
  const twins = twinGroups(pool);
  const seen = new Set<string>();
  const candidates: { look: Garment[]; index: number }[] = [];
  const baseKeys =
    opts.experiment && opts.baseSupply
      ? new Set(opts.baseSupply.map((row) => idKey(row.filter((g): g is Garment => Boolean(g)))))
      : null;
  const expCtx = opts.experiment ? bookCtx(opts, pool) : null;
  const onlyMemo = opts.experiment ? new Map<Garment[], boolean>() : null;
  const isOnly = (look: Garment[]) => {
    if (!expCtx || !onlyMemo) return false;
    const hit = onlyMemo.get(look);
    if (hit !== undefined) return hit;
    const value = experimentOnlyLook(look, expCtx);
    onlyMemo.set(look, value);
    return value;
  };
  cards.forEach((raw, index) => {
    const look = raw.filter((g): g is Garment => Boolean(g));
    const key = idKey(look);
    if (!key || seen.has(key)) return;
    seen.add(key);
    if (hitsAny(look, opts, pool)) return;
    /* Experiment-only looks wait for the quota or tail pass, unless they were
       already in the Experiment-off supply. Pass 1 must not move looks 01–03. */
    if (baseKeys && isOnly(look) && !baseKeys.has(key)) return;
    candidates.push({ look, index });
  });

  const chosen: { look: Garment[]; index: number }[] = [];
  const heroes = new Set<string>();
  const bottoms = new Map<string, number>();
  const shoes = new Map<string, number>();
  const colours = new Map<string, number>();
  const topTypes = new Set<string>();
  const bottomTypes = new Set<string>();
  const left = [...candidates];

  while (chosen.length < max && left.length) {
    let best = -1;
    let bestTop = false;
    let bestBottom = false;
    let bestIndex = Number.POSITIVE_INFINITY;
    for (let i = 0; i < left.length; i += 1) {
      const row = left[i]!;
      const heroPiece = leadPiece(row.look);
      const hero = heroPiece ? twins.key(heroPiece) : "";
      if (!hero || heroes.has(hero)) continue;
      const bottomPiece = slotPiece(row.look, "bottom");
      const shoePiece = slotPiece(row.look, "shoes");
      const bottom = bottomPiece ? twins.key(bottomPiece) : "";
      const shoe = shoePiece ? twins.key(shoePiece) : "";
      const colour = dominantFamily(row.look);
      if (bottom && (bottoms.get(bottom) ?? 0) >= 2) continue;
      if (shoe && (shoes.get(shoe) ?? 0) >= 2) continue;
      if (colour && (colours.get(colour) ?? 0) >= 2) continue;
      const top = topKind(slotPiece(row.look, "top"));
      const bot = bottomKind(bottomPiece);
      const newTop = Boolean(top && !topTypes.has(top));
      const newBottom = Boolean(bot && !bottomTypes.has(bot));
      let better = best < 0;
      if (!better && newTop !== bestTop) better = newTop;
      else if (!better && newBottom !== bestBottom) better = newBottom;
      else if (!better) better = row.index < bestIndex;
      if (!better) continue;
      best = i;
      bestTop = newTop;
      bestBottom = newBottom;
      bestIndex = row.index;
    }
    if (best < 0) break;
    const [row] = left.splice(best, 1);
    const picked = row!;
    chosen.push(picked);
    const heroPiece = leadPiece(picked.look);
    if (heroPiece) heroes.add(twins.key(heroPiece));
    const bottomPiece = slotPiece(picked.look, "bottom");
    const shoePiece = slotPiece(picked.look, "shoes");
    if (bottomPiece) {
      const key = twins.key(bottomPiece);
      bottoms.set(key, (bottoms.get(key) ?? 0) + 1);
    }
    if (shoePiece) {
      const key = twins.key(shoePiece);
      shoes.set(key, (shoes.get(key) ?? 0) + 1);
    }
    const colour = dominantFamily(picked.look);
    if (colour) colours.set(colour, (colours.get(colour) ?? 0) + 1);
    const top = topKind(slotPiece(picked.look, "top"));
    const bot = bottomKind(bottomPiece);
    if (top) topTypes.add(top);
    if (bot) bottomTypes.add(bot);
  }

  const looks = arrange(chosen.map((row) => row.look), candidates.map((row) => row.look));
  const supply = (opts.supply ?? [])
    .map((raw) => raw.filter((g): g is Garment => Boolean(g)))
    .filter((look) => idKey(look));
  const goal = supply.length ? Math.min(max, supply.length) : looks.length;
  if (supply.length && looks.length < goal) {
    const supplyKeys = new Set(supply.map((look) => idKey(look)));
    const bottomKey = (look: readonly Garment[]) => {
      const piece = slotPiece(look, "bottom");
      return piece ? twins.key(piece) : "";
    };
    const bottomsNow = () => {
      const map = new Map<string, number>();
      for (const look of looks) {
        const key = bottomKey(look);
        if (key) map.set(key, (map.get(key) ?? 0) + 1);
      }
      return map;
    };
    let guard = 0;
    while (looks.length < goal && guard < supply.length + 1) {
      guard += 1;
      let added = false;
      for (const look of supply) {
        if (looks.length >= goal) break;
        const key = idKey(look);
        if (looks.some((kept) => idKey(kept) === key)) continue;
        const hits = bookHits(look, opts, pool);
        /* FAMILY is the widened family gate. bookSupply already kept that look. */
        if (hits.hard.some((id) => id !== "FAMILY")) continue;
        /* Experiment-only looks wait for the quota pass, unless they were already
           in the Experiment-off supply (a widened FAMILY look). */
        if (opts.experiment && experimentOnlyLook(look, bookCtx(opts, pool))) {
          const baseKeys = new Set((opts.baseSupply ?? []).map((row) => idKey(row.filter((g): g is Garment => Boolean(g)))));
          if (!baseKeys.has(idKey(look))) continue;
        }
        if (hits.soft.length && looks.length >= 4) continue;
        const bottom = bottomKey(look);
        let counts = bottomsNow();
        while (bottom && (counts.get(bottom) ?? 0) >= 2) {
          let at = -1;
          for (let i = looks.length - 1; i >= 0; i -= 1) {
            const kept = looks[i]!;
            if (supplyKeys.has(idKey(kept))) continue;
            if (bottomKey(kept) === bottom) {
              at = i;
              break;
            }
          }
          if (at < 0) break;
          looks.splice(at, 1);
          counts = bottomsNow();
        }
        if (bottom && (bottomsNow().get(bottom) ?? 0) >= 2) continue;
        if (hits.soft.length && looks.length >= 4) continue;
        looks.push(look);
        added = true;
      }
      if (!added) break;
    }
  }
  /* Experiment looks fill only after in-lane looks, and at most two of five. */
  const fullBeforeQuota = looks.length >= max;
  if (opts.experiment && looks.length < max) {
    let experimentN = looks.filter((look) => experimentOnlyLook(look, bookCtx(opts, pool))).length;
    const poolLooks = [...candidates.map((row) => row.look), ...supply];
    for (const look of poolLooks) {
      if (looks.length >= max || experimentN >= EXPERIMENT_BOOK_QUOTA) break;
      const key = idKey(look);
      if (!key || looks.some((kept) => idKey(kept) === key)) continue;
      if (!experimentOnlyLook(look, bookCtx(opts, pool))) continue;
      if (ruleFails(look, { ...bookCtx(opts, pool), experiment: true }).length) continue;
      const bottom = bottomKeySafe(look, twins);
      const usedBottom = looks.filter((kept) => bottomKeySafe(kept, twins) === bottom && bottom).length;
      if (bottom && usedBottom >= 2) continue;
      const shoePiece = slotPiece(look, "shoes");
      const shoe = shoePiece ? twins.key(shoePiece) : "";
      const usedShoe = looks.filter((kept) => {
        const piece = slotPiece(kept, "shoes");
        return Boolean(shoe && piece && twins.key(piece) === shoe);
      }).length;
      if (shoe && usedShoe >= 2) continue;
      looks.push(look);
      experimentN += 1;
    }
  }
  /* A full book still swaps its tail for experiment-only supply looks. Looks 01–03 stay. */
  if (opts.experiment && fullBeforeQuota && looks.length >= max && supply.length) {
    let experimentN = looks.filter((look) => isOnly(look)).length;
    const appended: Garment[][] = [];
    for (const look of supply) {
      if (experimentN >= EXPERIMENT_BOOK_QUOTA) break;
      const key = idKey(look);
      if (!key || looks.some((kept) => idKey(kept) === key)) continue;
      if (!isOnly(look)) continue;
      looks.push(look);
      appended.push(look);
      experimentN += 1;
    }
    while (looks.length > max) {
      let at = -1;
      for (let i = looks.length - 1; i >= 3; i -= 1) {
        if (!isOnly(looks[i]!)) {
          at = i;
          break;
        }
      }
      if (at < 0) {
        const last = appended[appended.length - 1];
        at = last ? looks.lastIndexOf(last) : looks.length - 1;
      }
      if (at < 0) break;
      looks.splice(at, 1);
    }
  }
  return { looks, shortBy: bookShortBy(looks.length) };
}

function bookCtx(opts: BookOpts, pool: readonly Garment[]): RuleCtx {
  return {
    occasion: opts.occasion ?? "weekday",
    season: opts.season,
    ...(opts.weatherF !== undefined ? { weatherF: opts.weatherF } : {}),
    ...(opts.conditions ? { conditions: opts.conditions } : {}),
    pool,
    ...(opts.taste ? { taste: opts.taste } : {}),
    ...(opts.wardrobe === "womens" || opts.wardrobe === "both" ? { wardrobe: opts.wardrobe } : {}),
  };
}

function bottomKeySafe(look: readonly Garment[], twins: ReturnType<typeof twinGroups>): string {
  const piece = slotPiece(look, "bottom");
  return piece ? twins.key(piece) : "";
}

/** First kept card, then the middle, then the next pick. */
function arrange(picked: Garment[][], inputOrder: Garment[][]): Garment[][] {
  if (picked.length <= 1) return picked;
  const first = inputOrder.find((look) => picked.includes(look)) ?? picked[0]!;
  const rest = picked.filter((look) => look !== first);
  if (!rest.length) return [first];
  const last = rest[0]!;
  const middle = alternate(rest.slice(1), first);
  return [first, ...middle, last];
}
