/**
 * Client-callable day and week weather. Same 30-minute cache as the trip forecast.
 * No auth middleware: Open-Meteo needs no key. No AI.
 */
import { createServerFn } from "@tanstack/react-start";
import {
  loadDayWeather,
  loadWeekForecast,
  validateDayWeatherInput,
  validateWeekWeatherInput,
  type DayWeatherInput,
  type DayWeatherResult,
  type WeekWeatherInput,
} from "./day-weather.ts";

const CACHE_MS = 30 * 60 * 1000;
const dayCache = new Map<string, { at: number; result: DayWeatherResult }>();
const weekCache = new Map<string, { at: number; result: DayWeatherResult }>();

function dayKey(input: DayWeatherInput): string {
  return `${input.city.toLowerCase()}|${input.date}`;
}

function weekKey(input: WeekWeatherInput): string {
  return `${input.city.toLowerCase()}|${input.startDate}|${input.days}`;
}

export const getDayWeather = createServerFn({ method: "POST" })
  .validator((input: DayWeatherInput) => input)
  .handler(async ({ data }): Promise<DayWeatherResult> => {
    const input = validateDayWeatherInput(data);
    if (!input) return { ok: false, reason: "invalid" };
    const key = dayKey(input);
    const hit = dayCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
    const result = await loadDayWeather(input);
    if (result.ok) dayCache.set(key, { at: Date.now(), result });
    return result;
  });

export const getWeekForecast = createServerFn({ method: "POST" })
  .validator((input: WeekWeatherInput) => input)
  .handler(async ({ data }): Promise<DayWeatherResult> => {
    const input = validateWeekWeatherInput(data);
    if (!input) return { ok: false, reason: "invalid" };
    const key = weekKey(input);
    const hit = weekCache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
    const result = await loadWeekForecast(input);
    if (result.ok) weekCache.set(key, { at: Date.now(), result });
    return result;
  });
