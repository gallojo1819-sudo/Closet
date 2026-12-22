import { describe, expect, it } from "vitest";
import { liveSnapshot, LIVE_SNAPSHOT_COUNT } from "../__fixtures__/snapshot.ts";
import type { Garment } from "../types.ts";
import { candidateFromTag } from "./candidate.ts";
import { NOTHING_DOES_THIS_JOB } from "./copy.ts";
import { jobKeyOf, overlapOf } from "./overlap.ts";

function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "knit",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: [],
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

function navyKnitCandidate() {
  return candidateFromTag(
    {
      name: "navy knit",
      category: "top",
      subtype: "knit",
      colors: ["navy"],
      material: "knit",
      brand: "Hidden Maker",
      fit: "regular",
      formality: 2,
      warmth: 3,
    },
    "data:image/jpeg;base64,xx",
    "2026-10-14T12:00:00.000Z",
  );
}

describe("overlap copy", () => {
  it("uses the snapshot closet and never puts the tag brand on the piece", () => {
    expect(LIVE_SNAPSHOT_COUNT).toBe(liveSnapshot.length);
    const candidate = navyKnitCandidate();
    expect(candidate.piece.brand).toBe("");
    expect(candidate.tagBrand).toBe("Hidden Maker");
    expect(candidate.piece.id.startsWith("buy-check:")).toBe(true);
  });

  it("says 3 navy knits on a snapshot-derived rack", () => {
    const base = liveSnapshot.find((g) => g.id === "g_d1awqw83gd3c")!;
    expect(jobKeyOf(base).kind).toBe("knit");
    expect(jobKeyOf(base).color).toBe("navy");
    const rack = [
      { ...base, id: "g_navy_knit_a" },
      { ...base, id: "g_navy_knit_b", name: "navy crewneck sweater" },
      { ...base, id: "g_navy_knit_c", name: "navy cardigan", subtype: "cardigan" },
      ...liveSnapshot.filter((g) => jobKeyOf(g).kind !== "knit" || jobKeyOf(g).color !== "navy"),
    ];
    const overlap = overlapOf(navyKnitCandidate(), rack, "mens");
    expect(overlap.same).toHaveLength(3);
    expect(overlap.line).toBe("You already have 3 navy knits that do this job.");
    expect(overlap.same.map((g) => g.id)).toEqual(["g_navy_knit_a", "g_navy_knit_b", "g_navy_knit_c"]);
  });

  it("uses the singular for one match", () => {
    const rack = [
      piece({ id: "g_one", name: "navy sweater", category: "top", subtype: "sweater" }),
      piece({ id: "g_shoe", name: "brown loafers", category: "footwear", subtype: "loafer", colors: ["brown"], material: "suede" }),
    ];
    const overlap = overlapOf(navyKnitCandidate(), rack, "mens");
    expect(overlap.line).toBe("You already have 1 navy knit that does this job.");
  });

  it("says nothing when the job is new", () => {
    const rack = [
      piece({ id: "g_shoe", name: "brown loafers", category: "footwear", subtype: "loafer", colors: ["brown"], material: "suede" }),
    ];
    const overlap = overlapOf(navyKnitCandidate(), rack, "mens");
    expect(overlap.line).toBe(NOTHING_DOES_THIS_JOB);
    expect(overlap.same).toHaveLength(0);
  });

  it("keeps close colours on a secondary line and out of the count", () => {
    const rack = [
      piece({ id: "g_grey", name: "grey knit sweater", category: "top", subtype: "sweater", colors: ["grey"] }),
      piece({ id: "g_cream", name: "cream cable-knit sweater", category: "top", subtype: "sweater", colors: ["cream"] }),
    ];
    const overlap = overlapOf(navyKnitCandidate(), rack, "mens");
    expect(overlap.same).toHaveLength(0);
    expect(overlap.close).toHaveLength(2);
    expect(overlap.line).toBe(NOTHING_DOES_THIS_JOB);
    expect(overlap.closeLine).toBe("You also have 2 knits in other colours.");
  });

  it("treats burgundy and wine as one family, and grey as different from black", () => {
    const wine = candidateFromTag(
      {
        name: "wine loafers",
        category: "footwear",
        subtype: "loafer",
        colors: ["wine"],
        material: "leather",
        brand: "",
        fit: "regular",
        formality: 3,
        warmth: 2,
      },
      "data:image/jpeg;base64,xx",
    );
    const rack = [
      piece({
        id: "g_burg",
        name: "burgundy loafers",
        category: "footwear",
        subtype: "loafer",
        colors: ["burgundy"],
        material: "leather",
      }),
      piece({
        id: "g_black",
        name: "black loafers",
        category: "footwear",
        subtype: "loafer",
        colors: ["black"],
        material: "leather",
      }),
    ];
    const overlap = overlapOf(wine, rack, "mens");
    expect(overlap.same.map((g) => g.id)).toEqual(["g_burg"]);
    expect(overlap.close.map((g) => g.id)).toEqual(["g_black"]);
  });
});
