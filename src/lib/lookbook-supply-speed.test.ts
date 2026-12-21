/**
 * The book's extra draws, on the in-repo closet. The engine rows are the
 * main job. The book may add 300ms, and Modern in summer 1.5s. The Nov 14
 * golden and lookbook-speed are not this file.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { rowWays, visibleDetectors } from "./detectors.ts";
import { bookSupply } from "./lookbook-supply.ts";
import { livePool } from "./rack.ts";
import { emptyRotation } from "./rotation.ts";
import { seasonFromWeather } from "./season.ts";
import { emptyTaste } from "./taste.ts";
import type { Garment, StyleFamily } from "./types.ts";

const CLOSET = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8")) as Garment[],
);

function bookMs(family: StyleFamily, f: number, highF: number, experiment = false): { ms: number; n: number } {
  const season = seasonFromWeather(f, new Date("2026-11-14T16:00:00.000Z"));
  const conditions = { highF, wet: false, windy: false };
  const taste = emptyTaste();
  const found = visibleDetectors(CLOSET, { occasion: family, season, color: null, weatherF: f, conditions, salt: 0 });
  const shown = rowWays(found, CLOSET, {
    occasion: family,
    season,
    color: null,
    weatherF: f,
    conditions,
    salt: 0,
    onScreen: [],
    leadIds: [],
    rotation: emptyRotation(),
    shoePrior: { cards: 0, sneakers: 0 },
  });
  const seed = shown.flatMap((way) => (way.looks as Partial<Record<string, Garment[][]>>)[family] ?? []);
  const weather = { f, highF, label: "x", code: 0, measured: true as const, wet: false, windy: false };
  const started = performance.now();
  const book = bookSupply(CLOSET, family, weather, { season, taste, seed, widen: true, ...(experiment ? { experiment: true as const } : {}) });
  return { ms: Math.round(performance.now() - started), n: book.looks.length };
}

describe("book supply speed", () => {
  it("adds at most 300ms on a cold tailored page, and 1.5s for Modern in summer", { timeout: 120_000 }, () => {
    const cold = bookMs("tailored", 44, 50.5);
    const summer = bookMs("modern", 82, 84);
    console.log(`book-supply tailored/44 ${cold.ms}ms (${cold.n}) modern/82 ${summer.ms}ms (${summer.n})`);
    assert.ok(cold.ms <= 300, `tailored book ${cold.ms}ms`);
    assert.ok(summer.ms <= 1500, `modern summer book ${summer.ms}ms`);
    const coldExp = bookMs("tailored", 44, 50.5, true);
    const summerExp = bookMs("modern", 82, 84, true);
    console.log(`book-supply experiment tailored/44 ${coldExp.ms}ms (${coldExp.n}) modern/82 ${summerExp.ms}ms (${summerExp.n})`);
    assert.ok(coldExp.ms <= 300, `tailored experiment book ${coldExp.ms}ms`);
    assert.ok(summerExp.ms <= 1500, `modern summer experiment book ${summerExp.ms}ms`);
  });
});
