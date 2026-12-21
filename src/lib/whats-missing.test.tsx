/**
 * What's Missing on the Closet page: a native details row, closed by default,
 * and nothing under 6 real pieces.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WhatsMissing } from "@/components/closet/whats-missing";
import type { Garment } from "./types.ts";

function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: ["fall"],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: false,
    archived: false,
    wornOn: ["2026-09-10"],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
}

function oxfordSix(): Garment[] {
  return [
    piece({ id: "k1", name: "Navy knit", category: "top", subtype: "knit", colors: ["navy"] }),
    piece({
      id: "b1",
      name: "Cream trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["cream"],
    }),
    piece({
      id: "s1",
      name: "Navy loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["navy"],
    }),
    piece({ id: "k2", name: "Cream knit", category: "top", subtype: "knit", colors: ["cream"] }),
    piece({ id: "k3", name: "Grey knit", category: "top", subtype: "knit", colors: ["grey"] }),
    piece({ id: "k4", name: "Olive knit", category: "top", subtype: "knit", colors: ["olive"] }),
  ];
}

describe("WhatsMissing", () => {
  it("renders nothing under 6 pieces or before hydrate", () => {
    const small = oxfordSix().slice(0, 5);
    expect(renderToStaticMarkup(<WhatsMissing garments={small} hydrated={true} />)).toBe("");
    expect(renderToStaticMarkup(<WhatsMissing garments={oxfordSix()} hydrated={false} />)).toBe("");
  });

  it("is a closed details row with no links or extra buttons", () => {
    const markup = renderToStaticMarkup(<WhatsMissing garments={oxfordSix()} hydrated={true} />);
    expect(markup).toContain('data-testid="whats-missing"');
    expect(markup).toContain("<details");
    expect(markup).not.toMatch(/<details[^>]*\sopen/);
    expect(markup).toMatch(/What(?:'|&#x27;)s Missing/);
    expect(markup).toContain("White oxford");
    expect(markup).toContain("Works with:");
    expect(markup).not.toMatch(/<a\b/i);
    expect(markup).not.toMatch(/href=/i);
    expect(markup).not.toMatch(/<button\b/i);
    expect(markup).not.toMatch(/\b(buy|shop|shopping|cart|price)\b/i);
    expect(markup).not.toMatch(/\b(score|rating|grade|percent)\b/i);
  });
});
