/**
 * Fill a week's day weather from a forecast result. Pure aside from the
 * already-fetched rows. No React, no store.
 */
import { seasonalSnap } from "../trip/trip-weather.ts";
import type { WeatherSnap } from "../types.ts";
import { WEEK_CITY_MISS, WEEK_FORECAST_FAIL } from "./copy.ts";
import type { DayWeatherResult, DayWeatherRow } from "./day-weather.ts";
import { weekDates, type WeekLength } from "./week-dates.ts";

export type WeekWeatherSource = "forecast" | "manual" | "seasonal";

export type WeekDayWeather = {
  date: string;
  weather: WeatherSnap;
  lowF?: number;
  weatherSource: WeekWeatherSource;
};

export type ManualWeekRow = { highF: number; rain: boolean; windy: boolean };

export type FilledWeekWeather = {
  days: WeekDayWeather[];
  place: string;
  note: string | null;
  needManual: boolean;
};

export function defaultManuals(startDate: string, length: WeekLength): ManualWeekRow[] {
  return weekDates(startDate, length).map((date) => {
    const snap = seasonalSnap(date);
    return { highF: snap.highF ?? snap.f, rain: false, windy: false };
  });
}

function seasonalDay(date: string): WeekDayWeather {
  return { date, weather: seasonalSnap(date), weatherSource: "seasonal" };
}

function fromForecastRow(row: DayWeatherRow | undefined, date: string): WeekDayWeather {
  if (row?.source === "forecast" && row.weather) {
    return {
      date,
      weather: row.weather,
      weatherSource: "forecast",
      ...(typeof row.lowF === "number" ? { lowF: row.lowF } : {}),
    };
  }
  return seasonalDay(date);
}

export function fillWeekWeather(
  startDate: string,
  length: WeekLength,
  city: string,
  result: DayWeatherResult | null,
): FilledWeekWeather {
  const dates = weekDates(startDate, length);
  const fallbackCity = city.trim() || "New York";
  if (!result || !result.ok) {
    const note =
      result && !result.ok && result.reason === "city-not-found" ? WEEK_CITY_MISS : WEEK_FORECAST_FAIL;
    return {
      days: dates.map((date) => seasonalDay(date)),
      place: fallbackCity,
      note,
      needManual: true,
    };
  }
  const byDate = new Map(result.days.map((row) => [row.date, row]));
  return {
    days: dates.map((date) => fromForecastRow(byDate.get(date), date)),
    place: result.place,
    note: null,
    needManual: false,
  };
}

/** Day weather line: High, Low when known, Rain, Wind, Seasonal estimate. Never a rain percentage. */
export function weekWeatherLine(
  snap: WeatherSnap,
  source: WeekWeatherSource,
  lowF?: number,
): string {
  const deg = typeof snap.highF === "number" ? snap.highF : snap.f;
  const bits = [`High ${Math.round(deg)}°`];
  if (typeof lowF === "number" && Number.isFinite(lowF)) bits.push(`Low ${Math.round(lowF)}°`);
  if (snap.wet) bits.push("Rain");
  if (snap.windy) bits.push("Wind");
  if (source === "seasonal") bits.push("Seasonal estimate");
  return bits.join(" · ");
}
