import { describe, expect, it } from "vitest";
import { HOUSES, type House } from "../houses.ts";
import { kitCells } from "../look.ts";
import { buildReshuffleRow, dressableHouses } from "../lookbook.ts";
import type { Garment, Look } from "../types.ts";
import { buildHouseMatrix, clearMatrixCache } from "./matrix.ts";
import { isLegal, ruleFails } from "./legal.ts";
import { rep4Same } from "./row.ts";
import platesFile from "./__tests__/fixtures/plates-2026-09-30.json" with { type: "json" };

const DELETED = ["g_37e5eqjwgd3d", "g_c6qdv5c3gkor", "g_x0ro1mg2gu0a"];

type Raw = {
  id: string;
  name?: string | null;
  category?: string;
  subtype?: string;
  material?: string;
  colors?: string[];
  brand?: string;
  fit?: string | null;
  warmth?: number;
  archived?: boolean;
  tombstone?: boolean;
};

function garment(p: Raw): Garment {
  const warmth = Math.min(5, Math.max(1, p.warmth ?? 3)) as Garment["warmth"];
  const fit = p.fit === "slim" || p.fit === "relaxed" || p.fit === "regular" ? p.fit : "regular";
  return {
    id: p.id,
    name: p.name ?? "",
    category: (p.category ?? "top") as Garment["category"],
    subtype: p.subtype ?? "",
    colors: p.colors ?? [],
    material: p.material ?? "",
    brand: p.brand ?? "",
    notes: "",
    formality: 3,
    warmth,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    wornOn: [],
    fit,
    archived: Boolean(p.archived || p.tombstone),
    createdAt: "2026-09-30T00:00:00.000Z",
  };
}

const RACK = (platesFile.plates as Raw[])
  .filter((p) => p.id && !p.tombstone && !p.archived && !DELETED.includes(p.id))
  .map(garment);

const CONTEXTS = [
  ["weekday", "fall"],
  ["out", "fall"],
  ["weekend", "fall"],
  ["weekday", "winter"],
  ["weekend", "summer"],
] as const;

const OFF = new Set([
  "sweetStable|out|fall",
  "sweetStable|weekend|summer",
  "italianSummer|weekday|winter",
  "italianWinter|weekend|summer",
]);
/**
 * Open cells the rules leave short of three looks on this fixture (no score fills them any more).
 * A cell's cards never repeat a top or a bottom, so the distinct tops among its passing cores
 * (bare or with a jacket) cap it: on a summer weekend ALD's 24 passing cores share one top,
 * Purple's three share one top and one shoe, and RRL's four share two tops. Italian Summer has
 * 72 passing cores over three shoes, but the matrix's cross-house repeat caps (REP-1) leave it
 * two open shoes once the other summer houses are placed, and a cell never repeats a shoe.
 */
const THIN = new Set([
  "ald|weekend|summer",
  "purple|weekend|summer",
  "rrl|weekend|summer",
  "italianSummer|weekend|summer",
  /* The lavender henley is off 545's palette (545-B5), so the summer weekend cell cannot fill three. */
  "fiveFourFive|weekend|summer",
]);

function core(look: { top: string; bottom: string; shoe: string }) {
  return `${look.top}|${look.bottom}|${look.shoe}`;
}

function idsOf(look: Look): string[] {
  return look.garmentIds;
}

