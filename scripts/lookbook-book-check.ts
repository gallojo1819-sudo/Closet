/**
 * Print one line per family: cards in, looks kept, distinct heroes, rule hits.
 *   node --experimental-strip-types scripts/lookbook-book-check.ts
 * Read-only. No network.
 */
import { readFileSync } from "node:fs";
import { sittingPieceId } from "../src/lib/gaps.ts";
import { leadPiece } from "../src/lib/look-collage.ts";
import { capScreenLooks, renderedSectionLooks, rowWays, twinGroups, visibleDetectors, weekRotationRow } from "../src/lib/detectors.ts";
import { weekLeadPiece } from "../src/lib/look.ts";
import { looksFromRows, realWeekLooks } from "../src/lib/lookbook.ts";
import { selectBook } from "../src/lib/lookbook-book.ts";
import { bookSupply } from "../src/lib/lookbook-supply.ts";
import { isStyleFamily } from "../src/lib/style-family.ts";
import { sneakerPiece } from "../src/lib/outfit-rules.ts";
import { livePool } from "../src/lib/rack.ts";
import { emptyRotation } from "../src/lib/rotation.ts";
import { ruleHits } from "../src/lib/stylist/legal.ts";
import { emptyTaste } from "../src/lib/taste.ts";
import type { Garment, Season, StyleFamily } from "../src/lib/types.ts";

const FAMILIES: StyleFamily[] = ["streetwear", "preppy", "modern", "workwear", "tailored"];
const CLOCK = "2026-11-14";

function load(url: URL): Garment[] {
  return livePool(JSON.parse(readFileSync(url, "utf8")) as Garment[]);
}

function pageCards(garments: Garment[], family: StyleFamily, season: Season, weatherF: number): { cards: Garment[][]; supply: number; supplyLooks: Garment[][] } {
  const taste = emptyTaste();
  const rotation = emptyRotation();
  const conditions = { highF: weatherF, wet: false, windy: false };
  const pin = sittingPieceId(garments);
  const built = weekRotationRow(garments, { occasion: family, season, weatherF, conditions, taste, rotation, cap: 8, today: CLOCK, pin });
  const owned = new Set(garments.map((g) => g.id));
  const weekLooks = capScreenLooks(realWeekLooks(looksFromRows(built.looks, family, built.demoted), owned));
  const byId = new Map(garments.map((g) => [g.id, g]));
  const pieces = (ids: readonly string[]) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  const leadIds = weekLooks.map((look) => weekLeadPiece(pieces(look.garmentIds))?.id).filter((id): id is string => Boolean(id));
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
  let supply = 0;
  let supplyLooks: Garment[][] = [];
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
      { f: weatherF, label: "Lookbook", code: 0, measured: true, highF: weatherF, wet: false, windy: false },
      { season, taste, seed: [...weekPieces, ...idea], widen: true, color: null },
    );
    supply = supplied.looks.length;
    supplyLooks = supplied.looks;
    for (const look of supplied.looks) push(look);
  }
  return { cards, supply, supplyLooks };
}

function fingerprint(cards: Garment[][]): string {
  return cards.map((look) => look.map((g) => g.id).sort().join(".")).join("|");
}

const closets = [
  ["oct", load(new URL("../src/lib/__fixtures__/engine-garments.json", import.meta.url))],
  ["nov14", load(new URL("../src/lib/__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url))],
] as const;
const climates = [
  ["fall", 58],
  ["summer", 82],
] as const;

for (const [name, garments] of closets) {
  const twins = twinGroups(garments);
  for (const [season, weatherF] of climates) {
    for (const family of FAMILIES) {
      const built = pageCards(garments, family, season as Season, weatherF);
      const cards = built.cards;
      const book = selectBook(cards, { season, weatherF, occasion: family, pool: garments, conditions: { highF: weatherF, wet: false, windy: false }, max: 5, supply: built.supplyLooks });
      const heroes = new Set(book.looks.map((look) => { const lead = leadPiece(look); return lead ? twins.key(lead) : ""; }));
      let hits = 0;
      for (const look of book.looks) {
        const found = ruleHits(look, { occasion: family, season, weatherF, pool: garments });
        hits += found.hard.length + found.soft.length;
      }
      console.log(`${name} ${season} ${weatherF} ${family} supply=${built.supply} cards=${cards.length} looks=${book.looks.length} heroes=${heroes.size} hits=${hits} shortBy=${book.shortBy} fp=${fingerprint(cards)}`);
    }
  }
}
