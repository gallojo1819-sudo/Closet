/**
 * A family with no jacket this weather returns the same empty ids the full
 * search returned, without spending the wide pass. Under 55F, Preppy and
 * Tailored may wear a field, suede, or Harrington jacket, so a cold reading
 * lands a look. 55F does not. With none of those jackets left, the bail-out
 * still returns empty. Families that have a jacket keep the ids the search
 * found on c64e9f96 at 58F and 65F.
 */
import { register } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock, describe, it } from "node:test";
import { pickDropIds } from "./drop-pick.ts";
import { livePool } from "./rack.ts";
import { isColdDressJacket } from "./style-family.ts";
import { seasonFromWeather } from "./season.ts";
import { ruleHits } from "./stylist/legal.ts";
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

describe("family weather bail", () => {
  it("preppy and tailored at a cold reading land a field, suede, or Harrington jacket", () => {
    const byId = new Map(garments.map((g) => [g.id, g]));
    for (const family of ["preppy", "tailored"] as const) {
      for (const f of [30, 44.4, 51, 52, 54]) {
        const row = pick(family, f);
        const pieces = row.ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
        const names = pieces.map((g) => g.name).join(" · ");
        assert.ok(row.ids.length >= 4, `${family} ${f} ${names}`);
        assert.equal(row.noJacket, false, `${family} ${f}`);
        assert.ok(pieces.some(isColdDressJacket), `${family} ${f} ${names}`);
        assert.deepEqual(
          ruleHits(pieces, { occasion: family, season: seasonFromWeather(f), weatherF: f }).hard,
          [],
          `${family} ${f} ${names}`,
        );
      }
    }
  });

  it("55F does not admit a cold dress jacket", () => {
    const byId = new Map(garments.map((g) => [g.id, g]));
    for (const family of ["preppy", "tailored"] as const) {
      const row = pick(family, 55);
      const pieces = row.ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
      assert.equal(pieces.some(isColdDressJacket), false, `${family} ${pieces.map((g) => g.name).join(" · ")}`);
      if (pieces.length) {
        assert.deepEqual(ruleHits(pieces, { occasion: family, season: seasonFromWeather(55), weatherF: 55 }).hard, []);
      }
    }
  });

  it("a family with no field, suede, or Harrington jacket is still empty in under 50ms", () => {
    const rack = garments.filter((g) => !isColdDressJacket(g));
    for (const family of ["preppy", "tailored"] as const) {
      const row = pick(family, 44.4, rack);
      assert.deepEqual(row.ids, [], family);
      assert.equal(row.noJacket, true, family);
      assert.ok(row.ms < 50, `${family} took ${Math.round(row.ms)}ms`);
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

  it("an empty family reroll keeps the real weather on the drop", async () => {
    const { useCloset } = await import("./store.ts");
    const { todayNY } = await import("./utils.ts");
    const weather = { f: 44.4, label: "Cool", code: 1, measured: true as const, highF: 44.4 };
    const ids = ["g_dsqnx6ckt81v", "g_zw51yaqdsx0q", "g_fzekzikyrf50"];
    useCloset.setState({
      garments: garments.filter((g) => !isColdDressJacket(g)),
      journal: [],
      looks: [],
      thisWeek: [],
      hydrated: true,
      drop: {
        date: todayNY(),
        garmentIds: ids,
        worn: false,
        verdict: "pending",
        occasion: "streetwear",
        weather,
      },
    });
    const wrote = useCloset.getState().rerollDrop(weather, "preppy");
    assert.equal(wrote, false);
    const drop = useCloset.getState().drop;
    assert.deepEqual(drop?.weather, weather);
    assert.equal(drop?.lockNote, "No Preppy look for this weather today");
    assert.deepEqual(drop?.garmentIds, ids);
  });

  it("rerollDropAsync resolves when the pick throws", async () => {
    const { useCloset } = await import("./store.ts");
    useCloset.setState({ garments: undefined as never, drop: null, journal: [], looks: [], thisWeek: [] });
    const wrote = await useCloset.getState().rerollDropAsync({ f: 44, label: "Cool", code: 1 }, "preppy");
    assert.equal(wrote, false);
  });
});
