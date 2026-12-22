import { describe, expect, it } from "vitest";
import { liveSnapshot } from "../__fixtures__/snapshot.ts";
import { slotOf } from "../style.ts";
import type { Garment, Look } from "../types.ts";
import { whatsMissingShell } from "../whats-missing.ts";
import { candidateFromTag, manualCandidate } from "./candidate.ts";
import {
  ADD_MORE_PIECES,
  BUY_HEADLINE,
  MAYBE_NO_OUTFIT,
  MAYBE_NOT_GAP,
  MAYBE_OVERLAP,
  NOT_CHECKED,
  NOT_CHECKED_WHY,
  OVERLAP_ONLY,
  SKIP_HEADLINE,
} from "./copy.ts";
import { overlapOf, type Overlap } from "./overlap.ts";
import type { BuyOutfits } from "./outfits.ts";
import { gapMatch, verdictOf } from "./verdict.ts";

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

function overlap(partial: Partial<Overlap> & Pick<Overlap, "line">): Overlap {
  return { same: [], close: [], closeLine: null, ...partial };
}

function outfits(n: number): BuyOutfits {
  const looks: Look[] = Array.from({ length: n }, (_, i) => ({
    id: `look_${i}`,
    name: "Look",
    occasion: "weekend",
    garmentIds: ["buy-check:x", "g_top", "g_shoe"],
    source: "ai" as const,
    createdAt: "2026-10-14T12:00:00.000Z",
  }));
  return { looks, piecesByLook: looks.map(() => []) };
}

const knit = candidateFromTag(
  {
    name: "navy knit",
    category: "top",
    subtype: "knit",
    colors: ["navy"],
    material: "wool",
    brand: "",
    fit: "regular",
    formality: 2,
    warmth: 3,
  },
  "data:image/jpeg;base64,xx",
);

const six = [
  piece({ id: "a", name: "white oxford", category: "top", subtype: "oxford", colors: ["white"] }),
  piece({ id: "b", name: "navy trousers", category: "bottom", subtype: "trouser" }),
  piece({ id: "c", name: "brown loafers", category: "footwear", subtype: "loafer", colors: ["brown"] }),
  piece({ id: "d", name: "grey knit", category: "top", subtype: "knit", colors: ["grey"] }),
  piece({ id: "e", name: "navy field jacket", category: "outerwear", subtype: "field jacket" }),
  piece({ id: "f", name: "cream chinos", category: "bottom", subtype: "chinos", colors: ["cream"] }),
];

