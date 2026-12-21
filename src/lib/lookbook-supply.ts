/**
 * The Lookbook's book. One anchored draw per candidate hero, so a family gets up to `max`
 * looks. Look 01 is the engine page's first card that passes. Extra draws use the same
 * picker Today uses, locked on the hero. Widening is an option on those extra draws only:
 * a plain tee may be a Modern or Workwear top, and a clean trouser a Preppy bottom.
 * Today and the engine page never set it. A stored category of "other" is not a hero
 * or a partner. Nothing is written.
 */
import { pickDropWith } from "./drop-pick.ts";
import library from "./detectors/library.json" with { type: "json" };
import { detectorColor } from "./detectors/palette.ts";
import { twinGroups } from "./detectors/ideas.ts";
import { leadPiece } from "./look-collage.ts";
import { comboKey } from "./lookbook.ts";
import { seasonFromWeather, seasonWarmth, type Season } from "./season.ts";
import { dressOuterTempF, pieceCanJoin, type StyleFamily } from "./style-family.ts";
import { isOnePiece, lookIsShown, womenswearOn } from "./one-piece.ts";
import { isOuterCandidate, mildWinter, slotOf } from "./style.ts";
import { jacketRequired } from "./stylist/jackets.ts";
import { EXPERIMENT_BOOK_QUOTA } from "./experiment-mix.ts";
import { experimentOnlyLook, pieceRuleFails, ruleFails, ruleHits, type RuleCtx } from "./stylist/legal.ts";
import type { TasteMemory } from "./taste.ts";
import type { Garment, WeatherSnap } from "./types.ts";

export type BookSupply = {
  looks: Garment[][];
  tried: number;
  heroes: string[];
  /** Looks kept before the Experiment fill. Same as `looks` when Experiment is off. */
  baseLooks: Garment[][];
};

const CELL_KEYS = (library.cells as { key: string }[]).map((cell) => cell.key);

/** The same colour gate the engine rows use: a look must pass it on some row. */
export function bookPassesColor(look: Garment[], color: string | null | undefined): boolean {
  if (!color) return true;
  return CELL_KEYS.some((key) => detectorColor(look, color, key).passed);
}

