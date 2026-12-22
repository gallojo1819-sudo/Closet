import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dressThisPiece } from "./dress.ts";
import { pickDropIds, pickDropWith } from "./drop-pick.ts";
import { buildReshuffleRow, looksForHero, rackCanDress } from "./lookbook.ts";
import { bookSupply } from "./lookbook-supply.ts";
import { todaySuggestions } from "./today-suggest.ts";
import { livePool } from "./rack.ts";
import { passesRules } from "./stylist/legal.ts";
import { emptyTaste } from "./taste.ts";
import { planTrip, packingChecklist } from "./trip/trip-plan.ts";
import type { Garment, WeatherSnap } from "./types.ts";

const CLOSET = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8")) as Garment[],
);

function piece(partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: ["spring", "summer", "fall", "winter"],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-09-12T12:00:00.000Z",
    ...partial,
  };
}

const dressA = piece({ id: "g_dress_a", name: "navy midi dress", category: "dress", subtype: "midi dress", colors: ["navy"] });
const dressB = piece({ id: "g_dress_b", name: "black midi dress", category: "dress", subtype: "midi dress", colors: ["black"] });
const dressC = piece({ id: "g_dress_c", name: "grey midi dress", category: "dress", subtype: "midi dress", colors: ["grey"] });
const loafers = piece({
  id: "g_loafers_w",
  name: "brown loafers",
  category: "footwear",
  subtype: "loafers",
  material: "leather",
  colors: ["brown"],
  warmth: 2,
});
const flats = piece({
  id: "g_flats_w",
  name: "black ballet flats",
  category: "footwear",
  subtype: "ballet flats",
  material: "leather",
  colors: ["black"],
  warmth: 2,
});
const heels = piece({
  id: "g_heels_w",
  name: "black heels",
  category: "footwear",
  subtype: "heels",
  material: "leather",
  colors: ["black"],
  warmth: 2,
});
const trench = piece({
  id: "g_trench_w",
  name: "beige trench",
  category: "outerwear",
  subtype: "trench",
  material: "cotton",
  colors: ["beige"],
  warmth: 3,
});
const blouse = piece({ id: "g_blouse_w", name: "white blouse", category: "top", subtype: "blouse", colors: ["white"], warmth: 2 });
const skirt = piece({ id: "g_skirt_w", name: "navy midi skirt", category: "bottom", subtype: "midi skirt", colors: ["navy"] });
const shirt = piece({ id: "g_shirt_w", name: "light blue oxford", category: "top", subtype: "oxford", colors: ["light blue"] });
const trousers = piece({ id: "g_trousers_w", name: "navy trousers", category: "bottom", subtype: "trousers", colors: ["navy"] });

const fair: WeatherSnap = { f: 68, label: "Mild", code: 1 };
const ctx = { occasion: "weekend" as const, season: "fall" as const, weatherF: 68 };

