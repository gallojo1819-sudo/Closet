/**
 * Sunday week planner. Pure: no React, no store, no fetch, no clock.
 * Each day is a pickDropWith draw, re-checked with lookIsShown and passesRules.
 * Rotation keeps tops, bottoms and outerwear from repeating on back-to-back days
 * when the rack allows. A swap is "not this one", never a dislike.
 */
import { liveIdsKey } from "../daily-pick.ts";
import { drawSeed } from "../draw.ts";
import { pickDropWith } from "../drop-pick.ts";
import { comboKey } from "../lookbook.ts";
import { lookIsShown, womenswearOn } from "../one-piece.ts";
import { livePool } from "../rack.ts";
import { seasonFromWeather } from "../season.ts";
import { coreComboKey, slotOf } from "../style.ts";
import { passesRules, type RuleCtx } from "../stylist/legal.ts";
import type { TasteMemory } from "../taste.ts";
import { dateFromIso, manualSnap } from "../trip/trip-weather.ts";
import type { Garment, Occasion, WearEntry, WeatherSnap } from "../types.ts";
import type { WardrobeMode } from "../wardrobe-mode.ts";
import { WEEK_MISSING_PIECE, WEEK_NO_LOOK_DAY } from "./copy.ts";
import { defaultOccasion, parseOccasionText } from "./occasion-parse.ts";
import type { WeekLength } from "./week-dates.ts";
import { weekDates } from "./week-dates.ts";

export type { WeekLength };

export type WeekWeatherSource = "forecast" | "manual" | "seasonal";

export type WeekDay = {
  index: number;
  date: string;
  occasion: Occasion;
  note: string;
  weather: WeatherSnap;
  lowF?: number;
  weatherSource: WeekWeatherSource;
  ids: string[];
  relaxed: string[];
  salt: number;
  locked: boolean;
  fromOccasion: boolean;
  swappedKeys: string[];
  message?: string;
};

export type WeekPlan = {
  v: 1;
  startDate: string;
  length: WeekLength;
  city: string;
  place: string;
  days: WeekDay[];
  roll: number;
  wardrobe: WardrobeMode;
};

export type WeekOpts = {
  garments: Garment[];
  taste?: TasteMemory;
  journal?: readonly WearEntry[];
  skippedTodayKeys?: readonly string[];
  today: string;
  wardrobe?: WardrobeMode;
  ownerSeed: string;
};

export type WeekDayWeatherIn = {
  date: string;
  weather: WeatherSnap;
  lowF?: number;
  weatherSource: WeekWeatherSource;
};

const NOTE_MAX = 60;
const DRAW_BUMPS = 10;

type PoolBits = {
  pool: Garment[];
  byId: Map<string, Garment>;
  liveIds: string;
  wardrobe: WardrobeMode;
};

function wardrobeOf(opts: WeekOpts): WardrobeMode {
  return opts.wardrobe ?? "mens";
}

function bitsOf(opts: WeekOpts): PoolBits {
  const pool = livePool(opts.garments);
  return {
    pool,
    byId: new Map(pool.map((g) => [g.id, g])),
    liveIds: liveIdsKey(pool),
    wardrobe: wardrobeOf(opts),
  };
}

function piecesOf(ids: readonly string[], byId: Map<string, Garment>): Garment[] {
  const out: Garment[] = [];
  for (const id of ids) {
    const g = byId.get(id);
    if (g) out.push(g);
  }
  return out;
}

function clipNote(raw: string): string {
  return raw.trim().slice(0, NOTE_MAX);
}

function topIdsOf(ids: readonly string[], byId: Map<string, Garment>): string[] {
  return ids.filter((id) => {
    const g = byId.get(id);
    if (!g) return false;
    const slot = slotOf(g);
    return slot === "top" || slot === "dress";
  });
}

function slotIdsOf(ids: readonly string[], byId: Map<string, Garment>, slot: string): string[] {
  return ids.filter((id) => {
    const g = byId.get(id);
    return g ? slotOf(g) === slot : false;
  });
}

