/**
 * Deterministic phrase reader for "What's on?". Pure: no React, no store, no fetch,
 * no clock. The page passes today. Relative imports only.
 */
import type { Occasion } from "../types.ts";

export type ParsedOccasion = {
  text: string;
  occasion: Occasion;
  dress: "casual" | "smart" | "dressy" | "formal" | null;
  setting: "indoor" | "outdoor" | null;
  tempF: number | null;
  rain: boolean | null;
  windy: boolean | null;
  city: string | null;
  date: string | null;
  month: number | null;
  rangeDays: number | null;
  matched: boolean;
};

const TEXT_MAX = 160;

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const WEATHER_WORDS = new Set([
  "rain",
  "rainy",
  "showers",
  "shower",
  "storm",
  "stormy",
  "wind",
  "windy",
  "degrees",
  "degree",
  "sunny",
  "cold",
  "hot",
  "warm",
  "cool",
]);

const DATE_STOP = new Set([
  "tomorrow",
  "today",
  "tonight",
  "weekend",
  "outdoor",
  "indoor",
  "inside",
  "outside",
  "next",
  "this",
]);

const CITY_STOP = new Set([
  "dinner",
  "lunch",
  "brunch",
  "drinks",
  "work",
  "office",
  "the",
  "a",
  "an",
  "my",
  "our",
  "home",
  "gym",
  "school",
  "bed",
  "party",
  "meeting",
  "wedding",
  "see",
  "eat",
  "grab",
  "get",
  "go",
  "going",
  "client",
  "interview",
  "date",
  "concert",
  "theatre",
  "theater",
  "gala",
  "errands",
  "commute",
  "couch",
  "trip",
  "travel",
  "flight",
]);

const NEIGHBOURHOOD: Record<string, string> = {
  soho: "New York",
  tribeca: "New York",
  brooklyn: "New York",
  manhattan: "New York",
  wynwood: "Miami",
  "south beach": "Miami",
};

const OUT_CUES =
  /\b(dinner|drinks|date night|client|meeting|business lunch|client lunch|wedding|party|gala|theatre|theater|concert|interview)\b/;
const WEEKDAY_CUES = /\b(office|work|weekday|commute)\b/;
const WEEKEND_CUES = /\b(weekend|brunch|errands|saturday|sunday)\b/;
const COMFY_CUES = /\b(home|couch|lazy|comfy)\b/;
const TRAVEL_CUES = /\b(trip|travel|flight)\b/;

const FORMAL_CUES = /\b(wedding|gala|black tie|formal)\b/;
const SMART_CUES = /\b(client|interview|business|office)\b/;
const DRESSY_CUES = /\b(dinner|date night|date)\b/;
const CASUAL_CUES = /\b(brunch|errands|casual|weekend)\b/;

const RAIN_CUES = /\b(rain|rainy|showers|storm)\b/;
const WIND_CUES = /\b(windy|wind)\b/;
const OUTDOOR_CUES = /\b(outdoor|outside)\b/;
const INDOOR_CUES = /\b(indoor|inside)\b/;

const TEMP_RE = /(-?\d{1,3})\s*(?:°\s*([fc])?|(?:deg(?:rees?)?)\b\s*([fc])?|([fc])\b)/gi;

