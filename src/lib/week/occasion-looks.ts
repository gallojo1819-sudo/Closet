/**
 * Three occasion looks: the same draw as Today's Suggest, re-checked with
 * lookIsShown and passesRules. Dress is a stable re-order, never a new rule.
 */
import { liveIdsKey } from "../daily-pick.ts";
import { drawSeed } from "../draw.ts";
import { pickDropWith } from "../drop-pick.ts";
import { weekLeadPiece } from "../look.ts";
import { comboKey } from "../lookbook.ts";
import { lookIsShown, womenswearOn } from "../one-piece.ts";
import { livePool } from "../rack.ts";
import { seasonFromWeather } from "../season.ts";
import { coreComboKey, isBlazerPiece, slotOf } from "../style.ts";
import { passesRules, type RuleCtx } from "../stylist/legal.ts";
import type { TasteMemory } from "../taste.ts";
import { dateFromIso } from "../trip/trip-weather.ts";
import type { Garment, WearEntry, WeatherSnap } from "../types.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import { WEEK_FEWER, WEEK_NO_LOOK, WEEK_RELAXED } from "./copy.ts";
import type { ParsedOccasion } from "./occasion-parse.ts";

export const OCCASION_LOOK_COUNT = 3;

export type OccasionLook = { ids: string[]; relaxed: string[] };

export type OccasionLooksResult = { looks: OccasionLook[]; reason: string | null };

function piecesOf(ids: readonly string[], byId: Map<string, Garment>): Garment[] {
  const out: Garment[] = [];
  for (const id of ids) {
    const g = byId.get(id);
    if (g) out.push(g);
  }
  return out;
}

function ruleCtx(
  parsed: ParsedOccasion,
  weather: WeatherSnap,
  date: string,
  pool: readonly Garment[],
  taste: TasteMemory | undefined,
  wardrobe: WardrobeMode | undefined,
  relaxed: readonly string[],
): RuleCtx {
  const season = seasonFromWeather(weather.f, dateFromIso(date));
  const highF =
    typeof weather.highF === "number" && Number.isFinite(weather.highF)
      ? weather.highF
      : weather.measured
        ? weather.f
        : undefined;
  const conditions =
    highF !== undefined || weather.wet !== undefined || weather.windy !== undefined
      ? {
          ...(highF !== undefined ? { highF } : {}),
          ...(weather.wet !== undefined ? { wet: weather.wet } : {}),
          ...(weather.windy !== undefined ? { windy: weather.windy } : {}),
        }
      : undefined;
  return {
    occasion: parsed.occasion,
    season,
    ...(weather.measured ? { weatherF: weather.f } : {}),
    ...(conditions ? { conditions } : {}),
    pool,
    ...(taste ? { taste } : {}),
    ...(relaxed.length ? { relax: relaxed } : {}),
    ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
  };
}

function lookPasses(
  ids: readonly string[],
  byId: Map<string, Garment>,
  ctx: RuleCtx,
  wardrobe: WardrobeMode | undefined,
): boolean {
  const pieces = piecesOf(ids, byId);
  if (!lookIsShown(pieces, wardrobe)) return false;
  return passesRules(pieces, ctx).pass;
}

function tailoredBottom(g: Garment): boolean {
  const blob = `${g.name} ${g.subtype ?? ""}`.toLowerCase();
  return /trouser|chino|dress pant|wool pant/.test(blob) && !/jean|short/.test(blob);
}

function dressShoe(g: Garment): boolean {
  const blob = `${g.name} ${g.subtype ?? ""}`.toLowerCase();
  return /loafer|oxford|derby|monk|dress shoe|pump|heel/.test(blob);
}

function dressRank(pieces: Garment[], parsed: ParsedOccasion, weather: WeatherSnap): number {
  const dress = parsed.dress;
  if (!dress) return 0;
  const high = weather.highF ?? weather.f;
  const tailoringOk = high < 75 && weather.wet !== true;
  const hasCoat = pieces.some((g) => isBlazerPiece(g));
  const hasTailored = pieces.some((g) => slotOf(g) === "bottom" && tailoredBottom(g));
  const hasDressShoe = pieces.some((g) => slotOf(g) === "footwear" && dressShoe(g));
  if (dress === "formal" || dress === "dressy" || dress === "smart") {
    let n = 0;
    if (tailoringOk && hasCoat) n += 3;
    if (hasTailored) n += 2;
    if (hasDressShoe) n += 1;
    return n;
  }
  if (dress === "casual") {
    let n = 0;
    if (!hasCoat) n += 2;
    if (!hasTailored) n += 1;
    return n;
  }
  return 0;
}