function wornKeys(journal: WeekOpts["journal"]): string[] {
  if (!journal) return [];
  return journal
    .filter((j) => j.verdict === "worn")
    .slice(0, 7)
    .map((j) => comboKey(j.garmentIds));
}

function skipKeysForDay(dayDate: string, opts: WeekOpts, pool: Garment[]): string[] {
  if (dayDate !== opts.today) return [];
  const keys: string[] = [];
  for (const key of opts.skippedTodayKeys ?? []) {
    if (!key) continue;
    keys.push(key);
    const ids = key.split("|").filter(Boolean);
    if (ids.length) keys.push(coreComboKey(ids, pool));
  }
  for (const row of opts.journal ?? []) {
    if (row.verdict === "skipped" && row.date === opts.today) {
      keys.push(comboKey(row.garmentIds));
      keys.push(coreComboKey(row.garmentIds, pool));
    }
  }
  return keys;
}

function overlayNoteWeather(weather: WeatherSnap, note: string, date: string): WeatherSnap {
  if (!note.trim()) return weather;
  const parsed = parseOccasionText(note, date);
  let next = weather;
  if (parsed.tempF !== null) {
    const snap = manualSnap(parsed.tempF, parsed.rain === true, parsed.windy === true);
    if (snap) next = snap;
  }
  if (parsed.rain === true || parsed.windy === true) {
    next = { ...next };
    if (parsed.rain === true) next.wet = true;
    if (parsed.windy === true) next.windy = true;
  }
  return next;
}

function occasionForDay(date: string, note: string): Occasion {
  if (!note.trim()) return defaultOccasion(date);
  return parseOccasionText(note, date).occasion;
}

function ruleCtx(
  occasion: Occasion,
  weather: WeatherSnap,
  date: string,
  pool: readonly Garment[],
  taste: TasteMemory | undefined,
  wardrobe: WardrobeMode,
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
    occasion,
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
  wardrobe: WardrobeMode,
): boolean {
  const pieces = piecesOf(ids, byId);
  if (!lookIsShown(pieces, wardrobe)) return false;
  return passesRules(pieces, ctx).pass;
}

function dayKeys(day: WeekDay, pool: Garment[]): string[] {
  if (day.ids.length === 0) return [];
  return [comboKey(day.ids), coreComboKey(day.ids, pool)];
}

function otherDayKeys(days: readonly WeekDay[], skipIndex: number, pool: Garment[]): string[] {
  const keys: string[] = [];
  for (const day of days) {
    if (day.index === skipIndex) continue;
    keys.push(...dayKeys(day, pool));
  }
  return keys;
}

function usedTopsBottoms(days: readonly WeekDay[], skipIndex: number, byId: Map<string, Garment>): string[] {
  const ids = new Set<string>();
  for (const day of days) {
    if (day.index === skipIndex) continue;
    for (const id of topIdsOf(day.ids, byId)) ids.add(id);
    for (const id of slotIdsOf(day.ids, byId, "bottom")) ids.add(id);
  }
  return [...ids];
}

function neighbourPieces(
  days: readonly WeekDay[],
  index: number,
  byId: Map<string, Garment>,
  slots: readonly ("top" | "bottom" | "outerwear" | "footwear")[],
): string[] {
  const ids = new Set<string>();
  for (const n of [index - 1, index + 1]) {
    const day = days[n];
    if (!day) continue;
    if (slots.includes("top")) for (const id of topIdsOf(day.ids, byId)) ids.add(id);
    if (slots.includes("bottom")) for (const id of slotIdsOf(day.ids, byId, "bottom")) ids.add(id);
    if (slots.includes("outerwear")) for (const id of slotIdsOf(day.ids, byId, "outerwear")) ids.add(id);
    if (slots.includes("footwear")) for (const id of slotIdsOf(day.ids, byId, "footwear")) ids.add(id);
  }
  return [...ids];
}

function uniqueIds(lists: readonly (readonly string[])[]): string[] {
  return [...new Set(lists.flat())];
}