function emptyParsed(text: string, today: string): ParsedOccasion {
  return {
    text,
    occasion: defaultOccasion(today),
    dress: null,
    setting: null,
    tempF: null,
    rain: null,
    windy: null,
    city: null,
    date: null,
    month: null,
    rangeDays: null,
    matched: false,
  };
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function dim(y: number, m: number): number {
  if (m === 2) return isLeap(y) ? 29 : 28;
  if (m === 4 || m === 6 || m === 9 || m === 11) return 30;
  return 31;
}

function parseIso(iso: string): { y: number; m: number; d: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  if (!y || m < 1 || m > 12 || d < 1 || d > dim(y, m)) return null;
  return { y, m, d };
}

function formatIso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDaysIso(iso: string, n: number): string {
  const p = parseIso(iso);
  if (!p) return iso;
  let { y, m, d } = p;
  d += n;
  while (d > dim(y, m)) {
    d -= dim(y, m);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  while (d < 1) {
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    d += dim(y, m);
  }
  return formatIso(y, m, d);
}

function daysFromEpoch(iso: string): number {
  const p = parseIso(iso);
  if (!p) return 0;
  let days = 0;
  for (let y = 1970; y < p.y; y += 1) days += isLeap(y) ? 366 : 365;
  for (let m = 1; m < p.m; m += 1) days += dim(p.y, m);
  return days + p.d - 1;
}

/** 0 Sunday … 6 Saturday, UTC calendar like trip-plan weekdayUtc. */
export function weekdayIso(iso: string): number {
  return (daysFromEpoch(iso) + 4) % 7;
}

export function defaultOccasion(iso: string): Occasion {
  const wd = weekdayIso(iso);
  return wd === 0 || wd === 6 ? "weekend" : "weekday";
}

function nextWeekday(today: string, target: number): string {
  const wd = weekdayIso(today);
  let delta = (target - wd + 7) % 7;
  if (delta === 0) delta = 7;
  return addDaysIso(today, delta);
}

function comingSaturday(today: string): string {
  const wd = weekdayIso(today);
  if (wd === 6) return today;
  if (wd === 0) return addDaysIso(today, -1);
  return addDaysIso(today, 6 - wd);
}

function nextMonthDate(today: string, month: number): string {
  const p = parseIso(today);
  if (!p) return today;
  const year = month > p.m || (month === p.m && p.d <= 15) ? p.y : p.y + 1;
  const day = Math.min(15, dim(year, month));
  return formatIso(year, month, day);
}

function titleCity(raw: string): string {
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function readTemp(text: string): number | null {
  TEMP_RE.lastIndex = 0;
  let hit: RegExpExecArray | null;
  while ((hit = TEMP_RE.exec(text))) {
    const unit = hit[2] ?? hit[3] ?? hit[4];
    const n = Number(hit[1]);
    if (!Number.isFinite(n)) continue;
    const celsius = (unit ?? "").toLowerCase() === "c";
    const f = celsius ? Math.round((n * 9) / 5 + 32) : Math.round(n);
    return Math.max(-40, Math.min(120, f));
  }
  return null;
}

function readCity(lower: string): string | null {
  const m = lower.match(/\b(?:in|to)\s+([a-z][a-z.'-]*(?:\s+[a-z][a-z.']*){0,2})/);
  if (!m?.[1]) return null;
  const words: string[] = [];
  for (const raw of m[1].split(/\s+/)) {
    const w = raw.replace(/[^a-z']/g, "");
    if (!w) break;
    if (MONTHS[w] || WEEKDAYS[w] || WEATHER_WORDS.has(w) || DATE_STOP.has(w) || CITY_STOP.has(w)) {
      if (!words.length) return null;
      break;
    }
    words.push(w);
    if (words.length === 3) break;
  }
  if (!words.length) return null;
  const joined = words.join(" ");
  const mapped = NEIGHBOURHOOD[joined] ?? NEIGHBOURHOOD[words[0] ?? ""];
  if (mapped) return mapped;
  return titleCity(joined);
}

function readMonth(lower: string): number | null {
  const inMonth = lower.match(/\bin\s+([a-z]+)\b/);
  if (inMonth?.[1] && MONTHS[inMonth[1]]) return MONTHS[inMonth[1]] ?? null;
  if (/\b(?:in|on|early|late|mid)\s+may\b/.test(lower) || /\bmay\s+\d{1,2}\b/.test(lower)) return 5;
  for (const [name, num] of Object.entries(MONTHS)) {
    if (name === "may" || name.length < 3) continue;
    if (new RegExp(`\\b${name}\\b`).test(lower) && !WEEKDAYS[name]) return num;
  }
  return null;
}

const MONTH_AFTER =
  "january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec";

/** "sat"/"sun" are weekdays only after on/next/this or before a day number or month. */
function shortWeekendAllowed(name: string, lower: string): boolean {
  if (name !== "sat" && name !== "sun") return true;
  if (new RegExp(`\\b(?:on|next|this)\\s+${name}\\b`).test(lower)) return true;
  if (new RegExp(`\\b${name}\\s+\\d{1,2}\\b`).test(lower)) return true;
  if (new RegExp(`\\b${name}\\s+(?:${MONTH_AFTER})\\b`).test(lower)) return true;
  return false;
}

function readDate(lower: string, today: string): { date: string | null; rangeDays: number | null } {
  if (/\btomorrow\b/.test(lower)) return { date: addDaysIso(today, 1), rangeDays: null };
  if (/\bthis weekend\b/.test(lower) || /\bweekend\b/.test(lower)) {
    return { date: comingSaturday(today), rangeDays: 2 };
  }
  for (const [name, wd] of Object.entries(WEEKDAYS)) {
    if (name.length < 3) continue;
    if (!shortWeekendAllowed(name, lower)) continue;
    if (new RegExp(`\\b${name}\\b`).test(lower)) return { date: nextWeekday(today, wd), rangeDays: null };
  }
  const iso = lower.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso?.[1] && parseIso(iso[1])) return { date: iso[1], rangeDays: null };
  const slash = lower.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slash) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    const p = parseIso(today);
    if (p && month >= 1 && month <= 12 && day >= 1 && day <= dim(p.y, month)) {
      let year = slash[3] ? Number(slash[3].length === 2 ? `20${slash[3]}` : slash[3]) : p.y;
      let date = formatIso(year, month, day);
      if (!slash[3] && date < today) {
        year += 1;
        date = formatIso(year, month, Math.min(day, dim(year, month)));
      }
      if (parseIso(date)) return { date, rangeDays: null };
    }
  }
  const named = lower.match(
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})\b/,
  );
  if (named?.[1] && named[2]) {
    const month = MONTHS[named[1]];
    const day = Number(named[2]);
    const p = parseIso(today);
    if (month && p && day >= 1 && day <= dim(p.y, month)) {
      let year = p.y;
      let date = formatIso(year, month, day);
      if (date < today) {
        year += 1;
        date = formatIso(year, month, Math.min(day, dim(year, month)));
      }
      return { date, rangeDays: null };
    }
  }
  return { date: null, rangeDays: null };
}

