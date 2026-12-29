/**
 * Wall-clock budgets that used to sit in lookbook.test.ts. Budgets unchanged:
 * chapterVisible under 500 ms, reshuffle under 50 ms on the 144-like fixture.
 */
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { buildReshuffleRow, chapterVisible } from "./lookbook.ts";
import type { Garment, Look } from "./types.ts";

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-14T16:00:00.000Z") });

function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["fall"],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
}

describe("lookbook speed budgets", () => {
  it("chapterVisible stays under 500ms on a two-look closet", () => {
    const navyTop = piece({ id: "ox", name: "Navy oxford", category: "top", subtype: "oxford", colors: ["navy"] });
    const chino = piece({ id: "ch", name: "Khaki chino", category: "bottom", subtype: "chino", colors: ["khaki"] });
    const loafer = piece({ id: "lf", name: "Brown loafer", category: "footwear", subtype: "loafer", colors: ["brown"] });
    const oliveTop = piece({ id: "os", name: "Olive overshirt", category: "top", subtype: "overshirt", colors: ["olive"] });
    const garments = [navyTop, chino, loafer, oliveTop];
    const navy: Look = {
      id: "l_navy",
      name: "Navy office",
      occasion: "weekday",
      garmentIds: ["ox", "ch", "lf"],
      source: "ai",
      createdAt: "2026-09-01T00:00:00.000Z",
    };
    const olive: Look = {
      id: "l_olive",
      name: "Olive office",
      occasion: "weekday",
      garmentIds: ["os", "ch", "lf"],
      source: "ai",
      createdAt: "2026-09-01T00:00:00.000Z",
    };
    const started = Date.now();
    chapterVisible([navy, olive], garments, "weekday", { color: "navy", min: 1, pad: false });
    assert.ok(Date.now() - started < 500);
  });

  it("returns in <50ms on a 144-like fixture, length ≥3, never throws", () => {
    const g: Garment[] = [
      ...Array.from({ length: 70 }, (_, i) =>
        piece({
          id: `t${i}`,
          name: i % 4 === 0 ? `Polo ${i}` : `Oxford ${i}`,
          category: "top",
          subtype: i % 4 === 0 ? "polo" : "oxford",
        }),
      ),
      ...Array.from({ length: 40 }, (_, i) =>
        piece({
          id: `b${i}`,
          name: i % 2 ? `Jean ${i}` : `Trouser ${i}`,
          category: "bottom",
          subtype: i % 2 ? "jean" : "trouser",
        }),
      ),
      ...Array.from({ length: 24 }, (_, i) =>
        piece({
          id: `s${i}`,
          name: i % 2 ? `Sneaker ${i}` : `Loafer ${i}`,
          category: "footwear",
          subtype: i % 2 ? "sneaker" : "loafer",
        }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        piece({
          id: `o${i}`,
          name: i % 2 ? `Field ${i}` : `Blazer ${i}`,
          category: "outerwear",
          subtype: i % 2 ? "field jacket" : "blazer",
        }),
      ),
    ];
    assert.ok(g.length >= 144, `fixture ${g.length}`);
    buildReshuffleRow(g, "weekday", { salt: 2, cap: 6 });
    const t0 = Date.now();
    const row = buildReshuffleRow(g, "weekday", { salt: 3, cap: 6 });
    const ms = Date.now() - t0;
    assert.ok(ms < 50, `took ${ms}ms`);
    assert.ok(row.length >= 3, `length ${row.length}`);
  });
});