describe("womenswear outfits", () => {
  it("mens and a missing mode keep the fixture pick", () => {
    const state = { garments: CLOSET, journal: [], drop: null, taste: emptyTaste() };
    const opts = { daily: { season: "fall" as const }, today: "2026-11-14", occasion: "weekday" as const };
    const absent = pickDropIds(state, opts);
    const mens = pickDropIds(state, { ...opts, wardrobe: "mens" });
    assert.deepEqual(mens.ids, absent.ids);
    assert.ok(absent.ids.length >= 3);
    const weather: WeatherSnap = { f: 62, label: "Mild", code: 1, measured: true, highF: 62 };
    const off = bookSupply(CLOSET, "modern", weather, { season: "fall", taste: emptyTaste(), widen: true });
    const onMens = bookSupply(CLOSET, "modern", weather, { season: "fall", taste: emptyTaste(), widen: true, wardrobe: "mens" });
    assert.deepEqual(
      onMens.looks.map((look) => look.map((g) => g.id)),
      off.looks.map((look) => look.map((g) => g.id)),
    );
  });

  it("a one-piece look passes, and a one-piece with a separate top fails", () => {
    const dressLoafers = passesRules([dressA, loafers], { ...ctx, wardrobe: "womens" });
    assert.deepEqual(dressLoafers.failed, [], dressLoafers.failed.join(","));
    const withTrench = passesRules([dressA, loafers, trench], { ...ctx, wardrobe: "womens" });
    assert.equal(withTrench.pass, true, withTrench.failed.join(","));
    const withBlouse = passesRules([dressA, blouse, loafers], { ...ctx, wardrobe: "both" });
    assert.equal(withBlouse.pass, false);
    assert.ok(withBlouse.failed.includes("SLOTS"));
    const bare = passesRules([dressA], { ...ctx, wardrobe: "womens" });
    assert.equal(bare.pass, false);
    assert.ok(bare.failed.includes("SLOTS"));
    const skirtLook = passesRules([blouse, skirt, flats], { ...ctx, wardrobe: "womens" });
    assert.equal(skirtLook.pass, true, skirtLook.failed.join(","));
    const mensDress = passesRules([dressA, loafers], { ...ctx, wardrobe: "mens" });
    assert.equal(mensDress.pass, false);
    assert.ok(mensDress.failed.includes("SLOTS"));
  });

  it("a dress closet dresses Today, Lookbook, Outfit with this, and a trip", () => {
    const closet = [dressA, dressB, dressC, loafers, flats, heels, trench];
    const today = pickDropWith(closet, fair, "weekend", {
      season: "fall",
      wardrobe: "womens",
      salt: 3,
      today: "2026-10-18",
    });
    assert.ok(today.ids.length >= 2, today.ids.join(","));
    assert.ok(today.ids.some((id) => id.startsWith("g_dress_")));
    assert.ok(today.ids.includes("g_loafers_w") || today.ids.includes("g_flats_w") || today.ids.includes("g_heels_w"));
    const book = bookSupply(closet, "modern", fair, { season: "fall", wardrobe: "womens", max: 3 });
    assert.ok(book.looks.length >= 1, "lookbook");
    assert.ok(book.looks.every((look) => look.some((g) => g.category === "dress")));
    const dressed = dressThisPiece({
      lockedIds: [dressA.id],
      garments: closet,
      occasion: "weekend",
      weather: fair,
      season: "fall",
      wardrobe: "womens",
      today: "2026-10-18",
    });
    assert.ok(dressed);
    assert.ok(dressed!.garmentIds.includes(dressA.id));
    assert.equal(dressed!.garmentIds.some((id) => id === skirt.id), false);
    const both = pickDropWith([dressA, shirt, trousers, loafers], fair, "weekend", {
      season: "fall",
      wardrobe: "both",
      salt: 1,
      today: "2026-10-18",
    });
    assert.ok(both.ids.length >= 2);
    const trip = planTrip(
      closet,
      { city: "Lisbon", startDate: "2026-10-18", days: 3, mix: "casual" },
      [
        { weather: fair, source: "forecast" },
        { weather: fair, source: "forecast" },
        { weather: fair, source: "forecast" },
      ],
      { ownerSeed: "beta", wardrobe: "womens" },
    );
    assert.equal("empty" in trip, false);
    if ("empty" in trip) return;
    assert.ok(trip.days.every((day) => day.ids.some((id) => id.startsWith("g_dress_"))));
    const list = packingChecklist(trip, closet, "womens");
    assert.ok(list.some((group) => group.title === "Dresses & jumpsuits"));
    const mensList = packingChecklist(trip, closet);
    assert.equal(mensList.some((group) => group.title === "Dresses & jumpsuits"), false);
    assert.ok(mensList.some((group) => group.title === "Tops"));
  });

  it("pack, this week, suggest, and looks with this follow the mode", () => {
    const closet = [dressA, dressB, dressC, loafers, flats, heels, trench];
    assert.equal(rackCanDress(closet), false);
    assert.equal(rackCanDress(closet, "mens"), false);
    assert.equal(rackCanDress(closet, "womens"), true);
    const pack = readFileSync(new URL("../components/trip/pack-page.tsx", import.meta.url), "utf8");
    assert.match(pack, /rackCanDress\(pool, womenswearOn\(wardrobe\) \? wardrobe : undefined\)/);
    assert.match(pack, /Add a dress or jumpsuit — or a top and bottom — plus shoes to plan a trip\./);
    assert.match(pack, /Add at least a top, a bottom and shoes to plan a trip\./);
    const suggest = todaySuggestions(
      { garments: closet, journal: [], drop: null, taste: emptyTaste() },
      { todayIds: [], occasion: "weekend", season: "fall", today: "2026-10-18", wardrobe: "womens" },
    );
    assert.ok(suggest.alternates.some((alt) => alt.ids.some((id) => id.startsWith("g_dress_"))));
    const mensSuggest = todaySuggestions(
      { garments: closet, journal: [], drop: null, taste: emptyTaste() },
      { todayIds: [], occasion: "weekend", season: "fall", today: "2026-10-18" },
    );
    assert.equal(mensSuggest.alternates.some((alt) => alt.ids.some((id) => id.startsWith("g_dress_"))), false);
    const week = buildReshuffleRow(closet, "weekday", { season: "fall", wardrobe: "womens", cap: 7, today: "2026-10-18" });
    assert.ok(week.length >= 1);
    assert.ok(week.every((look) => look.garmentIds.some((id) => id.startsWith("g_dress_"))));
    const mensWeek = buildReshuffleRow(closet, "weekday", { season: "fall", cap: 7, today: "2026-10-18" });
    assert.equal(mensWeek.length, 0);
    const hero = looksForHero(dressA, closet, { wardrobe: "womens", today: "2026-10-18", season: "fall" });
    assert.ok(hero.length >= 1);
    assert.ok(hero.every((look) => look.garmentIds.includes(dressA.id)));
    const mensHero = looksForHero(dressA, closet, { today: "2026-10-18" });
    assert.equal(mensHero.length, 0);
  });

  it("the tag prompt grows by one sentence only for womens and both", () => {
    const src = readFileSync(new URL("./ai.ts", import.meta.url), "utf8");
    assert.match(src, /wardrobeTagSuffix/);
    assert.match(src, /dresses, jumpsuits, rompers \(category dress\)/);
    assert.match(src, /GROUP_SCAN_PROMPT \+ wardrobeTagSuffix/);
    assert.equal(/\$\{WOMENSWEAR_TAG_SENTENCE\}/.test(src) || src.includes("wardrobeTagSuffix(data.wardrobe)"), true);
  });
});
