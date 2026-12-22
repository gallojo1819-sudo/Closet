import { describe, expect, it } from "vitest";
import { liveSnapshot } from "../__fixtures__/snapshot.ts";
import { ruleFails } from "../stylist/legal.ts";
import { anchorLookOk, isFlannelPiece, isHeavyCable, isLinenPiece, isBlazerPiece } from "../style.ts";
import { mapOccasion, type Garment, type Season } from "../types.ts";
import { candidateFromTag, manualCandidate } from "./candidate.ts";
import { BUY_CHECK_ID_PREFIX } from "./candidate.ts";
import { buyCheckOutfits } from "./outfits.ts";
import { ownedPool } from "./overlap.ts";
import { assembleBuyCheck } from "./check.ts";
import { gapMatch, verdictOf } from "./verdict.ts";
import { overlapOf } from "./overlap.ts";

const TODAY = "2026-10-14";

function fromOwned(g: Garment, over: Partial<Garment> = {}) {
  const piece: Garment = {
    ...g,
    ...over,
    id: `${BUY_CHECK_ID_PREFIX}${g.id}`,
    brand: "",
    demo: false,
    archived: false,
  };
  return { piece, imageSrc: piece.imageSrc || "/x.jpg", tagBrand: "" };
}

function assertLooks(
  candidateId: string,
  garments: Garment[],
  result: ReturnType<typeof buyCheckOutfits>,
  wardrobe: "mens" | "womens" | "both",
  season?: Season,
) {
  const owned = new Set(ownedPool(garments).map((g) => g.id));
  expect(result.looks.length).toBeLessThanOrEqual(3);
  expect(result.looks.length).toBe(result.piecesByLook.length);
  for (let i = 0; i < result.looks.length; i++) {
    const look = result.looks[i]!;
    const pieces = result.piecesByLook[i]!;
    expect(look.garmentIds).toContain(candidateId);
    expect(anchorLookOk(pieces.find((p) => p.id === candidateId)!, pieces)).toBe(true);
    for (const id of look.garmentIds) {
      if (id === candidateId) continue;
      expect(owned.has(id)).toBe(true);
      expect(id.startsWith(BUY_CHECK_ID_PREFIX)).toBe(false);
    }
    const pool = [...ownedPool(garments), pieces.find((p) => p.id === candidateId)!];
    expect(
      ruleFails(pieces, {
        occasion: mapOccasion(look.occasion),
        season,
        wardrobe: wardrobe === "mens" ? undefined : wardrobe,
        pool,
      }),
    ).toEqual([]);
    const linen = pieces.some(isLinenPiece);
    const flannel = pieces.some(isFlannelPiece);
    expect(linen && flannel).toBe(false);
  }
}

