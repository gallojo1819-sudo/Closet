import { describe, expect, it } from "vitest";
import { parseOccasionText } from "./occasion-parse.ts";
import { resolveOccasionWeather } from "./occasion-weather.ts";
import type { DayWeatherLookup } from "./occasion-weather.ts";
import type { WeatherSnap } from "../types.ts";

const TODAY = "2026-12-23";

const forecastSnap: WeatherSnap = {
  f: 76,
  label: "Clear",
  code: 0,
  measured: true,
  highF: 76,
  wet: false,
  windy: false,
};

describe("resolveOccasionWeather", () => {
  it("lets a typed temperature win with zero lookups", async () => {
    let calls = 0;
    const lookup: DayWeatherLookup = async () => {
      calls += 1;
      return { ok: false, reason: "unavailable" };
    };
    const parsed = parseOccasionText("dinner in Soho, 48°", TODAY);
    const resolved = await resolveOccasionWeather(parsed, {
      homeCity: null,
      today: TODAY,
      lookup,
    });
    expect(calls).toBe(0);
    expect(resolved.source).toBe("manual");
    expect(resolved.weather.highF ?? resolved.weather.f).toBe(48);
    expect(resolved.place).toBe("New York");
  });

  it("uses the forecast when city and date are known", async () => {
    const lookup: DayWeatherLookup = async (input) => {
      expect(input.city).toBe("Miami");
      expect(input.date).toBe("2026-12-26");
      return {
        ok: true,
        place: "Miami, United States",
        days: [{ date: input.date, source: "forecast", weather: forecastSnap, lowF: 68 }],
      };
    };
    const parsed = parseOccasionText("weekend in Miami", TODAY);
    const resolved = await resolveOccasionWeather(parsed, { homeCity: null, today: TODAY, lookup });
    expect(resolved.source).toBe("forecast");
    expect(resolved.weather.highF).toBe(76);
    expect(resolved.lowF).toBe(68);
  });

  it("falls back to a seasonal estimate beyond the forecast or on failure", async () => {
    const lookup: DayWeatherLookup = async () => ({ ok: false, reason: "unavailable" });
    const may = parseOccasionText("outdoor wedding in May", TODAY);
    const far = await resolveOccasionWeather(may, { homeCity: null, today: TODAY, lookup });
    expect(far.source).toBe("seasonal");
    expect(far.note).toBeNull();

    const miami = parseOccasionText("weekend in Miami", TODAY);
    const fail = await resolveOccasionWeather(miami, { homeCity: null, today: TODAY, lookup });
    expect(fail.source).toBe("seasonal");
    expect(fail.note).toBe("Forecast unavailable. Using a seasonal estimate.");

    const miss: DayWeatherLookup = async () => ({ ok: false, reason: "city-not-found" });
    const missing = await resolveOccasionWeather(miami, { homeCity: null, today: TODAY, lookup: miss });
    expect(missing.note).toBe("City not found. Using a seasonal estimate.");
  });

  it("applies rain and wind words from the text", async () => {
    const lookup: DayWeatherLookup = async () => ({
      ok: true,
      place: "New York",
      days: [{ date: "2026-12-25", source: "forecast", weather: { ...forecastSnap, wet: false, windy: false } }],
    });
    const parsed = parseOccasionText("rainy windy Friday", TODAY);
    const resolved = await resolveOccasionWeather(parsed, { homeCity: null, today: TODAY, lookup });
    expect(resolved.weather.wet).toBe(true);
    expect(resolved.weather.windy).toBe(true);
  });
});
