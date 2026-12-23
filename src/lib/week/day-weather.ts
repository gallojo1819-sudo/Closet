/**
 * Single-day and week weather from Open-Meteo. Imports the trip forecast helpers
 * and does not edit them. Pure fetch + parse: no React, no store, no API key.
 */
import type { WeatherSnap } from "../types.ts";
import { readingToSnap } from "../weather-core.ts";
import {
  forecastUrl,
  geocodeUrl,
  isTripDate,
  TRIP_CITY_MAX,
  TRIP_FORECAST_TIMEOUT_MS,
  tripDateList,
  type FetchLike,
} from "../trip/trip-forecast.ts";

export type DayWeatherInput = { city: string; date: string };
export type WeekWeatherInput = { city: string; startDate: string; days: 5 | 7 };

export type DayWeatherRow = {
  date: string;
  source: "forecast" | "seasonal";
  weather?: WeatherSnap;
  lowF?: number;
};

export type DayWeatherOk = {
  ok: true;
  place: string;
  days: DayWeatherRow[];
};

export type DayWeatherErr = {
  ok: false;
  reason: "city-not-found" | "unavailable" | "invalid";
};

export type DayWeatherResult = DayWeatherOk | DayWeatherErr;

export function validateDayWeatherInput(raw: unknown): DayWeatherInput | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { city?: unknown; date?: unknown };
  if (typeof row.city !== "string") return null;
  const city = row.city.trim();
  if (city.length < 1 || city.length > TRIP_CITY_MAX) return null;
  if (typeof row.date !== "string" || !isTripDate(row.date)) return null;
  return { city, date: row.date };
}

export function validateWeekWeatherInput(raw: unknown): WeekWeatherInput | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { city?: unknown; startDate?: unknown; days?: unknown };
  if (typeof row.city !== "string") return null;
  const city = row.city.trim();
  if (city.length < 1 || city.length > TRIP_CITY_MAX) return null;
  if (typeof row.startDate !== "string" || !isTripDate(row.startDate)) return null;
  const days = typeof row.days === "number" ? row.days : Number(row.days);
  if (days !== 5 && days !== 7) return null;
  return { city, startDate: row.startDate, days };
}

/** Same query as the trip forecast, plus the daily low. Pack's URL stays untouched. */
export function weekForecastUrl(lat: number, lon: number, startDate: string, days: number): string {
  const base = forecastUrl(lat, lon, startDate, days);
  return base.replace(
    "temperature_2m_max%2Cweather_code%2Cprecipitation_probability_max%2Cwind_speed_10m_max%2Cwind_gusts_10m_max",
    "temperature_2m_max%2Ctemperature_2m_min%2Cweather_code%2Cprecipitation_probability_max%2Cwind_speed_10m_max%2Cwind_gusts_10m_max",
  );
}

function timeoutSignal(): AbortSignal {
  return AbortSignal.timeout(TRIP_FORECAST_TIMEOUT_MS);
}

async function readJson(fetchFn: FetchLike, url: string): Promise<unknown | null> {
  try {
    const res = await fetchFn(url, { signal: timeoutSignal() });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

type GeoHit = { latitude: number; longitude: number; name: string; country: string };

function parseGeo(json: unknown): GeoHit | "miss" | "bad" {
  if (!json || typeof json !== "object") return "bad";
  const results = (json as { results?: unknown }).results;
  if (results === undefined) return "miss";
  if (!Array.isArray(results) || results.length === 0) return "miss";
  const hit = results[0] as {
    latitude?: unknown;
    longitude?: unknown;
    name?: unknown;
    country?: unknown;
  };
  if (typeof hit.latitude !== "number" || !Number.isFinite(hit.latitude)) return "bad";
  if (typeof hit.longitude !== "number" || !Number.isFinite(hit.longitude)) return "bad";
  const name = typeof hit.name === "string" && hit.name.trim() ? hit.name.trim() : "";
  const country = typeof hit.country === "string" && hit.country.trim() ? hit.country.trim() : "";
  if (!name) return "bad";
  return { latitude: hit.latitude, longitude: hit.longitude, name, country };
}

type DailyBlock = {
  time?: unknown;
  temperature_2m_max?: unknown;
  temperature_2m_min?: unknown;
  weather_code?: unknown;
  precipitation_probability_max?: unknown;
  wind_speed_10m_max?: unknown;
  wind_gusts_10m_max?: unknown;
};

function numAt(arr: unknown, i: number): number | undefined {
  if (!Array.isArray(arr)) return undefined;
  const n = arr[i];
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function parseDaily(json: unknown): DailyBlock | null {
  if (!json || typeof json !== "object") return null;
  const daily = (json as { daily?: unknown }).daily;
  if (!daily || typeof daily !== "object") return null;
  return daily as DailyBlock;
}

function dayFromDaily(daily: DailyBlock, date: string): DayWeatherRow {
  const times = Array.isArray(daily.time) ? daily.time : [];
  const i = times.findIndex((t) => t === date);
  if (i < 0) return { date, source: "seasonal" };
  const high = numAt(daily.temperature_2m_max, i);
  const code = numAt(daily.weather_code, i);
  const snap = readingToSnap(high, code ?? null, {
    highF: high,
    precipPct: numAt(daily.precipitation_probability_max, i),
    windMaxMph: numAt(daily.wind_speed_10m_max, i),
    gustMaxMph: numAt(daily.wind_gusts_10m_max, i),
  });
  if (!snap) return { date, source: "seasonal" };
  const low = numAt(daily.temperature_2m_min, i);
  return {
    date,
    source: "forecast",
    weather: snap,
    ...(low !== undefined ? { lowF: Math.round(low) } : {}),
  };
}

async function loadDays(
  city: string,
  startDate: string,
  days: number,
  fetchFn: FetchLike,
): Promise<DayWeatherResult> {
  try {
    const geoJson = await readJson(fetchFn, geocodeUrl(city));
    if (geoJson === null) return { ok: false, reason: "unavailable" };
    const geo = parseGeo(geoJson);
    if (geo === "miss") return { ok: false, reason: "city-not-found" };
    if (geo === "bad") return { ok: false, reason: "unavailable" };
    const forecastJson = await readJson(fetchFn, weekForecastUrl(geo.latitude, geo.longitude, startDate, days));
    if (forecastJson === null) return { ok: false, reason: "unavailable" };
    const daily = parseDaily(forecastJson);
    if (!daily) return { ok: false, reason: "unavailable" };
    const dates = tripDateList(startDate, days);
    const rows = dates.map((date) => dayFromDaily(daily, date));
    const place = geo.country ? `${geo.name}, ${geo.country}` : geo.name;
    return { ok: true, place, days: rows };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** One day. Never throws. */
export async function loadDayWeather(raw: unknown, fetchFn: FetchLike = fetch): Promise<DayWeatherResult> {
  const input = validateDayWeatherInput(raw);
  if (!input) return { ok: false, reason: "invalid" };
  return loadDays(input.city, input.date, 1, fetchFn);
}

/** Five or seven days, with daily lows. Never throws. */
export async function loadWeekForecast(raw: unknown, fetchFn: FetchLike = fetch): Promise<DayWeatherResult> {
  const input = validateWeekWeatherInput(raw);
  if (!input) return { ok: false, reason: "invalid" };
  return loadDays(input.city, input.startDate, input.days, fetchFn);
}
