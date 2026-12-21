/**
 * Trip planner. Pure: no React, no store, no fetch. Each day is a pickDropWith
 * draw from the live closet. Hard rules stay with the engine; this module only
 * seeds the draw, keeps tops fresh, and reuses bottoms, shoes and outers when
 * the swapped look still passes.
 */
import { liveIdsKey } from "../daily-pick.ts";
import { drawSeed } from "../draw.ts";
import { pickDropWith } from "../drop-pick.ts";
import { comboKey, rackCanDress } from "../lookbook.ts";
import { pieceLabel } from "../piece-label.ts";
import { livePool } from "../rack.ts";
import { seasonFromWeather } from "../season.ts";
import { lookIsShown, womenswearOn } from "../one-piece.ts";
import { slotOf } from "../style.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import { passesRules, type RuleCtx } from "../stylist/legal.ts";
import type { TasteMemory } from "../taste.ts";
import type { Garment, Occasion, WearEntry, WeatherSnap } from "../types.ts";
import { addTripDays, isTripDate, TRIP_CITY_MAX, TRIP_DAYS_MAX, TRIP_DAYS_MIN } from "./trip-forecast.ts";
import { dateFromIso } from "./trip-weather.ts";

export type TripOccasion = "casual" | "smart" | "dinner";
export type TripMix = "casual" | "smart" | "dinner" | "mixed";
export type TripDays = 2 | 3 | 4 | 5 | 6 | 7;

export type TripInput = {
  city: string;
  startDate: string;
  days: TripDays;
  mix: TripMix;
  dayOccasions?: TripOccasion[];
};

export type TripWeatherSource = "forecast" | "manual" | "seasonal";

export type TripDayWeatherIn = {
  weather: WeatherSnap;
  source: TripWeatherSource;
};

export type TripDay = {
  index: number;
  date: string;
  occasion: TripOccasion;
  weather: WeatherSnap;
  weatherSource: TripWeatherSource;
  ids: string[];
  relaxed: string[];
  salt: number;
  note?: string;
};

export type TripPlan = {
  v: 1;
  input: TripInput;
  place: string;
  days: TripDay[];
  checked: string[];
};

export type PlanTripOpts = {
  taste?: TasteMemory;
  journal?: readonly Pick<WearEntry, "date" | "garmentIds" | "verdict">[];
  ownerSeed: string;
  place?: string;
  /** Absent or "mens" packs as today. */
  wardrobe?: WardrobeMode;
};

export type PlanTripEmpty = { empty: true };
export type PlanTripResult = TripPlan | PlanTripEmpty;

export type ChecklistItem = {
  id: string;
  name: string;
  image: string;
  days: number[];
};

export type ChecklistGroup = {
  title: "Outerwear" | "Dresses & jumpsuits" | "Tops" | "Bottoms" | "Shoes" | "Accessories";
  items: ChecklistItem[];
};

export const NO_LOOK_NOTE = "No full look for this day's weather from your closet";
export const RELAXED_NOTE = "Some rules were eased for this day";

const MIXES: readonly TripMix[] = ["casual", "smart", "dinner", "mixed"];
const DAY_OCCS: readonly TripOccasion[] = ["casual", "smart", "dinner"];

export function isTripDays(n: number): n is TripDays {
  return Number.isInteger(n) && n >= TRIP_DAYS_MIN && n <= TRIP_DAYS_MAX;
}

export function isTripMix(raw: string): raw is TripMix {
  return (MIXES as readonly string[]).includes(raw);
}

export function isTripOccasion(raw: string): raw is TripOccasion {
  return (DAY_OCCS as readonly string[]).includes(raw);
}

/** casual → weekend, smart → weekday, dinner → out. */
export function engineOccasion(occasion: TripOccasion): Occasion {
  if (occasion === "casual") return "weekend";
  if (occasion === "dinner") return "out";
  return "weekday";
}

