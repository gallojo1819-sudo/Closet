/**
 * Client-callable trip forecast. createServerFn lives here so the Pack page can
 * import it; files named *.server.* are blocked from the client bundle.
 * Cache matches getNycWeather: 30 minutes per city|start|days.
 */
import { createServerFn } from "@tanstack/react-start";
import {
  loadTripForecast,
  validateTripForecastInput,
  type TripForecastInput,
  type TripForecastResult,
} from "./trip-forecast.ts";

const CACHE_MS = 30 * 60 * 1000;
const cached = new Map<string, { at: number; result: TripForecastResult }>();

function cacheKey(input: TripForecastInput): string {
  return `${input.city.toLowerCase()}|${input.startDate}|${input.days}`;
}

export const getTripForecast = createServerFn({ method: "POST" })
  .validator((input: TripForecastInput) => input)
  .handler(async ({ data }): Promise<TripForecastResult> => {
    const input = validateTripForecastInput(data);
    if (!input) return { ok: false, reason: "invalid" };
    const key = cacheKey(input);
    const hit = cached.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
    const result = await loadTripForecast(input);
    if (result.ok) cached.set(key, { at: Date.now(), result });
    return result;
  });