describe("verdict branches", () => {
  it("1. mens dress is not checked", () => {
    const dress = manualCandidate({ name: "navy midi dress", category: "dress" }, "data:image/jpeg;base64,xx");
    const v = verdictOf({
      candidate: dress,
      overlap: overlap({ line: "Nothing in your closet does this job." }),
      outfits: outfits(0),
      gap: null,
      wardrobe: "mens",
      garments: six,
    });
    expect(v.verdict).toBe("none");
    expect(v.headline).toBe(NOT_CHECKED);
    expect(v.why).toBe(NOT_CHECKED_WHY);
  });

  it("2. accessory is overlap only", () => {
    const belt = manualCandidate({ name: "navy belt", category: "accessory" }, "data:image/jpeg;base64,xx");
    const v = verdictOf({
      candidate: belt,
      overlap: overlap({ line: "Nothing in your closet does this job." }),
      outfits: outfits(0),
      gap: null,
      wardrobe: "mens",
      garments: six,
    });
    expect(v.headline).toBe(OVERLAP_ONLY);
    expect(v.why).toBe("Nothing in your closet does this job.");
  });

  it("3. gap with an outfit and at most one match is Buy", () => {
    const v = verdictOf({
      candidate: knit,
      overlap: overlap({ line: "Nothing in your closet does this job." }),
      outfits: outfits(2),
      gap: { title: "Khaki chino", body: "gap" },
      wardrobe: "mens",
      garments: six,
    });
    expect(v.verdict).toBe("buy");
    expect(v.headline).toBe(BUY_HEADLINE);
    expect(v.why).toContain("Khaki chino");
  });

  it("4. two same-job pieces is Skip", () => {
    const v = verdictOf({
      candidate: knit,
      overlap: overlap({
        same: [six[0]!, six[3]!],
        line: "You already have 2 navy knits that do this job.",
      }),
      outfits: outfits(1),
      gap: null,
      wardrobe: "mens",
      garments: six,
    });
    expect(v.headline).toBe(SKIP_HEADLINE);
  });

  it("5. one same-job piece with an outfit is Maybe overlaps", () => {
    const v = verdictOf({
      candidate: knit,
      overlap: overlap({
        same: [six[3]!],
        line: "You already have 1 navy knit that does this job.",
      }),
      outfits: outfits(1),
      gap: null,
      wardrobe: "mens",
      garments: six,
    });
    expect(v.headline).toBe(MAYBE_OVERLAP);
  });

  it("6. no outfit is the plain Maybe", () => {
    const v = verdictOf({
      candidate: knit,
      overlap: overlap({ line: "Nothing in your closet does this job." }),
      outfits: outfits(0),
      gap: null,
      wardrobe: "mens",
      garments: six,
    });
    expect(v.headline).toBe(MAYBE_NO_OUTFIT);
  });

  it("7. outfits with no gap is useful but not a listed gap", () => {
    const v = verdictOf({
      candidate: knit,
      overlap: overlap({ line: "Nothing in your closet does this job." }),
      outfits: outfits(2),
      gap: null,
      wardrobe: "mens",
      garments: six,
    });
    expect(v.headline).toBe(MAYBE_NOT_GAP);
    expect(v.why).toBe("It makes 2 outfits with clothes you own, and nothing you own does this job.");
  });

  it("under 6 pieces adds the gaps sentence", () => {
    const v = verdictOf({
      candidate: knit,
      overlap: overlap({ line: "Nothing in your closet does this job." }),
      outfits: outfits(1),
      gap: null,
      wardrobe: "mens",
      garments: six.slice(0, 3),
    });
    expect(v.why).toContain(ADD_MORE_PIECES);
  });
});

function khakiRack(): Garment[] {
  const kept = liveSnapshot.filter((g) => {
    if (slotOf(g) !== "bottom") return true;
    const colors = g.colors.map((c) => c.toLowerCase());
    return !colors.some((c) => c === "olive" || c === "khaki" || c === "forest");
  });
  const navy = liveSnapshot.find((g) => g.id === "g_d1awqw83gd3c")!;
  const extra: Garment[] = [];
  for (let i = kept.filter((g) => /knit|sweater|cardigan/i.test(`${g.name} ${g.subtype}`) && g.colors.includes("navy")).length; i < 4; i++) {
    extra.push({ ...navy, id: `g_navy_gap_${i}` });
  }
  return [...kept, ...extra];
}

describe("gap match", () => {
  it("khaki chino fills the What's Missing gap", () => {
    const rack = khakiRack();
    const view = whatsMissingShell(rack, { wardrobe: "mens" });
    expect(view.show).toBe(true);
    expect(view.items.some((item) => item.title === "Khaki chino")).toBe(true);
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
      "data:image/jpeg;base64,xx",
    );
    const gap = gapMatch(chino, rack, "mens");
    expect(gap?.title).toBe("Khaki chino");
    const overlap = overlapOf(chino, rack, "mens");
    expect(overlap.same.length).toBeLessThanOrEqual(1);
  });

  it("midi dress fills the womenswear gap", () => {
    const view = whatsMissingShell(liveSnapshot, { wardrobe: "womens" });
    expect(view.items.some((item) => item.title === "Midi dress")).toBe(true);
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
      "data:image/jpeg;base64,xx",
    );
    const gap = gapMatch(dress, liveSnapshot, "womens");
    expect(gap?.title).toBe("Midi dress");
  });
});