describe("fixture matrix", () => {
  it("open cells have 3 legal cards, gates stay gates, seasons and colour differ", () => {
    clearMatrixCache();
    const by = new Map(RACK.map((g) => [g.id, g]));
    const matrices = CONTEXTS.map(([occ, season]) => ({
      occ,
      season,
      matrix: buildHouseMatrix(RACK, occ, season),
    }));
    let outfits = 0;
    let gates = 0;
    for (const { occ, season, matrix } of matrices) {
      for (const house of HOUSES) {
        const cell = matrix.houses[house]!;
        const key = `${house}|${occ}|${season}`;
        if (OFF.has(key)) {
          expect(cell.gate, key).toBeTruthy();
          gates += 1;
          continue;
        }
        expect(cell.gate, key).toBeNull();
        /* Every rule is pass or fail now: a house whose summer-weight pieces trip XC-SEA-1 (eight ALD pieces fit a summer weekend) may fill fewer than three. */
        if (THIN.has(key)) expect(cell.looks.length, key).toBeLessThanOrEqual(3);
        else expect(cell.looks, key).toHaveLength(3);
        outfits += cell.looks.length;
        for (const look of cell.looks) {
          const pieces = [look.top, look.bottom, look.shoe, look.outer]
            .filter((id): id is string => Boolean(id))
            .map((id) => by.get(id))
            .filter((g): g is Garment => Boolean(g));
          if (look.demoted) {
            expect(look.demoted, key).toBe("JKT-COV-1");
            expect(look.outer, key).toBeUndefined();
          } else {
            expect(isLegal(pieces, { house: house as House, occasion: occ, season }), key).toBe(true);
          }
          expect(DELETED.some((id) => pieces.some((g) => g.id === id))).toBe(false);
          const bands = kitCells(pieces);
          const slots = pieces.filter((g) => ["top", "bottom", "footwear", "outerwear", "dress"].includes(g.category));
          expect(bands.length).toBeGreaterThanOrEqual(3);
          expect(bands.length).toBeLessThanOrEqual(slots.length);
        }
      }
      const allCores = matrix.all.slice(0, 3).map(core).join("||");
      for (const house of HOUSES) {
        const cell = matrix.houses[house]!;
        if (cell.gate || cell.looks.length < 3) continue;
        expect(cell.looks.map(core).join("||"), house).not.toBe(allCores);
      }
    }
    /* 41 open cells; the THIN ones may fall short. */
    expect(outfits).toBeGreaterThanOrEqual(41 * 3 - 3 * THIN.size);
    expect(outfits).toBeLessThanOrEqual(41 * 3);
    expect(gates).toBe(4);

    const fall = matrices.find((m) => m.occ === "weekday" && m.season === "fall")!.matrix;
    const allJackets = fall.all.slice(0, 3).map((look) => look.outer).filter((id): id is string => Boolean(id));
    expect(new Set(allJackets).size, "Weekday/Fall All top 3 jackets").toBe(3);
    const sweet = fall.houses.sweetStable!;
    expect(sweet.gate, "Sweet Stable weekday is allowed").toBeNull();
    expect(sweet.looks, "SweetStable weekday/fall").toHaveLength(3);
    const sweetRow = buildReshuffleRow(RACK, "weekday", { house: "sweetStable", season: "fall", cap: 3 });
    const sweetReal = sweetRow.filter((look) => look.garmentIds.length >= 3 && !look.gate && !look.needsPieces);
    expect(sweetReal, "SweetStable cards").toHaveLength(3);
    expect(sweetRow.some((look) => (look.gap ?? "").toLowerCase().includes("not an office"))).toBe(false);
    // Flipped: the Khaki varsity is a top. It may be a look's top; it is never the outer.
    for (const { occ, season, matrix } of matrices) {
      const rows = [...HOUSES.flatMap((house) => matrix.houses[house]!.looks), ...matrix.all];
      for (const look of rows) expect(look.outer, `${occ}/${season}`).not.toBe("g_j5og5jmzh5tx");
    }
    for (const { occ, season, matrix } of matrices) {
      if (season !== "fall" && season !== "winter") continue;
      const rows = [
        ...HOUSES.flatMap((house) => matrix.houses[house]!.looks),
        ...matrix.all.slice(0, 8),
      ];
      for (const look of rows) {
        const shoe = by.get(look.shoe);
        /* A mule sits out winter; in fall only a cold-weather mule (suede, leather) may be the shoe (XC-SEA-3). */
        const shoeText = `${shoe?.name ?? ""} ${shoe?.subtype ?? ""} ${shoe?.material ?? ""}`.toLowerCase();
        if (season === "winter" || !/suede|leather|shearling|wool/.test(shoeText)) expect(shoeText, `${occ}/${season}`).not.toMatch(/mule/);
        if ((occ === "weekday" || occ === "out") && !look.outer) expect(look.demoted).toBe("JKT-COV-1");
      }
    }
    const italian = fall.houses.italianSummer!.looks[2]!;
    const italianShoe = by.get(italian.shoe);
    const italianShoeText = `${italianShoe?.name ?? ""} ${italianShoe?.subtype ?? ""} ${italianShoe?.material ?? ""}`.toLowerCase();
    if (!/suede|leather|shearling|wool/.test(italianShoeText)) expect(italianShoeText).not.toMatch(/mule/);
    expect(italian.outer || italian.demoted).toBeTruthy();
    const winter = matrices.find((m) => m.occ === "weekday" && m.season === "winter")!.matrix;
    const summer = matrices.find((m) => m.occ === "weekend" && m.season === "summer")!.matrix;
    const weekend = matrices.find((m) => m.occ === "weekend" && m.season === "fall")!.matrix;
    const out = matrices.find((m) => m.occ === "out" && m.season === "fall")!.matrix;
    const sweetOut = out.houses.sweetStable!;
    expect(sweetOut.gate?.ruleId).toContain("SS-G-out");
    expect(sweetOut.looks).toHaveLength(0);
    for (const house of HOUSES) {
      const a = fall.houses[house]!;
      const b = winter.houses[house]!;
      if (!a.gate && !b.gate) expect(rep4Same(a.looks, b.looks), `${house} fall/winter`).toBe(false);
      const w = weekend.houses[house]!;
      const s = summer.houses[house]!;
      if (!w.gate && !s.gate) expect(rep4Same(w.looks, s.looks), `${house} fall/summer`).toBe(false);
      const o = out.houses[house]!;
      if (!w.gate && !o.gate) {
        expect(w.looks.map(core).join("||"), `${house} weekend/out`).not.toBe(o.looks.map(core).join("||"));
      }
    }

    for (const [occ, season] of CONTEXTS) {
      const colorRow = buildReshuffleRow(RACK, occ, { color: "brown", season, cap: 3 });
      const allRow = buildReshuffleRow(RACK, occ, { season, cap: 3 });
      const colorKey = colorRow.map((l) => idsOf(l).slice().sort().join("|")).join("||");
      const allKey = allRow.map((l) => idsOf(l).slice().sort().join("|")).join("||");
      expect(colorKey.length).toBeGreaterThan(0);
      expect(colorKey).not.toBe(allKey);
      for (const house of HOUSES) {
        const row = buildReshuffleRow(RACK, occ, { house, season, cap: 3 });
        if (row[0]?.gate) continue;
        const key = row
          .filter((l) => l.garmentIds.length >= 3)
          .map((l) => idsOf(l).slice().sort().join("|"))
          .join("||");
        expect(colorKey, `${house} ${occ} ${season}`).not.toBe(key);
      }
    }
  });

  it("a season clash is a hard fail, never a score: a summer shirt tops no fall look", () => {
    const by = new Map(RACK.map((g) => [g.id, g]));
    const camp = by.get("g_lqf1mrlsure9")!;
    const chino = RACK.find((g) => /chino/.test(g.name.toLowerCase()) && g.category === "bottom")!;
    const loafer = RACK.find((g) => /loafer/.test(g.name.toLowerCase()) && g.category === "footwear")!;
    expect(camp.name).toBe("Ivory camp collar shirt");
    const fall = ruleFails([camp, chino, loafer], { occasion: "weekend", season: "fall", pool: RACK });
    const winter = ruleFails([camp, chino, loafer], { occasion: "weekend", season: "winter", pool: RACK });
    expect(fall.some((id) => id.startsWith("SEA-"))).toBe(true);
    expect(winter.some((id) => id.startsWith("SEA-"))).toBe(true);
    const summer = ruleFails([camp, chino, loafer], { occasion: "weekend", season: "summer", pool: RACK });
    expect(summer.some((id) => id.startsWith("SEA-"))).toBe(false);
  });

  it("a house that cannot dress three looks is not in the row", () => {
    const shown = dressableHouses(RACK, "weekday", "fall");
    const matrix = buildHouseMatrix(RACK, "weekday", "fall");
    expect(shown).toContain("polo");
    expect(matrix.houses.sweetStable?.gate).toBeNull();
    expect(shown).toContain("sweetStable");
    for (const house of HOUSES) {
      const cell = matrix.houses[house];
      const count = Math.max(cell?.pool.length ?? 0, cell?.looks.length ?? 0);
      if (!cell || cell.gate || count < 3) expect(shown, house).not.toContain(house);
      else expect(shown, house).toContain(house);
    }
    const one = matrix.houses.polo?.pool[0];
    const thinIds = new Set([one?.top, one?.bottom, one?.shoe].filter((id): id is string => Boolean(id)));
    const thin = RACK.filter((g) => thinIds.has(g.id));
    expect(thin.length).toBeGreaterThan(0);
    expect(dressableHouses(thin, "weekday", "fall")).not.toContain("polo");
  });
});
