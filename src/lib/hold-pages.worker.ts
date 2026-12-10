/**
 * One lookbook session in its own process, so the pairability cache starts empty.
 * The hold-pages test spawns this for the default draw: no partner-hold flag.
 * A row is the week row, when it has cards, plus every idea row that has cards.
 */
import { rotationEligible, rowWays, twinGroups, visibleDetectors, weekRotationRow } from "./detectors.ts";
import { advanceRotation, emptyRotation, type Rotation } from "./rotation.ts";
import { testCloset } from "./__fixtures__/snapshot.ts";
import type { Garment, Occasion, Season } from "./types.ts";

const CLOSET: Garment[] = testCloset;
const KEY = new Map(CLOSET.map((g) => [g.id, twinGroups(CLOSET).key(g)]));
const TODAY = "2026-10-14";
const PAGES = 6;
const occasion = process.argv[2] as Occasion;
const season = process.argv[3] as Season;

const closet = CLOSET.map((g) => g.id);
const eligible = rotationEligible(CLOSET, season).map((g) => g.id);
let rotation: Rotation = emptyRotation();
let stuck = new Set<string>();
const cards: number[] = [];
const rows: number[] = [];
for (let n = 1; n <= PAGES; n += 1) {
  const week = weekRotationRow(CLOSET, { occasion, season, rotation, cap: 8, today: TODAY, stuck });
  stuck = new Set(week.unpairable.map((g) => g.id));
  rotation = advanceRotation(rotation, {
    page: week.looks.map((look) => look.map((g) => g.id)),
    closet,
    eligible,
    stuck,
    alike: KEY,
  }).next;
  const ways = rowWays(visibleDetectors(CLOSET, { occasion, season }), CLOSET, {
    occasion,
    season,
    salt: n - 1,
    onScreen: week.looks.flat().map((g) => g.id),
    leadIds: week.leads,
    today: TODAY,
    rotation,
    stuck,
  });
  const idea = ways.filter((way) => (way.looks[occasion] ?? []).length > 0);
  const ideaCards = idea.reduce((sum, way) => sum + (way.looks[occasion] ?? []).length, 0);
  cards.push(week.looks.length + ideaCards);
  rows.push((week.looks.length > 0 ? 1 : 0) + idea.length);
  rotation = advanceRotation(rotation, {
    page: idea.flatMap((way) => (way.looks[occasion] ?? []).map((look) => look.map((g) => g.id))),
    closet,
    eligible,
    stuck,
    alike: KEY,
  }).next;
}
console.log(JSON.stringify({ cards, rows }));
