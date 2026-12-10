/**
 * Book supply. Widening is an option on the book only. A stored category of
 * "other" is not a hero or a partner. Mild winter uses the fall warmth target.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bookSupply } from "./lookbook-supply.ts";
import { seasonFails, slotOf } from "./style.ts";
import { isPlainTee, lookFitsFamily, pieceCanJoin } from "./style-family.ts";
import type { Garment } from "./types.ts";

function piece(partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["spring", "summer", "fall", "winter"],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-09-12T12:00:00.000Z",
    ...partial,
  };
}

const henley = piece({ id: "g_henley", name: "light blue henley", category: "top", subtype: "henley" });
const trousers = piece({ id: "g_trousers", name: "beige trousers", category: "bottom", subtype: "trousers", material: "cotton" });
const loafers = piece({ id: "g_loafers", name: "brown loafers", category: "footwear", subtype: "loafers", material: "leather" });
const blazer = piece({ id: "g_blazer", name: "navy blazer", category: "outerwear", subtype: "blazer", material: "wool", warmth: 2 });
const other = piece({ id: "g_other", name: "Cream knit", category: "other", subtype: "knit" });

describe("book supply", () => {
  it("a mild winter uses the fall warmth target, and a colder high does not", () => {
    assert.equal(seasonFails([blazer], "winter", 58, undefined, 60).includes("WARMTH-FIT"), false);
    assert.equal(seasonFails([blazer], "winter", 58).includes("WARMTH-FIT"), false);
    assert.equal(seasonFails([blazer], "winter", 44, undefined, 44).includes("WARMTH-FIT"), true);
    assert.equal(seasonFails([blazer], "winter", 44).includes("WARMTH-FIT"), true);
    assert.equal(seasonFails([blazer], "fall", 50).includes("WARMTH-FIT"), false);
  });

  it("a plain tee is a Modern or Workwear piece only when the book asks", () => {
    const look = [henley, trousers, loafers];
    assert.equal(isPlainTee(henley), true);
    assert.equal(lookFitsFamily(look, "modern", slotOf, 70), false);
    assert.equal(lookFitsFamily(look, "modern", slotOf, 70, { widen: true }), true);
    assert.equal(lookFitsFamily(look, "workwear", slotOf, 50), false);
    assert.equal(pieceCanJoin(henley, "modern", "top", 70), false);
    assert.equal(pieceCanJoin(henley, "modern", "top", 70, { widen: true }), true);
    assert.equal(pieceCanJoin(henley, "workwear", "top", 50, { widen: true }), true);
    assert.equal(pieceCanJoin(trousers, "preppy", "bottom", 60), false);
    assert.equal(pieceCanJoin(trousers, "preppy", "bottom", 60, { widen: true }), true);
    assert.equal(lookFitsFamily(look, "modern", slotOf, 70), false);
  });

  it("drops a stored category of other from the book", () => {
    const weather = { f: 70, label: "x", code: 0, measured: true as const, highF: 70 };
    const book = bookSupply([henley, trousers, loafers, other], "modern", weather, {
      season: "fall",
      maxTries: 0,
      widen: true,
      seed: [[henley, trousers, loafers, other]],
    });
    assert.equal(book.looks.some((look) => look.some((g) => g.id === other.id || g.category === "other")), false);
  });
});
