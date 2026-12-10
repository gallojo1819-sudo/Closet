/**
 * A family with no jacket this weather returns the same empty ids the full
 * search returned, without spending the wide pass. Families that have a
 * jacket keep the ids the search found on c64e9f96.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, describe, it } from "node:test";
import { pickDropIds } from "./drop-pick.ts";
import { livePool } from "./rack.ts";
import { emptyTaste } from "./taste.ts";
import type { Garment, StyleFamily } from "./types.ts";

const NOW = Date.parse("2026-11-14T20:00:00.000Z");
mock.timers.enable({ apis: ["Date"], now: NOW });

const garments = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8")) as Garment[],
);

function pick(family: StyleFamily, f: number) {
  const weather = { f, label: "x", code: 1, measured: true as const, highF: f };
  const state = { garments, journal: [], thisWeek: [], drop: null, taste: emptyTaste(), looks: [] };
  const a = performance.now();
  const result = pickDropIds(state, { weather, occasion: family });
  return { ms: performance.now() - a, ids: result.ids, noJacket: result.noJacket === true };
}

describe("family weather bail", () => {
  it("preppy and tailored at a cold reading are empty in under 50ms", () => {
    for (const family of ["preppy", "tailored"] as const) {
      for (const f of [30, 44.4]) {
        const row = pick(family, f);
        assert.deepEqual(row.ids, [], `${family} ${f}`);
        assert.equal(row.noJacket, true, `${family} ${f}`);
        assert.ok(row.ms < 50, `${family} ${f} took ${Math.round(row.ms)}ms`);
      }
    }
  });

  it("families with a legal jacket keep the look the search found", () => {
    assert.deepEqual(pick("streetwear", 44.4).ids, ["g_dsqnx6ckt81v", "g_zw51yaqdsx0q", "g_fzekzikyrf50", "g_491tzu2suiv7"]);
    assert.equal(pick("streetwear", 44.4).noJacket, false);
    assert.deepEqual(pick("modern", 44.4).ids, ["g_gp53xkrmem9b", "g_gyc76ur3ikb9", "g_yae8h1k9pjm1", "g_x4adkv9zu9yu"]);
    assert.deepEqual(pick("workwear", 44.4).ids, ["g_2b6fao81vqrs", "g_rvrs9hibr981", "g_b4zsf3dfrhdv", "g_sb0mc7s7v346"]);
    assert.deepEqual(pick("preppy", 58).ids, ["g_7z48xpoqh5tx", "g_vf28ktbdhmtz", "g_8ukg5mi9r3fc", "g_whgv0gu6m08l"]);
    assert.equal(pick("preppy", 58).noJacket, false);
    assert.deepEqual(pick("tailored", 65).ids, ["g_7z48xpoqh5tx", "g_lad85rg9nxs3", "g_8nrtffa2s13s", "g_juk45cokjxxy"]);
    assert.equal(pick("tailored", 65).noJacket, false);
  });
});