export function weekdayUtc(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

/** Mixed: smart on weekdays, casual on Saturday and Sunday. */
export function defaultDayOccasion(mix: TripMix, date: string): TripOccasion {
  if (mix === "casual" || mix === "smart" || mix === "dinner") return mix;
  const wd = weekdayUtc(date);
  return wd === 0 || wd === 6 ? "casual" : "smart";
}

export function resolveDayOccasions(input: TripInput): TripOccasion[] {
  const out: TripOccasion[] = [];
  for (let i = 0; i < input.days; i += 1) {
    const date = addTripDays(input.startDate, i);
    const picked = input.dayOccasions?.[i];
    out.push(picked && isTripOccasion(picked) ? picked : defaultDayOccasion(input.mix, date));
  }
  return out;
}

export function validateTripInput(raw: {
  city?: unknown;
  startDate?: unknown;
  days?: unknown;
  mix?: unknown;
}): TripInput | null {
  if (typeof raw.city !== "string") return null;
  const city = raw.city.trim();
  if (city.length < 1 || city.length > TRIP_CITY_MAX) return null;
  if (typeof raw.startDate !== "string" || !isTripDate(raw.startDate)) return null;
  const days = typeof raw.days === "number" ? raw.days : Number(raw.days);
  if (!isTripDays(days)) return null;
  if (typeof raw.mix !== "string" || !isTripMix(raw.mix)) return null;
  return { city, startDate: raw.startDate, days, mix: raw.mix };
}

export function reuseCap(days: number): number {
  return Math.ceil(days / 2) + 1;
}

function byIdMap(pool: readonly Garment[]): Map<string, Garment> {
  return new Map(pool.map((g) => [g.id, g]));
}

function piecesOf(ids: readonly string[], byId: Map<string, Garment>): Garment[] {
  const out: Garment[] = [];
  for (const id of ids) {
    const g = byId.get(id);
    if (g) out.push(g);
  }
  return out;
}

function slotIds(ids: readonly string[], byId: Map<string, Garment>, slots: readonly string[]): string[] {
  return ids.filter((id) => {
    const g = byId.get(id);
    if (!g) return false;
    const slot = slotOf(g);
    return slot !== null && slots.includes(slot);
  });
}

function topIdsOf(ids: readonly string[], byId: Map<string, Garment>): string[] {
  return slotIds(ids, byId, ["top", "dress"]);
}

function idInSlot(ids: readonly string[], byId: Map<string, Garment>, slot: string): string | undefined {
  return ids.find((id) => {
    const g = byId.get(id);
    return g ? slotOf(g) === slot : false;
  });
}

function replaceSlot(ids: readonly string[], byId: Map<string, Garment>, slot: string, nextId: string): string[] {
  const without = ids.filter((id) => {
    const g = byId.get(id);
    return !g || slotOf(g) !== slot;
  });
  return [...without, nextId];
}

export function dayRuleCtx(
  occasion: TripOccasion,
  weather: WeatherSnap,
  date: string,
  pool: readonly Garment[],
  taste?: TasteMemory,
  relax?: readonly string[],
  wardrobe?: WardrobeMode,
): RuleCtx {
  const engine = engineOccasion(occasion);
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
    occasion: engine,
    season,
    ...(weather.measured ? { weatherF: weather.f } : {}),
    ...(conditions ? { conditions } : {}),
    pool,
    ...(taste ? { taste } : {}),
    ...(relax && relax.length ? { relax } : {}),
    ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
  };
}

function lookPasses(
  ids: readonly string[],
  byId: Map<string, Garment>,
  ctx: RuleCtx,
  relaxed: readonly string[],
): boolean {
  const pieces = piecesOf(ids, byId);
  if (!lookIsShown(pieces, ctx.wardrobe)) return false;
  return passesRules(pieces, { ...ctx, ...(relaxed.length ? { relax: relaxed } : {}) }).pass;
}

function bump(map: Map<string, number>, ids: readonly string[]) {
  for (const id of ids) map.set(id, (map.get(id) ?? 0) + 1);
}

function packedSorted(map: Map<string, number>): string[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id]) => id);
}

function reuseSlot(
  ids: string[],
  slot: "bottom" | "footwear" | "outerwear",
  packed: Map<string, number>,
  cap: number | null,
  byId: Map<string, Garment>,
  ctx: RuleCtx,
  relaxed: readonly string[],
): string[] {
  const current = idInSlot(ids, byId, slot);
  if (!current) return ids;
  const distinct = packed.size;
  const isNew = !packed.has(current);
  const overCap = cap !== null && isNew && distinct >= cap;
  const candidates = packedSorted(packed).filter((id) => id !== current && byId.has(id));
  if (candidates.length === 0) return ids;
  /* Always bias toward a packed piece; insist when the cap would break. */
  for (const cand of candidates) {
    const next = replaceSlot(ids, byId, slot, cand);
    if (lookPasses(next, byId, ctx, relaxed)) return next;
  }
  if (overCap) return ids;
  return ids;
}

type DrawBits = {
  pool: Garment[];
  byId: Map<string, Garment>;
  taste?: TasteMemory;
  journal?: PlanTripOpts["journal"];
  ownerSeed: string;
  liveIds: string;
  startDate: string;
  wardrobe?: WardrobeMode;
};

