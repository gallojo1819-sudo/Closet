/**
 * A family chip dresses themed rows, not a shoe-swap of one top and one bottom.
 * Warm weather uses the same jacket gate as a weekday. Joe's fall shape is looked
 * for on the Modern page. The original weekday/weekend R11 search is not this file.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { visibleDetectors } from "./detectors/cells.ts";
import { isOuterPiece, rowWays, twinGroups, weekRotationRow } from "./detectors/ideas.ts";
import { emptyRotation } from "./rotation.ts";
import { type StyleFamily } from "./style-family.ts";
import { pickLook, slotOf } from "./style.ts";
import { passesRules } from "./stylist/legal.ts";
import type { Garment, Season } from "./types.ts";
import type { Way } from "./detectors/cells.ts";

const FIXTURE = JSON.parse(
  readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8"),
) as Garment[];
const TODAY = "2026-11-14";
const FAMILIES: StyleFamily[] = ["streetwear", "preppy", "modern", "workwear", "tailored"];

function looksOf(way: Way, family: string): Garment[][] {
  return (way.looks as Partial<Record<string, Garment[][]>>)[family] ?? [];
}

function screen(family: StyleFamily, season: Season, weatherF: number, salt = 0) {
  const found = visibleDetectors(FIXTURE, { occasion: family, season, weatherF, today: TODAY, salt });
  const rotation = emptyRotation();
  const week = weekRotationRow(FIXTURE, { occasion: family, season, weatherF, cap: 8, salt, today: TODAY, rotation });
  const rows = rowWays(found, FIXTURE, {
    occasion: family,
    season,
    weatherF,
    today: TODAY,
    salt,
    rotation,
    onScreen: week.looks.flat().map((g) => g.id),
  });
  const idea = rows.flatMap((way) => looksOf(way, family));
  return { found, week: week.looks, rows, idea };
}

function pairKey(look: Garment[]): string {
  const top = look.find((g) => slotOf(g) === "top" || slotOf(g) === "dress");
  const bottom = look.find((g) => slotOf(g) === "bottom");
  return `${top?.id ?? ""}|${bottom?.id ?? ""}`;
}

describe("family pages", { timeout: 600_000 }, () => {
  const climates = [
    ["fall", 58],
    ["winter", 38],
    ["summer", 82],
  ] as const;

  for (const family of FAMILIES) {
    for (const [season, weatherF] of climates) {
      it(`${family} ${season} ${weatherF}F has themed rows, a twin cap of 2, and no repeated top and bottom`, () => {
        const page = screen(family, season, weatherF);
        const ideaRows = page.rows.filter((way) => looksOf(way, family).length > 0);
        if (season === "fall") {
          assert.equal(page.found.some((way) => way.usual), false, `${family} fell back to Your usual`);
          const sections = (page.week.length ? 1 : 0) + ideaRows.length;
          assert.ok(sections >= 2, `${family} fall: week ${page.week.length}, rows ${ideaRows.length}`);
        }
        const twins = twinGroups(FIXTURE);
        const cards = [...page.week, ...page.idea];
        const uses = new Map<string, number>();
        for (const look of cards) {
          const seen = new Set<string>();
          for (const g of look) {
            const key = twins.key(g);
            if (seen.has(key)) continue;
            seen.add(key);
            uses.set(key, (uses.get(key) ?? 0) + 1);
          }
        }
        const over = [...uses.entries()].filter(([, n]) => n > 2);
        assert.deepEqual(over, [], `${family} ${season} twin cap`);
        for (const row of [page.week, ...ideaRows.map((way) => looksOf(way, family))]) {
          const pairs = row.map(pairKey).filter((key) => !key.startsWith("|") && !key.endsWith("|"));
          assert.equal(new Set(pairs).size, pairs.length, `${family} ${season} repeated a top and bottom`);
        }
      });
    }
  }

  it("summer 82F gives Streetwear, Modern, and Tailored no outer", () => {
    for (const family of ["streetwear", "modern", "tailored"] as const) {
      const page = screen(family, "summer", 82);
      const cards = [...page.week, ...page.idea];
      const outers = cards.filter((look) => look.some((g) => isOuterPiece(g)));
      assert.equal(outers.length, 0, `${family} ${outers.map((look) => look.map((g) => g.name).join(" · ")).join(" | ")}`);
    }
  });

  it("the Modern fall 58F generator dresses Joe's shape", () => {
    const locked = ["g_xowln4uos3ug", "g_yfkavdj5irwe", "g_8nrtffa2s13s", "g_3qjmw7n4wj2a"];
    const ids = pickLook(FIXTURE, {
      occasion: "modern",
      season: "fall",
      weather: { f: 58, label: "Cool", code: 2, measured: true },
      salt: 1,
      today: TODAY,
      lockedIds: locked,
    });
    assert.deepEqual([...ids].sort(), [...locked].sort());
    const byId = new Map(FIXTURE.map((g) => [g.id, g]));
    const pieces = ids.map((id) => byId.get(id)!);
    assert.deepEqual(passesRules(pieces, { occasion: "modern", season: "fall", weatherF: 58 }).failed, []);
  });
});