function excludeLadders(days: readonly WeekDay[], index: number, byId: Map<string, Garment>): string[][] {
  const weekUsed = usedTopsBottoms(days, index, byId);
  const backFull = neighbourPieces(days, index, byId, ["top", "bottom", "outerwear"]);
  const backNoOuter = neighbourPieces(days, index, byId, ["top", "bottom"]);
  const backTop = neighbourPieces(days, index, byId, ["top"]);
  const shoes = neighbourPieces(days, index, byId, ["footwear"]);
  return [
    uniqueIds([weekUsed, backFull, shoes]),
    uniqueIds([weekUsed, backFull]),
    uniqueIds([backFull, shoes]),
    backFull,
    backNoOuter,
    backTop,
    [],
  ];
}

function drawSalt(
  day: WeekDay,
  plan: Pick<WeekPlan, "startDate" | "roll">,
  opts: WeekOpts,
  liveIds: string,
  saltCounter: number,
): number {
  return drawSeed(
    day.date,
    `week-plan|${opts.ownerSeed}|${plan.startDate}|${day.index}|${plan.roll}`,
    liveIds,
    saltCounter,
  );
}

function tryDraw(
  day: WeekDay,
  plan: Pick<WeekPlan, "startDate" | "roll" | "days">,
  opts: WeekOpts,
  bits: PoolBits,
  saltCounter: number,
  excludeIds: string[],
  excludeKeys: string[],
): { ids: string[]; relaxed: string[]; salt: number } | null {
  const weather = overlayNoteWeather(day.weather, day.note, day.date);
  const occasion = day.occasion;
  const season = seasonFromWeather(weather.f, dateFromIso(day.date));
  for (let bump = 0; bump < DRAW_BUMPS; bump += 1) {
    const salt = drawSalt(day, plan, opts, bits.liveIds, saltCounter + bump);
    const picked = pickDropWith(
      [...bits.pool],
      weather,
      occasion,
      {
        salt,
        season,
        ...(excludeIds.length ? { excludeIds } : {}),
        ...(excludeKeys.length ? { excludeKeys } : {}),
        taste: opts.taste,
        journal: opts.journal,
        today: opts.today,
        ...(womenswearOn(bits.wardrobe) ? { wardrobe: bits.wardrobe } : {}),
      },
      dateFromIso(day.date),
    );
    if (picked.ids.length < 2) continue;
    const ctx = ruleCtx(occasion, weather, day.date, bits.pool, opts.taste, bits.wardrobe, picked.relaxed);
    if (!lookPasses(picked.ids, bits.byId, ctx, bits.wardrobe)) continue;
    const key = coreComboKey(picked.ids, bits.pool);
    const full = comboKey(picked.ids);
    if (excludeKeys.includes(key) || excludeKeys.includes(full)) continue;
    return { ids: picked.ids, relaxed: picked.relaxed, salt: saltCounter + bump };
  }
  return null;
}

function pickDayLook(
  day: WeekDay,
  plan: Pick<WeekPlan, "startDate" | "roll" | "days">,
  opts: WeekOpts,
  bits: PoolBits,
  saltCounter: number,
): { ids: string[]; relaxed: string[]; salt: number; message?: string } {
  const excludeKeys = [
    ...otherDayKeys(plan.days, day.index, bits.pool),
    ...day.swappedKeys,
    ...wornKeys(opts.journal),
    ...skipKeysForDay(day.date, opts, bits.pool),
  ];
  for (const excludeIds of excludeLadders(plan.days, day.index, bits.byId)) {
    const drawn = tryDraw(day, plan, opts, bits, saltCounter, excludeIds, excludeKeys);
    if (drawn) return drawn;
  }
  return { ids: [], relaxed: [], salt: saltCounter, message: WEEK_NO_LOOK_DAY };
}

function finishDay(
  base: WeekDay,
  drawn: { ids: string[]; relaxed: string[]; salt: number; message?: string },
): WeekDay {
  const next: WeekDay = {
    ...base,
    ids: drawn.ids,
    relaxed: drawn.relaxed,
    salt: drawn.salt,
  };
  if (drawn.message) next.message = drawn.message;
  else delete next.message;
  return next;
}