function firstSalt(
  bits: DrawBits,
  day: { index: number; date: string; occasion: TripOccasion },
): number {
  return drawSeed(
    day.date,
    `pack|${bits.ownerSeed}|${bits.startDate}|${day.index}|${day.occasion}`,
    bits.liveIds,
    0,
  );
}

function drawDay(
  bits: DrawBits,
  day: { index: number; date: string; occasion: TripOccasion; weather: WeatherSnap },
  salt: number,
  excludeIds: string[],
  excludeKeys: string[],
): { ids: string[]; relaxed: string[]; salt: number } {
  const engine = engineOccasion(day.occasion);
  const picked = pickDropWith(
    bits.pool,
    day.weather,
    engine,
    {
      salt,
      taste: bits.taste,
      journal: bits.journal,
      today: day.date,
      ...(excludeIds.length ? { excludeIds } : {}),
      ...(excludeKeys.length ? { excludeKeys } : {}),
      ...(womenswearOn(bits.wardrobe) ? { wardrobe: bits.wardrobe } : {}),
    },
    dateFromIso(day.date),
  );
  return { ids: picked.ids, relaxed: picked.relaxed, salt };
}

function pickDayLook(
  bits: DrawBits,
  day: { index: number; date: string; occasion: TripOccasion; weather: WeatherSnap },
  salt: number,
  usedTops: Map<string, number>,
  prevTop: string | undefined,
  excludeKeys: string[],
): { ids: string[]; relaxed: string[]; salt: number } {
  const freshExclude = [...usedTops.keys()];
  const attempt = (keys: string[]) => {
    let drawn = drawDay(bits, day, salt, freshExclude, keys);
    if (drawn.ids.length === 0 && freshExclude.length > 0) {
      const backToBack = prevTop ? [prevTop] : [];
      drawn = drawDay(bits, day, salt, backToBack, keys);
      if (drawn.ids.length === 0 && backToBack.length > 0) {
        drawn = drawDay(bits, day, salt, [], keys);
      }
    }
    return drawn;
  };
  let drawn = attempt(excludeKeys);
  if (drawn.ids.length === 0 && excludeKeys.length > 0) drawn = attempt([]);
  return drawn;
}

function applyReuse(
  ids: string[],
  relaxed: string[],
  day: { occasion: TripOccasion; weather: WeatherSnap; date: string },
  bits: DrawBits,
  usedBottoms: Map<string, number>,
  usedShoes: Map<string, number>,
  usedOuters: Map<string, number>,
  cap: number,
): string[] {
  if (ids.length === 0) return ids;
  const ctx = dayRuleCtx(day.occasion, day.weather, day.date, bits.pool, bits.taste, undefined, bits.wardrobe);
  let next = ids;
  next = reuseSlot(next, "bottom", usedBottoms, cap, bits.byId, ctx, relaxed);
  next = reuseSlot(next, "footwear", usedShoes, cap, bits.byId, ctx, relaxed);
  next = reuseSlot(next, "outerwear", usedOuters, null, bits.byId, ctx, relaxed);
  return next;
}

function recordDay(
  ids: string[],
  byId: Map<string, Garment>,
  usedTops: Map<string, number>,
  usedBottoms: Map<string, number>,
  usedShoes: Map<string, number>,
  usedOuters: Map<string, number>,
) {
  bump(usedTops, topIdsOf(ids, byId));
  const bottom = idInSlot(ids, byId, "bottom");
  const shoe = idInSlot(ids, byId, "footwear");
  const outer = idInSlot(ids, byId, "outerwear");
  if (bottom) bump(usedBottoms, [bottom]);
  if (shoe) bump(usedShoes, [shoe]);
  if (outer) bump(usedOuters, [outer]);
}

function emptyDay(
  index: number,
  date: string,
  occasion: TripOccasion,
  weather: WeatherSnap,
  source: TripWeatherSource,
  salt: number,
): TripDay {
  return {
    index,
    date,
    occasion,
    weather,
    weatherSource: source,
    ids: [],
    relaxed: [],
    salt,
    note: NO_LOOK_NOTE,
  };
}

function finishDay(
  index: number,
  date: string,
  occasion: TripOccasion,
  weather: WeatherSnap,
  source: TripWeatherSource,
  ids: string[],
  relaxed: string[],
  salt: number,
): TripDay {
  if (ids.length === 0) return emptyDay(index, date, occasion, weather, source, salt);
  return {
    index,
    date,
    occasion,
    weather,
    weatherSource: source,
    ids,
    relaxed,
    salt,
    ...(relaxed.length ? { note: RELAXED_NOTE } : {}),
  };
}