function wornKeys(journal: readonly Pick<WearEntry, "date" | "garmentIds" | "verdict">[] | undefined): string[] {
  if (!journal) return [];
  return journal
    .filter((j) => j.verdict === "worn")
    .slice(0, 7)
    .map((j) => comboKey(j.garmentIds));
}

export function occasionLooks(
  garments: Garment[],
  parsed: ParsedOccasion,
  weather: WeatherSnap,
  opts: {
    date: string;
    today: string;
    taste?: TasteMemory;
    journal?: readonly Pick<WearEntry, "date" | "garmentIds" | "verdict">[];
    skippedTodayKeys?: readonly string[];
    wardrobe?: WardrobeMode;
    ownerSeed: string;
    counter?: number;
  },
): OccasionLooksResult {
  const pool = livePool(garments);
  const byId = new Map(pool.map((g) => [g.id, g]));
  const liveIds = liveIdsKey(pool);
  const counter = opts.counter ?? 0;
  const exclude = new Set<string>(wornKeys(opts.journal));
  if (opts.date === opts.today) {
    for (const key of opts.skippedTodayKeys ?? []) {
      if (key) exclude.add(key);
      const ids = key.split("|").filter(Boolean);
      if (ids.length) exclude.add(coreComboKey(ids, pool));
    }
    for (const row of opts.journal ?? []) {
      if (row.verdict === "skipped" && row.date === opts.today) {
        exclude.add(comboKey(row.garmentIds));
        exclude.add(coreComboKey(row.garmentIds, pool));
      }
    }
  }
  const season = seasonFromWeather(weather.f, dateFromIso(opts.date));
  const drawn: { ids: string[]; relaxed: string[]; lead: string | null; rank: number; order: number }[] = [];
  const skippedLeads: { ids: string[]; relaxed: string[]; lead: string | null; rank: number }[] = [];
  const leads = new Set<string>();
  const want = OCCASION_LOOK_COUNT;
  for (let i = 0; i < want * 4 && drawn.length < want; i += 1) {
    const picked = pickDropWith(
      [...pool],
      weather,
      parsed.occasion,
      {
        salt: drawSeed(opts.date, `week-occasion|${opts.ownerSeed}`, liveIds, counter * 10 + i),
        season,
        excludeKeys: [...exclude],
        taste: opts.taste,
        today: opts.today,
        journal: opts.journal,
        ...(womenswearOn(opts.wardrobe) ? { wardrobe: opts.wardrobe } : {}),
      },
      dateFromIso(opts.date),
    );
    if (picked.ids.length < 2) continue;
    const pieces = piecesOf(picked.ids, byId);
    const ctx = ruleCtx(parsed, weather, opts.date, pool, opts.taste, opts.wardrobe, picked.relaxed);
    if (!lookPasses(picked.ids, byId, ctx, opts.wardrobe)) continue;
    const key = coreComboKey(picked.ids, pool);
    if (exclude.has(key) || exclude.has(comboKey(picked.ids))) continue;
    const lead = weekLeadPiece(pieces)?.id ?? null;
    if (lead && leads.has(lead) && drawn.length + 1 < want) {
      skippedLeads.push({
        ids: picked.ids,
        relaxed: picked.relaxed,
        lead,
        rank: dressRank(pieces, parsed, weather),
      });
      continue;
    }
    exclude.add(key);
    exclude.add(comboKey(picked.ids));
    if (lead) leads.add(lead);
    drawn.push({
      ids: picked.ids,
      relaxed: picked.relaxed,
      lead,
      rank: dressRank(pieces, parsed, weather),
      order: drawn.length,
    });
  }
  if (drawn.length < want) {
    for (const row of skippedLeads) {
      if (drawn.length >= want) break;
      const key = coreComboKey(row.ids, pool);
      if (exclude.has(key) || exclude.has(comboKey(row.ids))) continue;
      exclude.add(key);
      exclude.add(comboKey(row.ids));
      drawn.push({
        ids: row.ids,
        relaxed: row.relaxed,
        lead: row.lead,
        rank: row.rank,
        order: drawn.length,
      });
    }
  }
  drawn.sort((a, b) => b.rank - a.rank || a.order - b.order);
  const looks = drawn.map((row) => ({ ids: row.ids, relaxed: row.relaxed }));
  if (looks.length >= want) return { looks, reason: null };
  if (looks.length === 0) return { looks, reason: WEEK_NO_LOOK };
  const relaxed = looks.some((look) => look.relaxed.length > 0);
  return { looks, reason: relaxed ? WEEK_RELAXED : WEEK_FEWER };
}
