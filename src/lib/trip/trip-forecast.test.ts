import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  loadTripForecast,
  TRIP_FORECAST_TIMEOUT_MS,
  validateTripForecastInput,
  type FetchLike,
} from "./trip-forecast.ts";
import { WEATHER_THRESHOLDS } from "../weather-core.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const GEO_HIT = {
  results: [{ name: "Lisbon", country: "Portugal", latitude: 38.72, longitude: -9.14 }],
};

function forecastBody(dates: string[], highs: number[], codes: number[], precip: number[], wind: number[], gust: number[]) {
  return {
    daily: {
      time: dates,
      temperature_2m_max: highs,
      weather_code: codes,
      precipitation_probability_max: precip,
      wind_speed_10m_max: wind,
      wind_gusts_10m_max: gust,
    },
  };
}

describe("trip forecast input", () => {
  it("accepts a trimmed city, ISO date and 2–7 days", () => {
    assert.deepEqual(validateTripForecastInput({ city: "  Lisbon  ", startDate: "2026-12-21", days: 5 }), {
      city: "Lisbon",
      startDate: "2026-12-21",
      days: 5,
    });
  });

  it("rejects empty or over-long city, bad dates, and days outside 2–7", () => {
    assert.equal(validateTripForecastInput({ city: "   ", startDate: "2026-12-21", days: 5 }), null);
    assert.equal(validateTripForecastInput({ city: "x".repeat(81), startDate: "2026-12-21", days: 5 }), null);
    assert.equal(validateTripForecastInput({ city: "Lisbon", startDate: "12/21/2026", days: 5 }), null);
    assert.equal(validateTripForecastInput({ city: "Lisbon", startDate: "2026-02-31", days: 5 }), null);
    assert.equal(validateTripForecastInput({ city: "Lisbon", startDate: "2026-12-21", days: 1 }), null);
    assert.equal(validateTripForecastInput({ city: "Lisbon", startDate: "2026-12-21", days: 8 }), null);
  });
});

describe("trip forecast fetch", () => {
  it("geocode hit plus forecast parse into WeatherSnap with wet and windy thresholds", async () => {
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("geocoding-api")) return jsonResponse(GEO_HIT);
      return jsonResponse(
        forecastBody(
          ["2026-12-21", "2026-12-22"],
          [58.4, 40.2],
          [61, 0],
          [WEATHER_THRESHOLDS.WET_PCT, 10],
          [WEATHER_THRESHOLDS.WIND_MPH, 5],
          [10, 10],
        ),
      );
    };
    const result = await loadTripForecast({ city: "Lisbon", startDate: "2026-12-21", days: 2 }, fetchFn);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.place, "Lisbon, Portugal");
    assert.equal(result.days.length, 2);
    assert.equal(result.days[0]?.source, "forecast");
    assert.equal(result.days[0]?.weather?.highF, 58);
    assert.equal(result.days[0]?.weather?.wet, true);
    assert.equal(result.days[0]?.weather?.windy, true);
    assert.equal(result.days[1]?.weather?.wet, false);
    assert.equal(result.days[1]?.weather?.windy, false);
  });

  it("geocode miss is city-not-found", async () => {
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("geocoding-api")) return jsonResponse({ results: [] });
      throw new Error("forecast should not run");
    };
    const result = await loadTripForecast({ city: "Nowhereville", startDate: "2026-12-21", days: 2 }, fetchFn);
    assert.deepEqual(result, { ok: false, reason: "city-not-found" });
  });

  it("HTTP 500, network rejection and timeout are unavailable", async () => {
    const http500: FetchLike = async () => jsonResponse({ error: true }, 500);
    assert.deepEqual(await loadTripForecast({ city: "Lisbon", startDate: "2026-12-21", days: 2 }, http500), {
      ok: false,
      reason: "unavailable",
    });

    const network: FetchLike = async () => {
      throw new Error("offline");
    };
    assert.deepEqual(await loadTripForecast({ city: "Lisbon", startDate: "2026-12-21", days: 2 }, network), {
      ok: false,
      reason: "unavailable",
    });

    const timeout: FetchLike = async (_url, init) => {
      assert.ok(init?.signal, "every fetch carries a timeout signal");
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    };
    assert.deepEqual(await loadTripForecast({ city: "Lisbon", startDate: "2026-12-21", days: 2 }, timeout), {
      ok: false,
      reason: "unavailable",
    });
    const src = readFileSync(new URL("./trip-forecast.ts", import.meta.url), "utf8");
    assert.match(src, /AbortSignal\.timeout\(TRIP_FORECAST_TIMEOUT_MS\)/);
    assert.equal(TRIP_FORECAST_TIMEOUT_MS, 5000);
  });

  it("days outside the returned range are seasonal", async () => {
    const fetchFn: FetchLike = async (url) => {
      if (url.includes("geocoding-api")) return jsonResponse(GEO_HIT);
      return jsonResponse(forecastBody(["2026-12-21"], [55], [2], [10], [5], [8]));
    };
    const result = await loadTripForecast({ city: "Lisbon", startDate: "2026-12-21", days: 3 }, fetchFn);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.days[0]?.source, "forecast");
    assert.equal(result.days[1]?.source, "seasonal");
    assert.equal(result.days[2]?.source, "seasonal");
    assert.equal(result.days[1]?.weather, undefined);
  });

  it("invalid input never fetches", async () => {
    let calls = 0;
    const fetchFn: FetchLike = async () => {
      calls += 1;
      return jsonResponse({});
    };
    const result = await loadTripForecast({ city: "", startDate: "2026-12-21", days: 5 }, fetchFn);
    assert.deepEqual(result, { ok: false, reason: "invalid" });
    assert.equal(calls, 0);
  });
});
