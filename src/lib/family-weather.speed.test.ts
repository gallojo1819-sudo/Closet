/**
 * Wall-clock budget for the no-jacket family bail-out. Same 50 ms cap as before.
 */
import { register } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, describe, it } from "node:test";
import { pickDropIds } from "./drop-pick.ts";
import { livePool } from "./rack.ts";
import { isColdDressJacket } from "./style-family.ts";
import { emptyTaste } from "./taste.ts";
import type { Garment, StyleFamily } from "./types.ts";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const NOW = Date.parse("2026-11-14T20:00:00.000Z");
mock.timers.enable({ apis: ["Date"], now: NOW });

const garments = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8")) as Garment[],
);

function pick(family: StyleFamily, f: number, rack: Garment[] = garments) {
  const weather = { f, label: "x", code: 1, measured: true as const, highF: f };
  const state = { garments: rack, journal: [], thisWeek: [], drop: null, taste: emptyTaste(), looks: [] };
  const a = performance.now();
  const result = pickDropIds(state, { weather, occasion: family });
  return { ms: performance.now() - a, ids: result.ids, noJacket: result.noJacket === true };
}

describe("family weather bail speed", () => {
  it("a family with no field, suede, or Harrington jacket is still empty in under 50ms", () => {
    const rack = garments.filter((g) => !isColdDressJacket(g));
    for (const family of ["preppy", "tailored"] as const) {
      const row = pick(family, 44.4, rack);
      assert.deepEqual(row.ids, [], family);
      assert.equal(row.noJacket, true, family);
      assert.ok(row.ms < 50, `${family} took ${Math.round(row.ms)}ms`);
    }
  });
});
