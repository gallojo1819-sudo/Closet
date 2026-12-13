/**
 * Every type tile is a string the rules already recognise. No closet write.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const { TYPE_TILES, TYPE_CATEGORIES } = await import("./type-tiles.ts");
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
const { isKnitTop, isShirtLike } = await import("./tuck.ts");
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

function recognised(g: Garment): boolean {
  return Boolean(
    isHoodie(g) ||
      isSweatshirt(g) ||
      isPlainTee(g) ||
      isCollaredShirt(g) ||
      isFineKnit(g) ||
      isZipLayer(g) ||
      isFlannel(g) ||
      isWorkwearTop(g) ||
      isBlazer(g) ||
      isColdDressJacket(g) ||
      isJeans(g) ||
      isChinos(g) ||
      isCords(g) ||
      isCleanTrouser(g) ||
      isTrackPant(g) ||
      isLoafer(g) ||
      isSneaker(g) ||
      isKnitTop(g) ||
      isShirtLike(g) ||
      defaultFamilySlot(g) ||
      notesWantGurkha(g.subtype) ||
      notesWantGurkha(g.name),
  );
}

describe("TYPE_TILES", () => {
  it("Top then Sweater is category top and subtype sweater", () => {
    const top = TYPE_CATEGORIES.find((item) => item.label === "Top");
    const sweater = TYPE_TILES.top.find((item) => item.label === "Sweater");
    assert.equal(top?.value, "top");
    assert.equal(sweater?.value, "sweater");
  });

  it("every subtype tile is recognised by an existing classifier", () => {
    for (const category of TYPE_CATEGORIES) {
      for (const tile of TYPE_TILES[category.value]) {
        const g = piece(category.value, tile.value);
        assert.equal(recognised(g), true, `${category.value} ${tile.value}`);
      }
    }
  });
});
