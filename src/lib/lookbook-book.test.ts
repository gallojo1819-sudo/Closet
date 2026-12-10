/**
 * The chapter picker. It only chooses among looks the page already has.
 * No network. The fixture pass dresses each family the way the Lookbook does,
 * then checks the book.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { capScreenLooks, colorFamily, renderedSectionLooks, rowWays, twinGroups, visibleDetectors, weekRotationRow, type Way } from "./detectors.ts";
import { sittingPieceId } from "./gaps.ts";
import { weekLeadPiece } from "./look.ts";
import { collageSlots, leadPiece } from "./look-collage.ts";
import { bookCacheSize, clearAllBooks, clearFamily, getBook, putBook } from "./lookbook-book-cache.ts";
import { bookConcept, bookShortBy, selectBook, type BookOpts } from "./lookbook-book.ts";
import { looksFromRows, realWeekLooks } from "./lookbook.ts";
import { bookSupply } from "./lookbook-supply.ts";
import { isStyleFamily } from "./style-family.ts";
import { HOUSE_WORDS } from "./outfit-check.ts";
import { sneakerPiece } from "./outfit-rules.ts";
import { livePool } from "./rack.ts";
import { emptyRotation } from "./rotation.ts";
import { ruleHits } from "./stylist/legal.ts";
import { emptyTaste } from "./taste.ts";
import type { Garment, Look, Season, StyleFamily } from "./types.ts";

const FAMILIES: StyleFamily[] = ["streetwear", "preppy", "modern", "workwear", "tailored"];
const CLOCK = "2026-11-14";
const OCT = livePool(JSON.parse(readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8")) as Garment[]);
const NOV = livePool(JSON.parse(readFileSync(new URL("./__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8")) as Garment[]);

function pageCards(garments: Garment[], family: StyleFamily, season: Season, weatherF: number): { cards: Garment[][]; supply: number } {
  const taste = emptyTaste();
  const rotation = emptyRotation();
  const conditions = { highF: weatherF, wet: false, windy: false };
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
  let supply = 0;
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
    for (const look of supplied.looks) push(look);
  }
  return { cards, supply };
}

function slotId(look: readonly Garment[], slot: "bottom" | "shoes"): string {
  const piece = collageSlots([...look]).find((row) => row.slot === slot)?.g;
  return piece?.id ?? "";
}

function assertChapter(looks: Garment[][], garments: Garment[], opts: BookOpts, where: string) {
  assert.ok(looks.length <= 5, `${where} has ${looks.length}`);
  assert.equal(bookShortBy(looks.length), Math.max(0, 4 - looks.length));
  const twins = twinGroups(garments);
  const heroes = new Set<string>();
  const bottoms = new Map<string, number>();
  const shoes = new Map<string, number>();
  const colours = new Map<string, number>();
  for (const look of looks) {
    const hits = ruleHits(look, {
      occasion: opts.occasion ?? "weekday",
      season: opts.season,
      ...(opts.weatherF !== undefined ? { weatherF: opts.weatherF } : {}),
      pool: garments,
    });
    assert.deepEqual([...hits.hard, ...hits.soft], [], `${where} ${look.map((g) => g.id).join(",")}`);
    const hero = leadPiece(look);
    const key = hero ? twins.key(hero) : "";
    assert.equal(heroes.has(key), false, `${where} repeats ${key}`);
    heroes.add(key);
    const bottom = slotId(look, "bottom");
    const shoe = slotId(look, "shoes");
    const bottomKey = bottom ? twins.key(garments.find((g) => g.id === bottom) ?? look[0]!) : "";
    const shoeKey = shoe ? twins.key(garments.find((g) => g.id === shoe) ?? look[0]!) : "";
    if (bottomKey) bottoms.set(bottomKey, (bottoms.get(bottomKey) ?? 0) + 1);
    if (shoeKey) shoes.set(shoeKey, (shoes.get(shoeKey) ?? 0) + 1);
    const lead = leadPiece(look);
    const colour = lead ? colorFamily(lead) ?? "" : "";
    if (colour) colours.set(colour, (colours.get(colour) ?? 0) + 1);
  }
  for (const [id, n] of bottoms) assert.ok(n <= 2, `${where} bottom ${id} × ${n}`);
  for (const [id, n] of shoes) assert.ok(n <= 2, `${where} shoe ${id} × ${n}`);
  for (const [id, n] of colours) assert.ok(n <= 2, `${where} colour ${id} × ${n}`);
  assert.equal(HOUSE_WORDS.test(bookConcept(looks)), false, bookConcept(looks));
}

describe("selectBook", () => {
  it("drops a repeat, a rule hit, and never pads", () => {
    const top = { id: "t", name: "Navy shirt", category: "top", subtype: "shirt", colors: ["navy"], material: "cotton", formality: 3, warmth: 2 } as Garment;
    const bottom = { id: "b", name: "Tan chinos", category: "bottom", subtype: "chino", colors: ["tan"], material: "cotton", formality: 3, warmth: 2 } as Garment;
    const shoe = { id: "s", name: "Brown loafers", category: "footwear", subtype: "loafer", colors: ["brown"], material: "leather", formality: 3, warmth: 2 } as Garment;
    const again = [top, bottom, shoe];
    const broken = [top];
    const book = selectBook([again, again, broken], { season: "fall", occasion: "preppy", max: 5 });
    assert.ok(book.looks.length <= 1);
    assert.equal(book.shortBy, Math.max(0, 4 - book.looks.length));
    const empty = selectBook([], { season: "fall", max: 5 });
    assert.deepEqual(empty.looks, []);
    assert.equal(empty.shortBy, 4);
  });

  it("is the same book on a second call", () => {
    const { cards } = pageCards(OCT, "preppy", "fall", 58);
    const opts = { season: "fall", weatherF: 58, occasion: "preppy", pool: OCT, max: 5 };
    const a = selectBook(cards, opts);
    const b = selectBook(cards, opts);
    assert.deepEqual(a.looks.map((look) => look.map((g) => g.id)), b.looks.map((look) => look.map((g) => g.id)));
    assert.equal(a.shortBy, b.shortBy);
  });
});

describe("chapter cache", () => {
  it("keeps twelve chapters and drops one family without the others", () => {
    clearAllBooks();
    const snap = { week: [] as Look[], ways: [] as Way[], shown: [] as Way[], book: [] as string[][], unpairable: [] as string[] };
    for (let i = 0; i < 13; i += 1) putBook(`streetwear:fall:${i}`, snap);
    assert.equal(bookCacheSize(), 12);
    assert.equal(getBook("streetwear:fall:0"), null);
    assert.ok(getBook("streetwear:fall:12"));
    putBook("preppy:fall:0", snap);
    clearFamily("streetwear");
    assert.equal(getBook("streetwear:fall:12"), null);
    assert.ok(getBook("preppy:fall:0"));
    clearAllBooks();
    assert.equal(bookCacheSize(), 0);
  });
});

describe("books on both closets", { timeout: 600_000 }, () => {
  const closets = [
    ["oct", OCT],
    ["nov14", NOV],
  ] as const;
  const climates = [
    ["fall", 58],
    ["winter", 44],
    ["summer", 82],
  ] as const;

  for (const [name, garments] of closets) {
    for (const [season, weatherF] of climates) {
      for (const family of FAMILIES) {
        it(`${name} ${family} ${season} ${weatherF}F`, () => {
          const built = pageCards(garments, family, season, weatherF);
          const cards = built.cards;
          const opts = { season, weatherF, occasion: family, pool: garments, conditions: { highF: weatherF, wet: false, windy: false }, max: 5 };
          const book = selectBook(cards, opts);
          assertChapter(book.looks, garments, opts, `${name} ${family} ${season}`);
          const again = selectBook(cards, opts);
          assert.deepEqual(again.looks.map((look) => look.map((g) => g.id)), book.looks.map((look) => look.map((g) => g.id)));
          /* Oct fall 58F. bookSupply is the #24 table. selectBook then keeps a
             shorter chapter: a shared shoe, bottom, or colour, and one Tailored
             look that still trips a rule. */
          if (name === "oct" && season === "fall" && weatherF === 58) {
            const supply = { streetwear: 4, preppy: 4, modern: 5, workwear: 5, tailored: 4 } as const;
            const chapter = { streetwear: 3, preppy: 4, modern: 5, workwear: 2, tailored: 3 } as const;
            assert.equal(built.supply, supply[family], `${family} supply`);
            assert.equal(book.looks.length, chapter[family], `${family} chapter`);
          }
        });
      }
    }
  }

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
    const opts = { season: "fall", weatherF: 58, occasion: "modern", pool: NOV, max: 5 };
    const times: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const start = performance.now();
      selectBook(input, opts);
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    const median = times[2] ?? 0;
    assert.ok(median <= 10, `median ${median.toFixed(2)}ms on ${input.length} cards`);
  });
});