describe("buy check outfits", () => {
  it("loafers get outfits in every season", () => {
    const loafer = liveSnapshot.find((g) => /loafer/i.test(g.name))!;
    const candidate = fromOwned(loafer, { name: "brown leather loafers", colors: ["brown"], subtype: "loafer" });
    for (const season of ["fall", "winter", "spring", "summer"] as const) {
      const result = buyCheckOutfits(candidate, liveSnapshot, { wardrobe: "mens", season, today: TODAY });
      expect(result.looks.length, season).toBeGreaterThan(0);
      assertLooks(candidate.piece.id, liveSnapshot, result, "mens", season);
    }
  });

  it("jeans looks only keep a sport coat when the rules allow it", () => {
    const jeans = liveSnapshot.find((g) => /jeans/i.test(g.name) && !/distressed/i.test(g.name))!;
    const candidate = fromOwned(jeans);
    const result = buyCheckOutfits(candidate, liveSnapshot, { wardrobe: "mens", season: "fall", today: TODAY });
    assertLooks(candidate.piece.id, liveSnapshot, result, "mens", "fall");
    for (const pieces of result.piecesByLook) {
      const blazer = pieces.find(isBlazerPiece);
      if (!blazer) continue;
      expect(
        ruleFails(pieces, { occasion: "weekend", season: "fall", pool: [...ownedPool(liveSnapshot), candidate.piece] }),
      ).toEqual([]);
    }
  });

  it("never returns linen with flannel", () => {
    const linen = liveSnapshot.find((g) => isLinenPiece(g) && g.category === "top")!;
    const candidate = fromOwned(linen);
    const result = buyCheckOutfits(candidate, liveSnapshot, { wardrobe: "mens", season: "summer", today: TODAY });
    assertLooks(candidate.piece.id, liveSnapshot, result, "mens", "summer");
  });

  it("never puts a chunky cable under a sport coat candidate", () => {
    const blazer = liveSnapshot.find((g) => g.id === "g_5josnvyoi4z9")!;
    const candidate = fromOwned(blazer);
    const result = buyCheckOutfits(candidate, liveSnapshot, { wardrobe: "mens", season: "fall", today: TODAY });
    assertLooks(candidate.piece.id, liveSnapshot, result, "mens", "fall");
    for (const pieces of result.piecesByLook) {
      expect(pieces.some((p) => isHeavyCable(p) && p.id !== candidate.piece.id)).toBe(false);
    }
  });

  it("womens dress returns one-piece looks; mens is not checked; both follows womens", () => {
    const dress = manualCandidate({ name: "navy midi dress", category: "dress" }, "/dress.jpg");
    dress.piece.subtype = "midi dress";
    dress.piece.colors = ["navy"];
    const womens = buyCheckOutfits(dress, liveSnapshot, { wardrobe: "womens", season: "fall", today: TODAY });
    expect(womens.looks.length).toBeGreaterThan(0);
    assertLooks(dress.piece.id, liveSnapshot, womens, "womens", "fall");
    for (const pieces of womens.piecesByLook) {
      expect(pieces.some((p) => p.id === dress.piece.id)).toBe(true);
      expect(pieces.some((p) => p.category === "footwear" || /loafer|sneaker|boot|mule/i.test(p.name))).toBe(true);
    }
    const mens = assembleBuyCheck(dress, liveSnapshot, { wardrobe: "mens", season: "fall", today: TODAY });
    expect(mens.verdict.headline).toBe("Not checked");
    const both = buyCheckOutfits(dress, liveSnapshot, { wardrobe: "both", season: "fall", today: TODAY });
    expect(both.looks.length).toBeGreaterThan(0);
    assertLooks(dress.piece.id, liveSnapshot, both, "both", "fall");
  });

  it("khaki chino Buy names the gap when an outfit exists", () => {
    const kept = liveSnapshot.filter((g) => {
      if (g.category !== "bottom" && !/chino|jean|trouser|short/i.test(`${g.name} ${g.subtype}`)) return true;
      return !g.colors.some((c) => /olive|khaki|forest/i.test(c));
    });
    const navy = liveSnapshot.find((g) => g.id === "g_d1awqw83gd3c")!;
    const rack = [...kept];
    while (rack.filter((g) => g.colors.includes("navy") && /knit|sweater|cardigan/i.test(`${g.name} ${g.subtype}`)).length < 4) {
      rack.push({ ...navy, id: `g_navy_extra_${rack.length}` });
    }
    const chino = candidateFromTag(
      {
        name: "khaki chino",
        category: "bottom",
        subtype: "chino",
        colors: ["khaki"],
        material: "cotton",
        brand: "",
        fit: "regular",
        formality: 3,
        warmth: 2,
      },
      "/chino.jpg",
    );
    const outfits = buyCheckOutfits(chino, rack, { wardrobe: "mens", season: "fall", today: TODAY });
    const overlap = overlapOf(chino, rack, "mens");
    const gap = gapMatch(chino, rack, "mens");
    expect(gap?.title).toBe("Khaki chino");
    if (outfits.looks.length >= 1 && overlap.same.length <= 1) {
      const verdict = verdictOf({
        candidate: chino,
        overlap,
        outfits,
        gap,
        wardrobe: "mens",
        garments: rack,
      });
      expect(verdict.headline).toBe("Buy — fills a real gap");
      expect(verdict.why).toContain("Khaki chino");
    } else {
      expect(outfits.looks.length).toBeGreaterThan(0);
    }
  });

  it("midi dress Buy names the gap under womens", () => {
    const dress = candidateFromTag(
      {
        name: "navy midi dress",
        category: "dress",
        subtype: "midi dress",
        colors: ["navy"],
        material: "cotton",
        brand: "",
        fit: "regular",
        formality: 3,
        warmth: 2,
        cutLength: "regular",
      },
      "/dress.jpg",
    );
    const outfits = buyCheckOutfits(dress, liveSnapshot, { wardrobe: "womens", season: "fall", today: TODAY });
    const overlap = overlapOf(dress, liveSnapshot, "womens");
    const gap = gapMatch(dress, liveSnapshot, "womens");
    expect(gap?.title).toBe("Midi dress");
    expect(outfits.looks.length).toBeGreaterThan(0);
    expect(overlap.same.length).toBeLessThanOrEqual(1);
    const verdict = verdictOf({
      candidate: dress,
      overlap,
      outfits,
      gap,
      wardrobe: "womens",
      garments: liveSnapshot,
    });
    expect(verdict.headline).toBe("Buy — fills a real gap");
    expect(verdict.why).toContain("Midi dress");
  });
});