function mapsFromDays(
  days: readonly TripDay[],
  byId: Map<string, Garment>,
  skipIndex?: number,
): {
  usedTops: Map<string, number>;
  usedBottoms: Map<string, number>;
  usedShoes: Map<string, number>;
  usedOuters: Map<string, number>;
} {
  const usedTops = new Map<string, number>();
  const usedBottoms = new Map<string, number>();
  const usedShoes = new Map<string, number>();
  const usedOuters = new Map<string, number>();
  for (const day of days) {
    if (skipIndex !== undefined && day.index === skipIndex) continue;
    if (day.ids.length === 0) continue;
    recordDay(day.ids, byId, usedTops, usedBottoms, usedShoes, usedOuters);
  }
  return { usedTops, usedBottoms, usedShoes, usedOuters };
}

function bitsOf(garments: Garment[], opts: PlanTripOpts, startDate: string): DrawBits | null {
  const pool = livePool(garments);
  if (!rackCanDress(pool, opts.wardrobe)) return null;
  return {
    pool,
    byId: byIdMap(pool),
    taste: opts.taste,
    journal: opts.journal,
    ownerSeed: opts.ownerSeed,
    liveIds: liveIdsKey(pool),
    startDate,
    ...(womenswearOn(opts.wardrobe) ? { wardrobe: opts.wardrobe } : {}),
  };
}

export function planTrip(
  garments: Garment[],
  input: TripInput,
  dayWeather: readonly TripDayWeatherIn[],
  opts: PlanTripOpts,
): PlanTripResult {
  const bits = bitsOf(garments, opts, input.startDate);
  if (!bits) return { empty: true };
  const occasions = resolveDayOccasions(input);
  const usedTops = new Map<string, number>();
  const usedBottoms = new Map<string, number>();
  const usedShoes = new Map<string, number>();
  const usedOuters = new Map<string, number>();
  const cap = reuseCap(input.days);
  const days: TripDay[] = [];
  let prevTop: string | undefined;
  for (let i = 0; i < input.days; i += 1) {
    const date = addTripDays(input.startDate, i);
    const occasion = occasions[i]!;
    const wx = dayWeather[i];
    if (!wx) {
      days.push(emptyDay(i, date, occasion, { f: 64, label: "Mild", code: 2 }, "seasonal", 1));
      continue;
    }
    const drawn = pickDayLook(
      bits,
      { index: i, date, occasion, weather: wx.weather },
      firstSalt(bits, { index: i, date, occasion }),
      usedTops,
      prevTop,
      [],
    );
    const ids = applyReuse(
      drawn.ids,
      drawn.relaxed,
      { occasion, weather: wx.weather, date },
      bits,
      usedBottoms,
      usedShoes,
      usedOuters,
      cap,
    );
    const day = finishDay(i, date, occasion, wx.weather, wx.source, ids, drawn.relaxed, drawn.salt);
    days.push(day);
    if (day.ids.length) {
      recordDay(day.ids, bits.byId, usedTops, usedBottoms, usedShoes, usedOuters);
      prevTop = topIdsOf(day.ids, bits.byId)[0];
    }
  }
  return {
    v: 1,
    input: { ...input, dayOccasions: occasions },
    place: opts.place ?? input.city,
    days,
    checked: [],
  };
}

function repickDay(
  plan: TripPlan,
  dayIndex: number,
  garments: Garment[],
  opts: PlanTripOpts,
  patch: Partial<Pick<TripDay, "occasion" | "weather" | "weatherSource">>,
): TripPlan {
  const day = plan.days[dayIndex];
  if (!day) return plan;
  const bits = bitsOf(garments, opts, plan.input.startDate);
  if (!bits) return plan;
  const occasion = patch.occasion ?? day.occasion;
  const weather = patch.weather ?? day.weather;
  const weatherSource = patch.weatherSource ?? day.weatherSource;
  const maps = mapsFromDays(plan.days, bits.byId, day.index);
  const prev = plan.days[dayIndex - 1];
  const prevTop = prev && prev.ids.length ? topIdsOf(prev.ids, bits.byId)[0] : undefined;
  const nextSalt = (day.salt + 1) >>> 0 || 1;
  const excludeKeys = day.ids.length ? [comboKey(day.ids)] : [];
  const drawn = pickDayLook(
    bits,
    { index: day.index, date: day.date, occasion, weather },
    nextSalt,
    maps.usedTops,
    prevTop,
    excludeKeys,
  );
  const ids = applyReuse(
    drawn.ids,
    drawn.relaxed,
    { occasion, weather, date: day.date },
    bits,
    maps.usedBottoms,
    maps.usedShoes,
    maps.usedOuters,
    reuseCap(plan.input.days),
  );
  const nextDay = finishDay(day.index, day.date, occasion, weather, weatherSource, ids, drawn.relaxed, drawn.salt);
  const days = plan.days.map((row, i) => (i === dayIndex ? nextDay : row));
  const occasions = days.map((row) => row.occasion);
  const live = new Set(bits.pool.map((g) => g.id));
  const checked = plan.checked.filter((id) => live.has(id) && days.some((row) => row.ids.includes(id)));
  return {
    ...plan,
    input: { ...plan.input, dayOccasions: occasions },
    days,
    checked,
  };
}