function emptyDay(
  index: number,
  row: WeekDayWeatherIn,
): WeekDay {
  return {
    index,
    date: row.date,
    occasion: defaultOccasion(row.date),
    note: "",
    weather: row.weather,
    ...(typeof row.lowF === "number" ? { lowF: row.lowF } : {}),
    weatherSource: row.weatherSource,
    ids: [],
    relaxed: [],
    salt: 0,
    locked: false,
    fromOccasion: false,
    swappedKeys: [],
  };
}

function clonePlan(plan: WeekPlan): WeekPlan {
  return {
    ...plan,
    days: plan.days.map((day) => ({
      ...day,
      ids: [...day.ids],
      relaxed: [...day.relaxed],
      swappedKeys: [...day.swappedKeys],
      weather: { ...day.weather },
    })),
  };
}

function repickUnlocked(
  plan: WeekPlan,
  opts: WeekOpts,
  bits: PoolBits,
  onlyIndex?: number,
): WeekPlan {
  const next = clonePlan(plan);
  for (let i = 0; i < next.days.length; i += 1) {
    const day = next.days[i]!;
    if (day.locked) continue;
    if (onlyIndex !== undefined && i !== onlyIndex) continue;
    if (onlyIndex === undefined && day.date < opts.today && day.ids.length > 0) continue;
    const drawn = pickDayLook(day, next, opts, bits, day.salt);
    next.days[i] = finishDay(day, drawn);
  }
  return next;
}

export function planWeek(
  input: {
    startDate: string;
    length: WeekLength;
    city: string;
    place: string;
    days: WeekDayWeatherIn[];
  },
  opts: WeekOpts,
): WeekPlan {
  const bits = bitsOf(opts);
  const dates = weekDates(input.startDate, input.length);
  const days: WeekDay[] = dates.map((date, index) => {
    const row = input.days[index] ?? {
      date,
      weather: input.days[0]?.weather ?? { f: 58, label: "Seasonal", code: 0 },
      weatherSource: "seasonal" as const,
    };
    return emptyDay(index, { ...row, date });
  });
  const plan: WeekPlan = {
    v: 1,
    startDate: input.startDate,
    length: input.length,
    city: input.city,
    place: input.place,
    days,
    roll: 0,
    wardrobe: bits.wardrobe,
  };
  return repickUnlocked(plan, opts, bits);
}

export function swapWeekDay(plan: WeekPlan, dayIndex: number, opts: WeekOpts): WeekPlan {
  const day = plan.days[dayIndex];
  if (!day || day.locked) return plan;
  const bits = bitsOf(opts);
  const next = clonePlan(plan);
  const current = next.days[dayIndex]!;
  const swapped = [...current.swappedKeys];
  if (current.ids.length) {
    swapped.push(comboKey(current.ids));
    swapped.push(coreComboKey(current.ids, bits.pool));
  }
  const bumped: WeekDay = { ...current, swappedKeys: swapped, salt: current.salt + 1 };
  next.days[dayIndex] = bumped;
  const drawn = pickDayLook(bumped, next, opts, bits, bumped.salt);
  next.days[dayIndex] = finishDay(bumped, drawn);
  return next;
}

export function setWeekDayNote(plan: WeekPlan, dayIndex: number, note: string, opts: WeekOpts): WeekPlan {
  const day = plan.days[dayIndex];
  if (!day) return plan;
  const next = clonePlan(plan);
  const clipped = clipNote(note);
  const current = next.days[dayIndex]!;
  current.note = clipped;
  current.occasion = occasionForDay(current.date, clipped);
  if (current.locked) return next;
  const bits = bitsOf(opts);
  const drawn = pickDayLook(current, next, opts, bits, current.salt);
  next.days[dayIndex] = finishDay(current, drawn);
  return next;
}

export function toggleWeekDayLock(plan: WeekPlan, dayIndex: number): WeekPlan {
  const day = plan.days[dayIndex];
  if (!day) return plan;
  const next = clonePlan(plan);
  next.days[dayIndex] = { ...next.days[dayIndex]!, locked: !day.locked };
  return next;
}

