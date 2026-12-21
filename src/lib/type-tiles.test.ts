/**
 * Every type tile hits a specific classifier. No closet write.
 */
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const { TYPE_TILES, TYPE_CATEGORIES, tileFor, tilesForMode, categoriesForMode } = await import("./type-tiles.ts");
const { notesWantGurkha } = await import("./describe.ts");
const {
  defaultFamilySlot,
  isBlazer,
  isChinos,
  isCleanTrouser,
  isColdDressJacket,
  isCollaredShirt,
  isCords,
  isFineKnit,
  isFlannel,
  isHoodie,
  isJeans,
  isLoafer,
  isPlainTee,
  isSneaker,
  isSweatshirt,
  isTrackPant,
  isWorkwearTop,
  isZipLayer,
} = await import("./style-family.ts");
const { isKnitTop } = await import("./tuck.ts");
import type { Category, Garment } from "./types.ts";

function piece(category: Category, subtype: string): Garment {
  return {
    id: "g_tile",
    name: subtype,
    category,
    subtype,
    colors: [],
    material: "",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

/** A word the engine already routes, checked with the category cleared so the fallback cannot pass it. */
function wordSlot(g: Garment, slot: string) {
  assert.equal(defaultFamilySlot({ ...g, category: "other" }), slot, g.subtype);
}

const HITS: Record<string, (g: Garment) => void> = {
  "top|shirt": (g) => assert.equal(isCollaredShirt(g), true),
  "top|oxford": (g) => assert.equal(isCollaredShirt(g), true),
  "top|dress shirt": (g) => assert.equal(isCollaredShirt(g), true),
  "top|polo": (g) => assert.equal(isCollaredShirt(g), true),
  "top|tee": (g) => assert.equal(isPlainTee(g), true),
  "top|sweater": (g) => assert.equal(isFineKnit(g), true),
  "top|knit": (g) => assert.equal(isFineKnit(g), true),
  "top|cardigan": (g) => assert.equal(isKnitTop(g), true),
  "top|zip sweater": (g) => assert.equal(isZipLayer(g), true),
  "top|half-zip sweater": (g) => {
    assert.equal(isFineKnit(g), true);
    assert.equal(isZipLayer(g), true);
  },
  "top|hoodie": (g) => assert.equal(isHoodie(g), true),
  "top|sweatshirt": (g) => assert.equal(isSweatshirt(g), true),
  "top|flannel": (g) => assert.equal(isFlannel(g), true),
  "top|denim shirt": (g) => assert.equal(isWorkwearTop(g), true),
  "top|camp shirt": (g) => assert.equal(isCollaredShirt(g), true),
  "outerwear|blazer": (g) => assert.equal(isBlazer(g), true),
  "outerwear|jacket": (g) => wordSlot(g, "outerwear"),
  "outerwear|field jacket": (g) => assert.equal(isColdDressJacket(g), true),
  "outerwear|chore jacket": (g) => wordSlot(g, "outerwear"),
  "outerwear|bomber": (g) => wordSlot(g, "outerwear"),
  "outerwear|overcoat": (g) => assert.equal(defaultFamilySlot(g), "outerwear"),
  "outerwear|vest": (g) => wordSlot(g, "top"),
  "outerwear|cardigan": (g) => assert.equal(isKnitTop(g), true),
  "bottom|trousers": (g) => assert.equal(isCleanTrouser(g), true),
  "bottom|chinos": (g) => assert.equal(isChinos(g), true),
  "bottom|jeans": (g) => assert.equal(isJeans(g), true),
  "bottom|cords": (g) => assert.equal(isCords(g), true),
  "bottom|shorts": (g) => wordSlot(g, "bottom"),
  "bottom|track pants": (g) => assert.equal(isTrackPant(g), true),
  "bottom|gurkha": (g) => assert.equal(notesWantGurkha(g.subtype), true),
  "footwear|loafers": (g) => assert.equal(isLoafer(g), true),
  "footwear|sneakers": (g) => assert.equal(isSneaker(g), true),
  "footwear|boots": (g) => wordSlot(g, "footwear"),
  "footwear|mules": (g) => wordSlot(g, "footwear"),
};

describe("TYPE_TILES", () => {
  it("Top then Sweater is category top and subtype sweater", () => {
    const top = TYPE_CATEGORIES.find((item) => item.label === "Top");
    const sweater = TYPE_TILES.top.find((item) => item.label === "Sweater");
    const knit = TYPE_TILES.top.find((item) => item.label === "Knit");
    const cardigan = TYPE_TILES.top.find((item) => item.label === "Cardigan");
    const half = TYPE_TILES.top.find((item) => item.label === "Half-zip");
    assert.equal(top?.value, "top");
    assert.equal(sweater?.value, "sweater");
    assert.equal(knit?.value, "knit");
    assert.equal(cardigan?.value, "cardigan");
    assert.equal(half?.value, "half-zip sweater");
  });

  it("each subtype tile hits its classifier", () => {
    for (const category of TYPE_CATEGORIES) {
      for (const tile of TYPE_TILES[category.value]) {
        const key = `${category.value}|${tile.value}`;
        const hit = HITS[key];
        assert.ok(hit, `missing classifier for ${key}`);
        hit(piece(category.value, tile.value));
      }
    }
  });

  it("a stored half-zip sweater keeps fine knit and zip layer on the Half-zip tile", () => {
    const stored = piece("top", "half-zip sweater");
    const tile = TYPE_TILES.top.find((item) => item.label === "Half-zip");
    assert.equal(tile?.value, stored.subtype);
    const tapped = piece("top", tile?.value ?? "");
    assert.equal(isFineKnit(stored), true);
    assert.equal(isZipLayer(stored), true);
    assert.equal(isFineKnit(tapped), isFineKnit(stored));
    assert.equal(isZipLayer(tapped), isZipLayer(stored));
  });

  it("synonyms light a tile and this module never calls updateGarment", () => {
    assert.equal(tileFor("top", "oxford shirt"), "oxford");
    assert.equal(tileFor("top", "t-shirt"), "tee");
    assert.equal(tileFor("top", "flannel shirt"), "flannel");
    assert.equal(tileFor("top", "half-zip sweater"), "half-zip sweater");
    assert.equal(tileFor("top", "button-up"), "shirt");
    assert.equal(tileFor("outerwear", "bomber jacket"), "bomber");
    assert.equal(tileFor("top", "gurkha trousers"), null);
    const src = readFileSync(new URL("./type-tiles.ts", import.meta.url), "utf8");
    assert.equal(src.includes("updateGarment"), false);
  });

  it("mens tiles match today, and womens and both add the new words", () => {
    assert.deepEqual(tilesForMode("top", "mens"), TYPE_TILES.top);
    assert.deepEqual(categoriesForMode("mens"), TYPE_CATEGORIES);
    assert.deepEqual(categoriesForMode("womens"), TYPE_CATEGORIES);
    const womensTop = tilesForMode("top", "womens").map((tile) => tile.value);
    assert.ok(womensTop.includes("blouse") && womensTop.includes("camisole") && womensTop.includes("bodysuit") && womensTop.includes("tank top"));
    const womensShoes = tilesForMode("footwear", "womens").map((tile) => tile.value);
    assert.deepEqual(womensShoes, ["loafers", "ballet flats", "heels", "ankle boots", "knee-high boots", "sandals", "sneakers", "boots"]);
    const womensDress = tilesForMode("dress", "womens").map((tile) => tile.label);
    assert.deepEqual(womensDress, ["Dress", "Midi dress", "Maxi dress", "Mini dress", "Jumpsuit", "Romper"]);
    const bothShoes = tilesForMode("footwear", "both").map((tile) => tile.value);
    assert.equal(bothShoes[0], "loafers");
    assert.ok(bothShoes.includes("mules"));
    assert.ok(bothShoes.includes("ballet flats"));
    assert.equal(tileFor("dress", "midi dress", "womens"), "midi dress");
    assert.equal(tileFor("dress", "midi dress", "mens"), null);
  });
});
