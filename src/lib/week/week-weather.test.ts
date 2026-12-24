import { describe, expect, it } from "vitest";
import { seasonalSnap } from "../trip/trip-weather.ts";
import { WEEK_CITY_MISS, WEEK_FORECAST_FAIL } from "./copy.ts";
import { fillWeekWeather, weekWeatherLine } from "./week-weather.ts";

describe("fillWeekWeather", () => {
  it("uses seasonal estimates and Pack's note when the lookup fails", () => {
    const filled = fillWeekWeather("2026-12-28", 5, "New York", { ok: false, reason: "unavailable" });
    expect(filled.needManual).toBe(true);
    expect(filled.note).toBe(WEEK_FORECAST_FAIL);
    expect(filled.days).toHaveLength(5);
    for (const day of filled.days) {
      expect(day.weatherSource).toBe("seasonal");
      expect(day.weather).toEqual(seasonalSnap(day.date));
      expect(weekWeatherLine(day.weather, day.weatherSource, day.lowF)).toContain("Seasonal estimate");
    }
  });

  it("uses the city-miss note when the city is unknown", () => {
    const filled = fillWeekWeather("2026-12-28", 5, "Nowhereville", { ok: false, reason: "city-not-found" });
    expect(filled.note).toBe(WEEK_CITY_MISS);
    expect(filled.days.every((day) => day.weatherSource === "seasonal")).toBe(true);
  });

  it("keeps forecast highs and lows, and marks uncovered days seasonal", () => {
    const filled = fillWeekWeather("2026-12-28", 5, "New York", {
      ok: true,
      place: "New York",
      days: [
        {
          date: "2026-12-28",
          source: "forecast",
          weather: { f: 47, label: "Clear", code: 0, highF: 47 },
          lowF: 36,
        },
        { date: "2026-12-29", source: "seasonal" },
      ],
    });
    expect(filled.needManual).toBe(false);
    expect(filled.days[0]?.weatherSource).toBe("forecast");
    expect(filled.days[0]?.lowF).toBe(36);
    expect(weekWeatherLine(filled.days[0]!.weather, "forecast", 36)).toBe("High 47° · Low 36°");
    expect(filled.days[1]?.weatherSource).toBe("seasonal");
  });
});