export function bookSupply(
  garments: Garment[],
  family: StyleFamily,
  weather: WeatherSnap,
  opts: {
    max?: number;
    maxTries?: number;
    season?: Season;
    taste?: TasteMemory;
    seed?: Garment[][];
    widen?: boolean;
    color?: string | null;
    experiment?: boolean;
    /** Absent or "mens" keeps today's book. */
    wardrobe?: "mens" | "womens" | "both";
  } = {},
): BookSupply {
  const max = opts.max ?? 5;
  const maxTries = opts.maxTries ?? 12;
  const season = opts.season ?? seasonFromWeather(weather.f);
  const temp = dressOuterTempF(weather);
  const needJacket = jacketRequired(family, season, temp, { wet: weather.wet, windy: weather.windy });
  const allowWiden = opts.widen !== false;
  const otherIds = new Set(garments.filter((g) => g.category === "other").map((g) => g.id));
  const twins = twinGroups(garments);
  const key = (g: Garment) => twins.key(g);
  const byId = new Map(garments.map((g) => [g.id, g]));
  const looks: Garment[][] = [];
  const heroes = new Set<string>();
  const used = new Set<string>();
  const ctx: RuleCtx = {
    occasion: family,
    season,
    ...(weather.measured ? { weatherF: weather.f } : {}),
    conditions: {
      ...(typeof weather.highF === "number" ? { highF: weather.highF } : {}),
      wet: weather.wet === true,
      windy: weather.windy === true,
    },
    pool: garments,
    taste: opts.taste,
    ...(womenswearOn(opts.wardrobe) ? { wardrobe: opts.wardrobe } : {}),
  };
  const allowOne = womenswearOn(opts.wardrobe);
  const longEnough = (look: Garment[]) => lookIsShown(look, opts.wardrobe);
  const heroOf = (look: Garment[]) => leadPiece(look);
  const sameSlot = (a: Garment[], b: Garment[], slot: string) => {
    const matches = (g: Garment) => {
      if ((slot === "top" || slot === "bottom") && allowOne && isOnePiece(g)) return true;
      return slotOf(g) === slot;
    };
    const x = a.find((g) => matches(g) && g.id !== heroOf(a)?.id);
    return Boolean(x && b.some((g) => g.id === x.id));
  };
  const bottomUses = (look: Garment[]) => looks.filter((l) => sameSlot(l, look, "bottom")).length;
  const hardOf = (look: Garment[], widened: boolean) => ruleHits(look, widened ? { ...ctx, widen: true } : ctx).hard;
  /* A second look on a hero must change the top and the bottom. */
  const accept = (look: Garment[], restyle = false, widened = false): boolean => {
    if (looks.length >= max || !longEnough(look)) return false;
    if (!bookPassesColor(look, opts.color)) return false;
    if (look.some((g) => otherIds.has(g.id) || g.category === "other")) return false;
    const lead = heroOf(look);
    if (!lead || otherIds.has(lead.id)) return false;
    const k = key(lead);
    const sameHero = looks.filter((l) => key(heroOf(l)!) === k);
    if (!restyle && sameHero.length) return false;
    if (restyle && (sameHero.length !== 1 || sameSlot(sameHero[0]!, look, "top") || sameSlot(sameHero[0]!, look, "bottom"))) return false;
    if (bottomUses(look) >= 2) return false;
    if (used.has(comboKey(look.map((g) => g.id)))) return false;
    if (hardOf(look, widened).length) return false;
    if (widened && hardOf(look, false).some((id) => id !== "FAMILY")) return false;
    heroes.add(k);
    used.add(comboKey(look.map((g) => g.id)));
    looks.push(look);
    return true;
  };
  /* The engine page first. Look 01 stays its first card that passes. */
  for (const look of opts.seed ?? []) accept(look);
  const slotHero = (g: Garment) => {
    if (allowOne && isOnePiece(g)) return true;
    return needJacket ? isOuterCandidate(g) && slotOf(g) !== "top" : slotOf(g) === "top";
  };
  let seen = new Set<string>();
  const pickCandidates = (widened: boolean) => {
    const next: Garment[] = [];
    for (const g of garments) {
      if (otherIds.has(g.id) || g.category === "other") continue;
      const join =
        widened || allowOne
          ? { ...(widened ? { widen: true as const } : {}), ...(allowOne ? { wardrobe: opts.wardrobe } : {}) }
          : undefined;
      if (!slotHero(g) || !pieceCanJoin(g, family, slotOf(g), temp, join)) continue;
      if (pieceRuleFails(g, ctx).some((id) => id.startsWith("SEA-") || id === "DELETED")) continue;
      /* A jacket two warmth steps off this day cannot lead a look. Skip the draw. */
      if (needJacket && isOuterCandidate(g) && slotOf(g) !== "top") {
        const reading = typeof weather.highF === "number" ? weather.highF : temp;
        const target = mildWinter(season, reading) ? seasonWarmth("fall") : seasonWarmth(season);
        if (Math.abs((g.warmth ?? 0) - target) >= 2) continue;
      }
      const k = key(g);
      if (seen.has(k)) continue;
      seen.add(k);
      next.push(g);
    }
    return next;
  };
  let candidates = pickCandidates(false);
  let tried = 0;
  const draw = (hero: Garment, previous: Garment[] | undefined, widened: boolean) => {
    tried += 1;
    const picked = pickDropWith(garments, weather, family, {
      lockedIds: [hero.id],
      salt: 1 + tried,
      season,
      taste: opts.taste,
      excludeKeys: [...used],
      excludeIds: [...otherIds],
      /* Past four looks, a miss must not run the eightfold search. The fifth is cheap or it is skipped.
         A widened miss is capped the same way: summer Modern has few of these tops. */
      ...(widened || looks.length >= 4 ? { maxTries: widened ? 400 : 200 } : {}),
      ...(widened ? { widen: true as const } : {}),
      ...(allowOne ? { wardrobe: opts.wardrobe } : {}),
      ...(previous ? { previousIds: previous.map((g) => g.id), skip: true } : {}),
    });
    return picked.ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  };
  const pass1 = (limit: number, widened: boolean) => {
    let pastFour = 0;
    for (const hero of candidates) {
      if (looks.length >= max || tried >= limit) break;
      if (!widened && looks.length >= 4 && pastFour >= 2) break;
      if (heroes.has(key(hero))) continue;
      if (!widened && looks.length >= 4) pastFour += 1;
      accept(draw(hero, looks[looks.length - 1], widened), false, widened);
    }
  };
  pass1(maxTries, false);
  /* Few legal jackets: one hero may lead a second look, with a new top and a new bottom. */
  for (let i = 0; looks.length < Math.min(max, 4) && i < looks.length && tried < maxTries + 8; i += 1) {
    const first = looks[i]!;
    const hero = heroOf(first);
    if (!hero) continue;
    if (looks.filter((l) => key(heroOf(l)!) === key(hero)).length > 1) continue;
    for (let n = 0; n < 2 && looks.length < Math.min(max, 4); n += 1) {
      if (accept(draw(hero, first, false), true, false)) break;
    }
  }
  /* Still short of 4: widen the extra draws only. A short budget: a summer Modern
     closet has few of these tops, and the draws that miss are the slow ones. */
  const WIDEN_TRIES = 6;
  if (looks.length < 4 && allowWiden) {
    seen = new Set();
    candidates = pickCandidates(true);
    pass1(tried + WIDEN_TRIES, true);
  }
  /* Looks kept with Experiment off, including a widened FAMILY look. */
  const baseLooks = looks.map((look) => [...look]);
  /* Experiment looks fill after in-lane looks, even when the chapter is already full.
     They are supply for selectBook, which keeps the book at `max`. */
  if (opts.experiment) {
    const expCtx: RuleCtx = { ...ctx, experiment: true };
    let experimentN = looks.filter((look) => experimentOnlyLook(look, ctx)).length;
    const acceptExperiment = (look: Garment[]): boolean => {
      if (experimentN >= EXPERIMENT_BOOK_QUOTA || !longEnough(look)) return false;
      if (!bookPassesColor(look, opts.color)) return false;
      if (look.some((g) => otherIds.has(g.id) || g.category === "other")) return false;
      const lead = heroOf(look);
      if (!lead || otherIds.has(lead.id)) return false;
      if (bottomUses(look) >= 2) return false;
      if (used.has(comboKey(look.map((g) => g.id)))) return false;
      if (ruleFails(look, expCtx).length) return false;
      if (!experimentOnlyLook(look, ctx)) return false;
      heroes.add(key(lead));
      used.add(comboKey(look.map((g) => g.id)));
      looks.push(look);
      experimentN += 1;
      return true;
    };
    for (const look of opts.seed ?? []) acceptExperiment(look);
    seen = new Set();
    const expHeroes = garments.filter((g) => {
      if (otherIds.has(g.id) || g.category === "other") return false;
      if (!slotHero(g) || !pieceCanJoin(g, family, slotOf(g), temp, { experiment: true })) return false;
      const k = key(g);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    let expTries = 0;
    for (const hero of expHeroes) {
      if (experimentN >= EXPERIMENT_BOOK_QUOTA || expTries >= 4) break;
      if (pieceCanJoin(hero, family, slotOf(hero), temp)) continue;
      expTries += 1;
      tried += 1;
      const picked = pickDropWith(garments, weather, family, {
        lockedIds: [hero.id],
        salt: 1 + tried,
        season,
        taste: opts.taste,
        excludeKeys: [...used],
        excludeIds: [...otherIds],
        maxTries: 80,
        experiment: true,
        ...(allowOne ? { wardrobe: opts.wardrobe } : {}),
      });
      acceptExperiment(picked.ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)));
    }
  }
  return { looks, tried, heroes: [...heroes], baseLooks };
}
