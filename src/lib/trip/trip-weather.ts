/**
 * Seasonal and manual weather for a trip day. Uses readingToSnap so wet and
 * windy follow the same thresholds as Today. No fetch.
 */
import { dailyPickWeather } from "../daily-pick.ts";
import { seasonFromWeather, weatherForSeason } from "../season.ts";
import type { WeatherSnap } from "../types.ts";
import { readingToSnap } from "../weather-core.ts";

export function dateFromIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1, 12, 0, 0);
}

/** Seasonal estimate for a trip date: month → season → weatherForSeason. */
export function seasonalSnap(date: string): WeatherSnap {
  const season = seasonFromWeather(undefined, dateFromIso(date));
  const bucket = weatherForSeason(season);
  const snap = readingToSnap(bucket.f, bucket.code, { highF: bucket.f });
  if (snap) return snap;
  return dailyPickWeather(season);
}

/**
 * Manual High °F / Rain / Windy. precipPct 100 or 0 and wind 20 or 0 so the
 * existing wet (50%) and windy (15 mph) gates fire.
 */
export function manualSnap(highF: number, rain: boolean, windy: boolean): WeatherSnap | null {
  return readingToSnap(highF, null, {
    highF,
    precipPct: rain ? 100 : 0,
    windMaxMph: windy ? 20 : 0,
  });
}

export function weatherLine(snap: WeatherSnap, source?: "forecast" | "manual" | "seasonal"): string {
  const deg = typeof snap.highF === "number" ? snap.highF : snap.f;
  const bits = [`${Math.round(deg)}°F`];
  if (snap.wet) bits.push("Rain");
  if (snap.windy) bits.push("Wind");
  if (source === "seasonal") bits.push("Seasonal estimate");
  return bits.join(" · ");
}
