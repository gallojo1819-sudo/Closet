/**
 * Destination forecast for a trip. Pure fetch + parse: no React, no store, no API key.
 * Geocode and daily weather come from Open-Meteo. Each forecast day is converted with
 * readingToSnap so wet and windy use the same thresholds as Today. Days the service
 * does not cover come back as source "seasonal" for the client to fill.
 */
import type { WeatherSnap } from "../types.ts";
import { readingToSnap } from "../weather-core.ts";

export const TRIP_FORECAST_TIMEOUT_MS = 5000;
export const TRIP_CITY_MAX = 80;
export const TRIP_DAYS_MIN = 2;
export const TRIP_DAYS_MAX = 7;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type TripForecastInput = {
  city: string;
  startDate: string;
  days: number;
};

export type TripDayWeather = {
  date: string;
  source: "forecast" | "seasonal";
  weather?: WeatherSnap;
};

export type TripForecastOk = {
  ok: true;
  place: string;
  days: TripDayWeather[];
};

export type TripForecastErr = {
  ok: false;
  reason: "city-not-found" | "unavailable" | "invalid";
};

export type TripForecastResult = TripForecastOk | TripForecastErr;

export type FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export function isTripDate(raw: string): boolean {
  if (!DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addTripDays(start: string, n: number): string {
  const [y, m, d] = start.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + n));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function tripDateList(startDate: string, days: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i += 1) out.push(addTripDays(startDate, i));
  return out;
}

/** Server and client share this check. City is trimmed; days must be 2–7. */
export function validateTripForecastInput(raw: unknown): TripForecastInput | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { city?: unknown; startDate?: unknown; days?: unknown };
  if (typeof row.city !== "string") return null;
  const city = row.city.trim();
  if (city.length < 1 || city.length > TRIP_CITY_MAX) return null;
  if (typeof row.startDate !== "string" || !isTripDate(row.startDate)) return null;
  const days = typeof row.days === "number" ? row.days : Number(row.days);
  if (!Number.isInteger(days) || days < TRIP_DAYS_MIN || days > TRIP_DAYS_MAX) return null;
  return { city, startDate: row.startDate, days };
}

export function geocodeUrl(city: string): string {
  const q = new URLSearchParams({ name: city, count: "1", language: "en", format: "json" });
  return `https://geocoding-api.open-meteo.com/v1/search?${q.toString()}`;
}

export function forecastUrl(lat: number, lon: number, startDate: string, days: number): string {
  const end = addTripDays(startDate, days - 1);
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: "temperature_2m_max,weather_code,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timezone: "auto",
    start_date: startDate,
    end_date: end,
  });
  return `https://api.open-meteo.com/v1/forecast?${q.toString()}`;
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

function dayFromDaily(daily: DailyBlock, date: string): TripDayWeather {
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
  return { date, source: "forecast", weather: snap };
}

/**
 * Geocode the city, then read the daily forecast. Never throws.
 * Invalid input → invalid. No geocode hit → city-not-found.
 * Network, timeout, HTTP or parse failure → unavailable.
 */
export async function loadTripForecast(
  raw: unknown,
  fetchFn: FetchLike = fetch,
): Promise<TripForecastResult> {
  const input = validateTripForecastInput(raw);
  if (!input) return { ok: false, reason: "invalid" };
  try {
    const geoJson = await readJson(fetchFn, geocodeUrl(input.city));
    if (geoJson === null) return { ok: false, reason: "unavailable" };
    const geo = parseGeo(geoJson);
    if (geo === "miss") return { ok: false, reason: "city-not-found" };
    if (geo === "bad") return { ok: false, reason: "unavailable" };
    const forecastJson = await readJson(fetchFn, forecastUrl(geo.latitude, geo.longitude, input.startDate, input.days));
    if (forecastJson === null) return { ok: false, reason: "unavailable" };
    const daily = parseDaily(forecastJson);
    if (!daily) return { ok: false, reason: "unavailable" };
    const dates = tripDateList(input.startDate, input.days);
    const days = dates.map((date) => dayFromDaily(daily, date));
    const place = geo.country ? `${geo.name}, ${geo.country}` : geo.name;
    return { ok: true, place, days };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