/** Re-pick one day with salt+1 and the current combo excluded. Other days keep their ids. */
export function swapTripDay(plan: TripPlan, dayIndex: number, garments: Garment[], opts: PlanTripOpts): TripPlan {
  return repickDay(plan, dayIndex, garments, opts, {});
}

export function setDayOccasion(
  plan: TripPlan,
  dayIndex: number,
  occasion: TripOccasion,
  garments: Garment[],
  opts: PlanTripOpts,
): TripPlan {
  return repickDay(plan, dayIndex, garments, opts, { occasion });
}

export function setDayWeather(
  plan: TripPlan,
  dayIndex: number,
  weather: WeatherSnap,
  garments: Garment[],
  opts: PlanTripOpts,
  source: TripWeatherSource = "manual",
): TripPlan {
  return repickDay(plan, dayIndex, garments, opts, { weather, weatherSource: source });
}

function groupTitle(slot: string | null, category: string, wardrobe?: WardrobeMode): ChecklistGroup["title"] | null {
  if (slot === "outerwear" || category === "outerwear") return "Outerwear";
  if (womenswearOn(wardrobe) && (slot === "dress" || category === "dress")) return "Dresses & jumpsuits";
  if (slot === "top" || slot === "dress" || category === "top" || category === "dress") return "Tops";
  if (slot === "bottom" || category === "bottom") return "Bottoms";
  if (slot === "footwear" || category === "footwear") return "Shoes";
  if (slot === "accessory" || category === "accessory") return "Accessories";
  return null;
}

export function checklistDaysLabel(days: readonly number[]): string {
  return days.map((d) => `Day ${d}`).join(", ");
}

export function packingChecklist(plan: TripPlan, garments: Garment[], wardrobe?: WardrobeMode): ChecklistGroup[] {
  const pool = livePool(garments);
  const byId = byIdMap(pool);
  const daysById = new Map<string, number[]>();
  for (const day of plan.days) {
    if (day.ids.length === 0) continue;
    const n = day.index + 1;
    for (const id of day.ids) {
      if (!byId.has(id)) continue;
      const list = daysById.get(id) ?? [];
      if (!list.includes(n)) list.push(n);
      daysById.set(id, list);
    }
  }
  const buckets: Record<ChecklistGroup["title"], ChecklistItem[]> = {
    Outerwear: [],
    "Dresses & jumpsuits": [],
    Tops: [],
    Bottoms: [],
    Shoes: [],
    Accessories: [],
  };
  for (const [id, days] of daysById) {
    const g = byId.get(id);
    if (!g) continue;
    const title = groupTitle(slotOf(g), g.category, wardrobe);
    if (!title) continue;
    days.sort((a, b) => a - b);
    buckets[title].push({
      id,
      name: pieceLabel(g, pool),
      image: g.cutoutSrc || g.imageSrc,
      days,
    });
  }
  const order: ChecklistGroup["title"][] = ["Outerwear", "Dresses & jumpsuits", "Tops", "Bottoms", "Shoes", "Accessories"];
  const out: ChecklistGroup[] = [];
  for (const title of order) {
    const items = buckets[title];
    if (title === "Accessories" && items.length === 0) continue;
    items.sort((a, b) => (a.days[0] ?? 0) - (b.days[0] ?? 0) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    if (items.length) out.push({ title, items });
  }
  return out;
}

export function distinctSlotCount(plan: TripPlan, garments: Garment[], slots: readonly string[]): number {
  const pool = livePool(garments);
  const byId = byIdMap(pool);
  const seen = new Set<string>();
  for (const day of plan.days) {
    for (const id of slotIds(day.ids, byId, slots)) seen.add(id);
  }
  return seen.size;
}