function readOccasion(lower: string): Occasion | null {
  if (OUT_CUES.test(lower)) return "out";
  if (TRAVEL_CUES.test(lower) && !/\bweekend\b/.test(lower)) return "travel";
  if (/\b(office|work)\b/.test(lower) && WEEKDAY_CUES.test(lower)) return "weekday";
  if (COMFY_CUES.test(lower)) return "comfy";
  if (WEEKEND_CUES.test(lower)) return "weekend";
  if (WEEKDAY_CUES.test(lower)) return "weekday";
  return null;
}

function readDress(lower: string): ParsedOccasion["dress"] {
  if (FORMAL_CUES.test(lower)) return "formal";
  if (SMART_CUES.test(lower)) return "smart";
  if (/\bcasual dinner\b/.test(lower)) return "casual";
  if (DRESSY_CUES.test(lower)) return "dressy";
  if (CASUAL_CUES.test(lower)) return "casual";
  return null;
}

function asText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, TEXT_MAX);
}

/**
 * Parse a plain-English occasion. Never throws. Dates resolve against `today`.
 */
export function parseOccasionText(text: string, today: string): ParsedOccasion {
  try {
    const trimmed = asText(text);
    const day = parseIso(today) ? today : "2026-01-01";
    if (!trimmed) return emptyParsed("", day);
    const lower = trimmed.toLowerCase();
    const cue = readOccasion(lower);
    const dress = readDress(lower);
    const { date, rangeDays } = readDate(lower, day);
    const month = date ? null : readMonth(lower);
    const occasion = cue ?? defaultOccasion(date ?? day);
    const setting = OUTDOOR_CUES.test(lower) ? "outdoor" : INDOOR_CUES.test(lower) ? "indoor" : null;
    return {
      text: trimmed,
      occasion,
      dress,
      setting,
      tempF: readTemp(trimmed),
      rain: RAIN_CUES.test(lower) ? true : null,
      windy: WIND_CUES.test(lower) ? true : null,
      city: readCity(lower),
      date,
      month,
      rangeDays,
      matched: Boolean(cue || dress),
    };
  } catch {
    return emptyParsed("", typeof today === "string" && parseIso(today) ? today : "2026-01-01");
  }
}

/** Date the weather lookup should use. */
export function occasionLookupDate(parsed: ParsedOccasion, today: string): string {
  if (parsed.date) return parsed.date;
  if (parsed.month) return nextMonthDate(today, parsed.month);
  return today;
}