export function replanWeek(plan: WeekPlan, opts: WeekOpts): WeekPlan {
  const bits = bitsOf(opts);
  const next = clonePlan(plan);
  next.roll = plan.roll + 1;
  for (const day of next.days) {
    if (!day.locked) day.salt = 0;
  }
  return repickUnlocked(next, opts, bits);
}

export function setWeekDayWeather(
  plan: WeekPlan,
  dayIndex: number,
  snap: WeatherSnap,
  source: WeekWeatherSource,
  opts: WeekOpts,
): WeekPlan {
  const day = plan.days[dayIndex];
  if (!day) return plan;
  const next = clonePlan(plan);
  const current = next.days[dayIndex]!;
  current.weather = snap;
  current.weatherSource = source;
  delete current.lowF;
  if (current.locked) return next;
  const bits = bitsOf(opts);
  const drawn = pickDayLook(current, next, opts, bits, current.salt);
  next.days[dayIndex] = finishDay(current, drawn);
  return next;
}

export function useOccasionLookForDay(
  plan: WeekPlan,
  dayIndex: number,
  ids: string[],
  _opts: WeekOpts,
): WeekPlan {
  const day = plan.days[dayIndex];
  if (!day) return plan;
  const next = clonePlan(plan);
  next.days[dayIndex] = {
    ...next.days[dayIndex]!,
    ids: [...ids],
    relaxed: [],
    locked: true,
    fromOccasion: true,
  };
  delete next.days[dayIndex]!.message;
  return next;
}

export function repairMissingPieces(
  plan: WeekPlan,
  liveIds: ReadonlySet<string>,
  opts: WeekOpts,
): WeekPlan {
  const bits = bitsOf(opts);
  const next = clonePlan(plan);
  let changed = false;
  for (let i = 0; i < next.days.length; i += 1) {
    const day = next.days[i]!;
    const missing = day.ids.some((id) => !liveIds.has(id));
    if (!missing) continue;
    changed = true;
    const unlocked: WeekDay = { ...day, locked: false, fromOccasion: false };
    const drawn = pickDayLook(unlocked, next, opts, bits, unlocked.salt);
    const repaired = finishDay(unlocked, drawn);
    if (day.locked) repaired.message = WEEK_MISSING_PIECE;
    next.days[i] = repaired;
  }
  return changed ? next : plan;
}

export function setWeekLength(
  plan: WeekPlan,
  length: WeekLength,
  extraDays: WeekDayWeatherIn[],
  opts: WeekOpts,
): WeekPlan {
  if (plan.length === length) return plan;
  const bits = bitsOf(opts);
  const next = clonePlan(plan);
  next.length = length;
  if (length < plan.days.length) {
    next.days = next.days.slice(0, length).map((day, index) => ({ ...day, index }));
    return next;
  }
  const dates = weekDates(plan.startDate, length);
  for (let i = plan.days.length; i < length; i += 1) {
    const date = dates[i]!;
    const row = extraDays.find((d) => d.date === date) ?? extraDays[i - plan.days.length] ?? {
      date,
      weather: plan.days[0]?.weather ?? { f: 58, label: "Seasonal", code: 0 },
      weatherSource: "seasonal" as const,
    };
    next.days.push(emptyDay(i, { ...row, date }));
  }
  const filled = clonePlan(next);
  for (let i = plan.days.length; i < filled.days.length; i += 1) {
    const day = filled.days[i]!;
    const drawn = pickDayLook(day, filled, opts, bits, day.salt);
    filled.days[i] = finishDay(day, drawn);
  }
  return filled;
}

export function syncWeekWardrobe(plan: WeekPlan, opts: WeekOpts): WeekPlan {
  const bits = bitsOf(opts);
  if (plan.wardrobe === bits.wardrobe) return plan;
  const next = clonePlan(plan);
  next.wardrobe = bits.wardrobe;
  for (let i = 0; i < next.days.length; i += 1) {
    const day = next.days[i]!;
    if (!day.locked) continue;
    const pieces = piecesOf(day.ids, bits.byId);
    if (day.ids.length > 0 && lookIsShown(pieces, bits.wardrobe)) continue;
    next.days[i] = { ...day, locked: false, fromOccasion: false };
  }
  return repickUnlocked(next, opts, bits);
}
