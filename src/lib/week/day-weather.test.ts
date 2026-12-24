import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { forecastUrl } from "../trip/trip-forecast.ts";
import {
  loadDayWeather,
  loadWeekForecast,
  validateDayWeatherInput,
  validateWeekWeatherInput,
  weekForecastUrl,
} from "./day-weather.ts";
import type { FetchLike } from "../trip/trip-forecast.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const GEO_HIT = {
  results: [{ name: "Miami", country: "United States", latitude: 25.76, longitude: -80.19 }],
};

function forecastBody(
  dates: string[],
  highs: number[],
  lows: number[],
  codes: number[],
  precip: number[],
  wind: number[],
  gust: number[],
) {
  return {
    daily: {
      time: dates,
      temperature_2m_max: highs,
      temperature_2m_min: lows,
      weather_code: codes,
      precipitation_probability_max: precip,
      wind_speed_10m_max: wind,
      wind_gusts_10m_max: gust,
    },
  };
}

describe("day and week weather input", () => {
  it("accepts a single day and week lengths of 5 or 7 only", () => {
    expect(validateDayWeatherInput({ city: "  Miami  ", date: "2026-12-26" })).toEqual({
      city: "Miami",
      date: "2026-12-26",
    });
    expect(validateDayWeatherInput({ city: "", date: "2026-12-26" })).toBeNull();
    expect(validateWeekWeatherInput({ city: "Miami", startDate: "2026-12-26", days: 5 })?.days).toBe(5);
    expect(validateWeekWeatherInput({ city: "Miami", startDate: "2026-12-26", days: 7 })?.days).toBe(7);
    expect(validateWeekWeatherInput({ city: "Miami", startDate: "2026-12-26", days: 1 })).toBeNull();
    expect(validateWeekWeatherInput({ city: "Miami", startDate: "2026-12-26", days: 6 })).toBeNull();
  });

  it("adds the daily low to the week URL and leaves the pack URL unchanged", () => {
    const pack = forecastUrl(25.76, -80.19, "2026-12-26", 2);
    expect(pack).toContain("temperature_2m_max");
    expect(pack).not.toContain("temperature_2m_min");
    const week = weekForecastUrl(25.76, -80.19, "2026-12-26", 1);
    expect(week).toContain("temperature_2m_min");
    expect(week).toContain("start_date=2026-12-26");
    expect(week).toContain("end_date=2026-12-26");
    const replaced = pack.replace(
      "temperature_2m_max%2Cweather_code%2Cprecipitation_probability_max%2Cwind_speed_10m_max%2Cwind_gusts_10m_max",
      "temperature_2m_max%2Ctemperature_2m_min%2Cweather_code%2Cprecipitation_probability_max%2Cwind_speed_10m_max%2Cwind_gusts_10m_max",
    );
    expect(weekForecastUrl(25.76, -80.19, "2026-12-26", 2)).toBe(replaced);
    const src = readFileSync(new URL("../trip/trip-forecast.ts", import.meta.url), "utf8");
    expect(src).toContain(
      'daily: "temperature_2m_max,weather_code,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max"',
    );
    expect(src).not.toContain("temperature_2m_min");
  });
});

describe("day and week weather fetch", () => {
  it("parses one day with lowF and uses start_date = end_date", async () => {
    const urls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      urls.push(url);
      if (url.includes("geocoding-api")) return jsonResponse(GEO_HIT);
      return jsonResponse(forecastBody(["2026-12-26"], [78.4], [68.2], [1], [10], [8], [10]));
    };
    const result = await loadDayWeather({ city: "Miami", date: "2026-12-26" }, fetchFn);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.days).toHaveLength(1);
    expect(result.days[0]?.source).toBe("forecast");
    expect(result.days[0]?.weather?.highF).toBe(78);
    expect(result.days[0]?.lowF).toBe(68);
    expect(urls.some((u) => u.includes("start_date=2026-12-26") && u.includes("end_date=2026-12-26"))).toBe(true);
  });

  it("loads a five-day week with lows", async () => {
    const dates = ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"];
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("geocoding-api")) return jsonResponse(GEO_HIT);
      return jsonResponse(
        forecastBody(dates, [70, 71, 72, 73, 74], [60, 61, 62, 63, 64], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [5, 5, 5, 5, 5], [8, 8, 8, 8, 8]),
      );
    };
    const result = await loadWeekForecast({ city: "Miami", startDate: "2026-12-26", days: 5 }, fetchFn);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.days).toHaveLength(5);
    expect(result.days[0]?.lowF).toBe(60);
    expect(result.days[4]?.lowF).toBe(64);
  });

  it("marks uncovered dates seasonal and maps lookup failures", async () => {
    const seasonal: FetchLike = async (url) => {
      if (url.includes("geocoding-api")) return jsonResponse(GEO_HIT);
      return jsonResponse(forecastBody(["2026-12-26"], [70], [60], [0], [0], [5], [8]));
    };
    const miss = await loadDayWeather({ city: "Miami", date: "2027-05-15" }, seasonal);
    expect(miss.ok).toBe(true);
    if (miss.ok) expect(miss.days[0]?.source).toBe("seasonal");

    const noCity: FetchLike = async (url) => {
      if (url.includes("geocoding-api")) return jsonResponse({ results: [] });
      throw new Error("forecast should not run");
    };
    expect(await loadDayWeather({ city: "Nowhereville", date: "2026-12-26" }, noCity)).toEqual({
      ok: false,
      reason: "city-not-found",
    });

    const down: FetchLike = async () => jsonResponse({ error: true }, 500);
    expect(await loadDayWeather({ city: "Miami", date: "2026-12-26" }, down)).toEqual({
      ok: false,
      reason: "unavailable",
    });

    expect(await loadDayWeather({ city: "", date: "2026-12-26" })).toEqual({ ok: false, reason: "invalid" });
    expect(await loadWeekForecast({ city: "Miami", startDate: "2026-12-26", days: 3 })).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("never throws", async () => {
    const boom: FetchLike = async () => {
      throw new Error("offline");
    };
    await expect(loadDayWeather({ city: "Miami", date: "2026-12-26" }, boom)).resolves.toEqual({
      ok: false,
      reason: "unavailable",
    });
    await expect(loadDayWeather(null, boom)).resolves.toEqual({ ok: false, reason: "invalid" });
  });
});
