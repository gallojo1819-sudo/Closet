import { createServerFn } from "@tanstack/react-start";
import type { WeatherSnap } from "./types.ts";
import { readingToSnap } from "./weather-core.ts";

export { WEATHER_THRESHOLDS, readingToSnap, wetWeatherCode, type WeatherExtras } from "./weather-core.ts";

let cached: { at: number; snap: WeatherSnap } | null = null;

export const getNycWeather = createServerFn({ method: "POST" }).handler(
  async (): Promise<WeatherSnap | null> => {
    if (cached && Date.now() - cached.at < 30 * 60 * 1000) return cached.snap;
    try {
      const url =
        "https://api.open-meteo.com/v1/forecast?latitude=40.71&longitude=-74.01&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,precipitation&daily=temperature_2m_max,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FNew_York&forecast_days=1";
      const res = await fetch(url);
      if (!res.ok) return cached?.snap ?? null;
      const json = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          weather_code?: number;
          wind_speed_10m?: number;
          wind_gusts_10m?: number;
          precipitation?: number;
        };
        daily?: {
          temperature_2m_max?: number[];
          precipitation_probability_max?: number[];
          wind_speed_10m_max?: number[];
          wind_gusts_10m_max?: number[];
        };
      };
      const snap = readingToSnap(json.current?.temperature_2m, json.current?.weather_code, {
        highF: json.daily?.temperature_2m_max?.[0],
        precip: json.current?.precipitation,
        precipPct: json.daily?.precipitation_probability_max?.[0],
        windMph: json.current?.wind_speed_10m,
        gustMph: json.current?.wind_gusts_10m,
        windMaxMph: json.daily?.wind_speed_10m_max?.[0],
        gustMaxMph: json.daily?.wind_gusts_10m_max?.[0],
      });
      if (!snap) return cached?.snap ?? null;
      cached = { at: Date.now(), snap };
      return snap;
    } catch {
      return cached?.snap ?? null;
    }
  },
);
