import { describe, expect, it } from "vitest";
import { pickLook } from "../style.ts";
import type { Garment } from "../types.ts";
import { RELAX_TIERS, ruleFails, ruleHits } from "./legal.ts";
import { croppedLegNudge, proportionHits } from "./proportion.ts";

function g(partial: Partial<Garment> & Pick<Garment, "id" | "name" | "category">): Garment {
  return {
    subtype: "",
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: ["fall"],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-10-14T16:00:00.000Z",
    ...partial,
  };
}

const shoe = g({ id: "shoe", name: "brown loafers", category: "footwear", subtype: "loafers" });
const chino = g({ id: "chino", name: "khaki trousers", category: "bottom", subtype: "trousers" });

describe("proportion rules", () => {
  it("CUT-LEN-1 fires for a cropped outer over a long top, and not when length is unknown", () => {
    const outer = g({
      id: "j",
      name: "navy jacket",
      category: "outerwear",
      subtype: "jacket",
      cutLength: "cropped",
    });
    const longTop = g({ id: "t", name: "white oxford", category: "top", subtype: "oxford", cutLength: "long" });
    const unknown = g({ id: "t2", name: "white oxford", category: "top", subtype: "oxford" });
    expect(proportionHits([outer, longTop, chino, shoe]).soft).toContain("CUT-LEN-1");
    expect(proportionHits([outer, unknown, chino, shoe]).soft).not.toContain("CUT-LEN-1");
    expect(proportionHits([g({ ...outer, cutLength: undefined, name: "navy jacket" }), longTop, chino, shoe]).soft).not.toContain(
      "CUT-LEN-1",
    );
  });

  it("CUT-LEN-2 is hard for a cropped outer over a long heavy knit", () => {
    const outer = g({
      id: "j",
      name: "olive jacket",
      category: "outerwear",
      subtype: "jacket",
      cutLength: "cropped",
    });
    const knit = g({
      id: "k",
      name: "navy sweater",
      category: "top",
      subtype: "sweater",
      cutLength: "long",
      knitWeight: "heavy",
    });
    const hits = proportionHits([outer, knit, chino, shoe]);
    expect(hits.hard).toContain("CUT-LEN-2");
    const failed = ruleFails([outer, knit, chino, shoe], { occasion: "weekend", season: "fall" });
    expect(failed).toContain("CUT-LEN-2");
    const relaxed = ruleFails([outer, knit, chino, shoe], {
      occasion: "weekend",
      season: "fall",
      relax: ["CUT-LEN-1", "CUT-LEG-1", "CUT-LEN-2"],
    });
    expect(relaxed).toContain("CUT-LEN-2");
  });

  it("CUT-KNIT-1 fires for a sport coat over a heavy or boxy knit", () => {
    const coat = g({ id: "b", name: "navy blazer", category: "outerwear", subtype: "blazer" });
    const heavy = g({
      id: "k",
      name: "grey sweater",
      category: "top",
      subtype: "sweater",
      knitWeight: "heavy",
    });
    const boxy = g({
      id: "k2",
      name: "grey sweater",
      category: "top",
      subtype: "sweater",
      cutFit: "boxy",
    });
    const fine = g({ id: "k3", name: "grey sweater", category: "top", subtype: "sweater", knitWeight: "light" });
    expect(proportionHits([coat, heavy, chino, shoe]).hard).toContain("CUT-KNIT-1");
    expect(proportionHits([coat, boxy, chino, shoe]).hard).toContain("CUT-KNIT-1");
    expect(proportionHits([coat, fine, chino, shoe]).hard).not.toContain("CUT-KNIT-1");
  });

  it("CUT-LEG-1 fires for cropped outer, wide leg, and a boxy top", () => {
    const outer = g({
      id: "j",
      name: "navy jacket",
      category: "outerwear",
      subtype: "jacket",
      cutLength: "cropped",
    });
    const top = g({ id: "t", name: "white tee", category: "top", subtype: "tee", cutFit: "boxy" });
    const wide = g({ id: "w", name: "blue jeans", category: "bottom", subtype: "jeans", legCut: "wide" });
    expect(proportionHits([outer, top, wide, shoe]).soft).toContain("CUT-LEG-1");
    expect(proportionHits([outer, top, chino, shoe]).soft).not.toContain("CUT-LEG-1");
  });

  it("unknown cut fields produce no hit", () => {
    const look = [
      g({ id: "j", name: "navy jacket", category: "outerwear", subtype: "jacket" }),
      g({ id: "t", name: "white oxford", category: "top", subtype: "oxford" }),
      chino,
      shoe,
    ];
    expect(proportionHits(look)).toEqual({ hard: [], soft: [] });
    expect(ruleHits(look, { occasion: "weekend", season: "fall" }).hard.filter((id) => id.startsWith("CUT-"))).toEqual([]);
  });

  it("the relax ladder waives only the relaxable cut ids", () => {
    const proportion = RELAX_TIERS.find((t) => t.id === "proportion");
    expect(proportion?.rules).toContain("CUT-LEN-1");
    expect(proportion?.rules).toContain("CUT-LEG-1");
    for (const tier of RELAX_TIERS) {
      expect(tier.rules).not.toContain("CUT-LEN-2");
      expect(tier.rules).not.toContain("CUT-KNIT-1");
    }
  });

  it("a cropped outer with a tapered leg is a nudge, never a fail", () => {
    const outer = g({
      id: "j",
      name: "navy jacket",
      category: "outerwear",
      subtype: "jacket",
      cutLength: "cropped",
    });
    const top = g({ id: "t", name: "white oxford", category: "top", subtype: "oxford", cutLength: "regular" });
    const tapered = g({ id: "p", name: "grey trousers", category: "bottom", subtype: "trousers", legCut: "tapered" });
    expect(croppedLegNudge([outer, top, tapered, shoe])).toBe(true);
    expect(proportionHits([outer, top, tapered, shoe]).hard).toEqual([]);
    expect(proportionHits([outer, top, tapered, shoe]).soft).not.toContain("CUT-LEG-1");
  });

  it("pickLook prefers a legal combo over a cropped jacket on a long heavy knit", () => {
    const closet: Garment[] = [
      g({
        id: "crop",
        name: "navy jacket",
        category: "outerwear",
        subtype: "jacket",
        cutLength: "cropped",
        warmth: 3,
      }),
      g({
        id: "field",
        name: "olive field jacket",
        category: "outerwear",
        subtype: "field jacket",
        cutLength: "regular",
        warmth: 3,
      }),
      g({
        id: "knit",
        name: "grey sweater",
        category: "top",
        subtype: "sweater",
        cutLength: "long",
        knitWeight: "heavy",
      }),
      g({ id: "ox", name: "white oxford", category: "top", subtype: "oxford", cutLength: "regular" }),
      chino,
      shoe,
    ];
    for (let i = 0; i < 12; i++) {
      const ids = pickLook(closet, {
        occasion: "weekend",
        weather: { f: 48, label: "Cold", code: 1 },
        salt: i + 1,
      });
      if (ids.includes("crop") && ids.includes("knit")) {
        throw new Error(`cropped jacket over long heavy knit: ${ids.join(",")}`);
      }
    }
  });
});
