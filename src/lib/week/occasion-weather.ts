/**
 * Resolve weather for a parsed occasion. A typed temperature always wins and
 * makes no lookup. Pure aside from the injected lookup.
 */
import { manualSnap, seasonalSnap } from "../trip/trip-weather.ts";
import type { WeatherSnap } from "../types.ts";
import { WEEK_CITY_MISS, WEEK_FORECAST_FAIL } from "./copy.ts";
import type { DayWeatherResult } from "./day-weather.ts";
import { addDaysIso, occasionLookupDate, type ParsedOccasion } from "./occasion-parse.ts";

export type OccasionWeather = {
  weather: WeatherSnap;
  source: "manual" | "forecast" | "seasonal";
  lowF?: number;
  place: string | null;
  note: string | null;
};

export type DayWeatherLookup = (input: { city: string; date: string }) => Promise<DayWeatherResult>;

const FORECAST_AHEAD = 15;
const DEFAULT_CITY = "New York";

function overlayText(snap: WeatherSnap, parsed: ParsedOccasion): WeatherSnap {
  const next = { ...snap };
  if (parsed.rain === true) next.wet = true;
  if (parsed.windy === true) next.windy = true;
  return next;
}

function inForecast(date: string, today: string): boolean {
  if (date < today) return false;
  return date <= addDaysIso(today, FORECAST_AHEAD);
}

function cityOf(parsed: ParsedOccasion, homeCity: string | null): string {
  const home = (homeCity ?? "").trim();
  return parsed.city || home || DEFAULT_CITY;
}

function seasonalFor(date: string, parsed: ParsedOccasion): WeatherSnap {
  return overlayText(seasonalSnap(date), parsed);
}

export async function resolveOccasionWeather(
  parsed: ParsedOccasion,
  opts: {
    homeCity: string | null;
    today: string;
    todayWeather?: WeatherSnap;
    lookup: DayWeatherLookup;
  },
): Promise<OccasionWeather> {
  const date = occasionLookupDate(parsed, opts.today);
  const city = cityOf(parsed, opts.homeCity);

  if (parsed.tempF !== null) {
    const snap = manualSnap(parsed.tempF, parsed.rain === true, parsed.windy === true);
    const weather = overlayText(snap ?? seasonalSnap(date), parsed);
    return { weather, source: "manual", place: parsed.city ?? city, note: null };
  }

  if (inForecast(date, opts.today)) {
    try {
      const result = await opts.lookup({ city, date });
      if (result.ok) {
        const row = result.days[0];
        if (row?.source === "forecast" && row.weather) {
          return {
            weather: overlayText(row.weather, parsed),
            source: "forecast",
            ...(typeof row.lowF === "number" ? { lowF: row.lowF } : {}),
            place: parsed.city ?? result.place,
            note: null,
          };
        }
        return {
          weather: seasonalFor(date, parsed),
          source: "seasonal",
          place: parsed.city ?? result.place,
          note: null,
        };
      }
      const note = result.reason === "city-not-found" ? WEEK_CITY_MISS : WEEK_FORECAST_FAIL;
      return { weather: seasonalFor(date, parsed), source: "seasonal", place: parsed.city ?? city, note };
    } catch {
      return {
        weather: seasonalFor(date, parsed),
        source: "seasonal",
        place: parsed.city ?? city,
        note: WEEK_FORECAST_FAIL,
      };
    }
  }

  if (parsed.date || parsed.month) {
    return { weather: seasonalFor(date, parsed), source: "seasonal", place: parsed.city ?? city, note: null };
  }

  if (date === opts.today && opts.todayWeather) {
    return {
      weather: overlayText(opts.todayWeather, parsed),
      source: opts.todayWeather.measured ? "forecast" : "seasonal",
      place: parsed.city ?? city,
      note: null,
    };
  }

  return { weather: seasonalFor(opts.today, parsed), source: "seasonal", place: parsed.city ?? city, note: null };
}
