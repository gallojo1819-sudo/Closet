/**
 * A family chip dresses themed rows, not a shoe-swap of one top and one bottom.
 * Warm weather uses the same jacket gate as a weekday. Joe's fall shape is looked
 * for on the Modern page. The original weekday/weekend R11 search is not this file.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { cellKit, visibleDetectors } from "./detectors/cells.ts";
import { FILL_TITLES, FORGOTTEN_TITLE, isOuterPiece, rowWays, twinGroups, weekRotationRow } from "./detectors/ideas.ts";
import { emptyRotation } from "./rotation.ts";
import { defaultFamilySlot, isSneaker, lookFitsFamily, type StyleFamily } from "./style-family.ts";
import { pickLook, slotOf } from "./style.ts";
import { passesRules, ruleHits } from "./stylist/legal.ts";
import type { Garment, Season } from "./types.ts";
import type { Way } from "./detectors/cells.ts";

const FIXTURE = JSON.parse(
  readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8"),
) as Garment[];
const TODAY = "2026-11-14";
const FAMILIES: StyleFamily[] = ["streetwear", "preppy", "modern", "workwear", "tailored"];
const GENERIC = new Set<string>([...FILL_TITLES, FORGOTTEN_TITLE, "Your usual"]);
const SEASON_HARD = ["XC-SEA-1", "WARMTH-FIT", "XC-SEA-2", "JKT-COV-2"] as const;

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
        for (let salt = 0; salt < 5; salt += 1) {
        const page = screen(family, season, weatherF, salt);
        const ideaRows = page.rows.filter((way) => looksOf(way, family).length > 0);
        const foundThemed = page.found.filter((way) => !way.usual && !GENERIC.has(way.title) && looksOf(way, family).length > 0);
        const shownThemed = ideaRows.filter((way) => !way.usual && !GENERIC.has(way.title));
        if (foundThemed.length) {
          assert.ok(
            shownThemed.length >= 1,
            `${family} ${season} salt ${salt} found ${foundThemed.map((way) => way.title).join(", ")} and showed none`,
          );
        }
        const cards = [...page.week, ...page.idea];
        const sections = (page.week.length ? 1 : 0) + ideaRows.length;
        if (cards.length === 0) {
          const usual = page.rows.find((way) => way.usual);
          assert.ok(usual, `${family} ${season} empty page has no Your usual row`);
          assert.ok(usual?.reason && usual.reason.length > 0, `${family} ${season} empty page has no reason`);
        } else if (season === "fall") {
          assert.equal(page.rows.some((way) => way.usual), false, `${family} fall fell back to Your usual`);
          assert.ok(sections >= 2, `${family} fall: week ${page.week.length}, rows ${ideaRows.length}`);
        } else {
          assert.ok(sections >= 1, `${family} ${season}: week ${page.week.length}, rows ${ideaRows.length}`);
        }
        for (const way of ideaRows) {
          if (GENERIC.has(way.title) || way.usual) continue;
          const cell = cellKit.cells().find((row) => row.id === way.id);
          if (!cell?.anchors) continue;
          for (const look of looksOf(way, family)) {
            const top = look.find((g) => slotOf(g) === "top" || slotOf(g) === "dress");
            const bottom = look.find((g) => slotOf(g) === "bottom");
            const shoe = look.find((g) => slotOf(g) === "footwear");
            assert.ok(top && bottom && shoe, `${way.title} is missing a core piece`);
            const layer = look.find((g) => isOuterPiece(g));
            assert.ok(
              cellKit.anchorHits(cell, { top: top!, bottom: bottom!, shoe: shoe!, ...(layer ? { layer } : {}) }) >= cell.anchors.min,
              `${way.title} card does not wear the theme: ${look.map((g) => g.name).join(" · ")}`,
            );
          }
        }
        const twins = twinGroups(FIXTURE);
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
        for (const look of cards) assert.equal(lookFitsFamily(look, family, defaultFamilySlot, weatherF), true, `${family} ${season} ${look.map((g) => g.name).join(" · ")}`);
        if (family === "preppy" || family === "workwear" || family === "tailored") {
          const sneakers = cards.filter((look) => look.some(isSneaker));
          assert.equal(sneakers.length, 0, `${family} sneaker`);
        }
        if (weatherF === 82) {
          const outers = cards.filter((look) => look.some(isOuterPiece));
          assert.equal(outers.length, 0, `${family} outer`);
        }
        if ((family === "preppy" || family === "tailored") && weatherF <= 38) {
          const cold = cards.filter((look) => passesRules(look, { occasion: family, season, weatherF }).failed.some((id) => id === "WARMTH-FIT" || id === "XC-SEA-2" || id === "JKT-COV-2"));
          assert.equal(cold.length, 0, `${family} cold blazer`);
        }
        for (const look of cards) {
          const hard = ruleHits(look, { occasion: family, season, weatherF }).hard.filter((id) =>
            (SEASON_HARD as readonly string[]).includes(id),
          );
          assert.deepEqual(hard, [], `${family} ${season} salt ${salt} ${look.map((g) => g.name).join(" · ")}`);
        }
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

  it("fall 58F Preppy and Tailored show a knit over a collared shirt", () => {
    for (const family of ["preppy", "tailored"] as const) {
      const page = screen(family, "fall", 58);
      const cards = [...page.week, ...page.idea];
      const stacks = cards.filter((look) => {
        const tops = look.filter((g) => slotOf(g) === "top" || slotOf(g) === "dress");
        const knit = tops.some((g) => /\bknit\b|\bsweater\b|\bcrewneck\b/i.test(`${g.name} ${g.subtype ?? ""}`) && !/\bcable\b|\bchunky\b/i.test(`${g.name} ${g.subtype ?? ""}`));
        const shirt = tops.some((g) => /\bshirt\b|\boxford\b|\bbutton/i.test(`${g.name} ${g.subtype ?? ""}`) && !/\bknit\b|\bsweater\b/i.test(`${g.name} ${g.subtype ?? ""}`));
        return knit && shirt;
      });
      assert.ok(stacks.length >= 1, `${family} knit over shirt`);
    }
  });

  it("unlocked Modern fall draws Joe's shape at 56F, 58F, and 60F", () => {
    const trousers = new Set(["g_k75fdfdsnak0", "g_yfkavdj5irwe"]);
    const missed: string[] = [];
    for (const weatherF of [56, 58, 60]) {
      let hits = 0;
      for (let salt = 0; salt < 20; salt += 1) {
        const page = screen("modern", "fall", weatherF, salt);
        const found = [...page.week, ...page.idea].some((look) => {
          const ids = new Set(look.map((g) => g.id));
          return ids.has("g_xowln4uos3ug") && ids.has("g_8nrtffa2s13s") && ids.has("g_3qjmw7n4wj2a") && [...trousers].some((id) => ids.has(id));
        });
        if (found) hits += 1;
      }
      if (hits === 0) missed.push(`${weatherF}F 0/20`);
    }
    assert.deepEqual(missed, [], missed.join(", "));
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
