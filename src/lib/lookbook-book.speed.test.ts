/**
 * Wall-clock budget for selectBook. Same 10 ms median as the old lookbook-book test;
 * npm test does not run this file.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { capScreenLooks, renderedSectionLooks, rowWays, visibleDetectors, weekRotationRow } from "./detectors.ts";
import { sittingPieceId } from "./gaps.ts";
import { weekLeadPiece } from "./look.ts";
import { selectBook } from "./lookbook-book.ts";
import { looksFromRows, realWeekLooks } from "./lookbook.ts";
import { bookSupply } from "./lookbook-supply.ts";
import { isStyleFamily } from "./style-family.ts";
import { sneakerPiece } from "./outfit-rules.ts";
import { livePool } from "./rack.ts";
import { emptyRotation } from "./rotation.ts";
import { emptyTaste } from "./taste.ts";
import type { Garment, Season, StyleFamily } from "./types.ts";

const CLOCK = "2026-11-14";
const NOV = livePool(JSON.parse(readFileSync(new URL("./__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8")) as Garment[]);

function pageCards(
  garments: Garment[],
  family: StyleFamily,
  season: Season,
  weatherF: number,
  highF = weatherF,
): { cards: Garment[][] } {
  const taste = emptyTaste();
  const rotation = emptyRotation();
  const conditions = { highF, wet: false, windy: false };
  const pin = sittingPieceId(garments);
  const built = weekRotationRow(garments, {
    occasion: family,
    season,
    weatherF,
    conditions,
    taste,
    rotation,
    cap: 8,
    today: CLOCK,
    pin,
  });
  const owned = new Set(garments.map((g) => g.id));
  const weekLooks = capScreenLooks(realWeekLooks(looksFromRows(built.looks, family, built.demoted), owned));
  const byId = new Map(garments.map((g) => [g.id, g]));
  const pieces = (ids: readonly string[]) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  const leadIds = weekLooks
    .map((look) => weekLeadPiece(pieces(look.garmentIds))?.id)
    .filter((id): id is string => Boolean(id));
  const found = visibleDetectors(garments, { occasion: family, season, weatherF, conditions, salt: 0, today: CLOCK });
  const shown = rowWays(found, garments, {
    occasion: family,
    season,
    weatherF,
    conditions,
    salt: 0,
    today: CLOCK,
    onScreen: weekLooks.flatMap((look) => look.garmentIds),
    leadIds,
    rotation,
    stuck: new Set(built.unpairable.map((g) => g.id)),
    pin,
    shoePrior: {
      cards: weekLooks.length,
      sneakers: weekLooks.filter((look) => pieces(look.garmentIds).some((g) => sneakerPiece(g))).length,
    },
  });
  const seen = new Set<string>();
  const cards: Garment[][] = [];
  const push = (look: Garment[]) => {
    if (look.length < 3) return;
    const key = look.map((g) => g.id).sort().join(".");
    if (seen.has(key)) return;
    seen.add(key);
    cards.push(look);
  };
  const weekPieces: Garment[][] = [];
  for (const look of weekLooks) {
    if (look.gate || look.needsPieces) continue;
    const row = pieces(look.garmentIds);
    weekPieces.push(row);
    push(row);
  }
  for (const card of renderedSectionLooks(shown, family)) push(pieces(card.garmentIds));
  if (isStyleFamily(family)) {
    const idea = shown.flatMap((way) => (way.looks as Partial<Record<string, Garment[][]>>)[family] ?? []);
    const supplied = bookSupply(
      garments,
      family,
      { f: weatherF, label: "Lookbook", code: 0, measured: true, highF, wet: false, windy: false },
      { season, taste, seed: [...weekPieces, ...idea], widen: true, color: null },
    );
    for (const look of supplied.looks) push(look);
  }
  return { cards };
}

describe("selectBook speed", () => {
  it("selectBook stays under 10ms on a 20-card Nov 14 input", () => {
    const { cards } = pageCards(NOV, "modern", "fall", 58);
    const base = cards[0] ?? [];
    const input = cards.slice(0, 20);
    let n = 0;
    while (input.length < 20 && base[0]) {
      const extra = { ...base[0], id: `pad_${n}` };
      input.push([...base, extra]);
      n += 1;
    }
    const opts = { season: "fall" as const, weatherF: 58, occasion: "modern", pool: NOV, max: 5 };
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const start = performance.now();
      selectBook(input, opts);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const median = times[2] ?? 0;
    console.log(`selectBook median ${median.toFixed(2)}ms experiment off`);
    assert.ok(median <= 10, `median ${median.toFixed(2)}ms on ${input.length} cards`);
    const expTimes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const start = performance.now();
      selectBook(input, { ...opts, experiment: true });
      expTimes.push(performance.now() - start);
    }
    expTimes.sort((a, b) => a - b);
    const expMedian = expTimes[2] ?? 0;
    console.log(`selectBook median ${expMedian.toFixed(2)}ms experiment on`);
    assert.ok(expMedian <= 10, `experiment median ${expMedian.toFixed(2)}ms on ${input.length} cards`);
  });
});
