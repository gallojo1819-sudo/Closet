/**
 * Fit from the upload tag, and the soft pairing rules that read it.
 * No model call. Nothing is written to closet.v6, closet_meta, or Supabase.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decideCameraTag } from "../camera-tag.ts";
import { fitFromTag, parseFit } from "../fit-tag.ts";
import { liveSnapshot } from "../__fixtures__/snapshot.ts";
import { lookbookPool } from "../lookbook.ts";
import { pickLook } from "../style.ts";
import type { Garment } from "../types.ts";
import { passesRules, ruleHits } from "./legal.ts";
import { fitOf } from "./oversized.ts";
import { stylistHits } from "./rules.ts";

function plate(partial: {
  id: string;
  name: string;
  category: string;
  fit?: string;
  subtype?: string;
  material?: string;
}): Garment {
  return {
    id: partial.id,
    name: partial.name,
    category: partial.category as Garment["category"],
    subtype: partial.subtype ?? "",
    colors: ["navy"],
    material: partial.material ?? "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-10-23T16:40:00.000Z",
    ...(partial.fit ? { fit: partial.fit as Garment["fit"] } : {}),
  };
}

function ids(hits: { id: string; severity: string; delta: number }[], id: string) {
  return hits.filter((hit) => hit.id === id);
}

const loafers = plate({ id: "g_shoe", name: "brown loafers", category: "footwear", subtype: "loafers", material: "leather" });
const sneakers = plate({ id: "g_sneaker", name: "white sneakers", category: "footwear", subtype: "sneakers", material: "leather" });

describe("tag fit parse", () => {
  it("keeps oversized and maps anything else to regular", () => {
    expect(parseFit("oversized")).toBe("oversized");
    expect(parseFit("slim")).toBe("slim");
    expect(parseFit("relaxed")).toBe("relaxed");
    expect(parseFit("regular")).toBe("regular");
    expect(parseFit("baggy")).toBe("regular");
    expect(parseFit("")).toBe("regular");
    expect(parseFit(undefined)).toBe("regular");
    expect(parseFit(null)).toBe("regular");
    const src = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
    const tagFn = src.slice(src.indexOf("export const tagGarment"), src.indexOf("type EditResult"));
    expect(tagFn).toContain('"fit":"slim|regular|relaxed|oversized"');
    expect(tagFn).toContain(
      "oversized = clearly loose, dropped shoulder, or much wider than the body; relaxed = a little loose; regular if unsure.",
    );
    expect(tagFn.match(/xaiFetch\(/g)).toHaveLength(1);
  });
});

describe("fit save", () => {
  it("a camera tag and a listing tag save the fit, and a manual row is left alone", () => {
    const camera = decideCameraTag({
      ok: true,
      name: "Navy oxford",
      category: "top",
      subtype: "oxford",
      fit: "oversized",
    });
    expect(camera.action).toBe("update");
    if (camera.action !== "update") return;
    expect(camera.patch.fit).toBe("oversized");
    expect(fitFromTag({ fitSource: undefined }, camera.patch.fit)).toEqual({ fit: "oversized", fitSource: "tag" });
    expect(fitFromTag({ fitSource: "manual" }, camera.patch.fit)).toEqual({});

    const unknown = decideCameraTag({
      ok: true,
      name: "Navy oxford",
      category: "top",
      subtype: "oxford",
      fit: "baggy",
    });
    if (unknown.action === "update") expect(unknown.patch.fit).toBe("regular");
    const bare = decideCameraTag({ ok: true, name: "Navy oxford", category: "top", subtype: "oxford" });
    if (bare.action === "update") expect(bare.patch.fit).toBeUndefined();

    expect(fitFromTag(undefined, "relaxed")).toEqual({ fit: "relaxed", fitSource: "tag" });
    expect(fitFromTag(undefined, undefined)).toEqual({});

    const studio = readFileSync(new URL("../../components/add/studio.tsx", import.meta.url), "utf8");
    expect(studio).toContain("fitFromTag(row, patch.fit)");
    expect(studio).toContain("fitFromTag(undefined, tag.fit)");
    const queue = readFileSync(new URL("../print-queue.ts", import.meta.url), "utf8");
    expect(queue).toContain("fitFromTag(row, parseFit(tag.fit))");
  });
});

describe("fit rules", () => {
  const top = plate({ id: "g_top", name: "navy sweater", category: "top", subtype: "sweater", fit: "oversized" });
  const relaxedTrousers = plate({
    id: "g_trousers",
    name: "grey trousers",
    category: "bottom",
    subtype: "trousers",
    fit: "relaxed",
  });
  const oversizedTrousers = plate({
    id: "g_wide",
    name: "grey trousers",
    category: "bottom",
    subtype: "trousers",
    fit: "oversized",
  });
  const jeans = plate({ id: "g_jeans", name: "blue jeans", category: "bottom", subtype: "jeans", material: "denim", fit: "relaxed" });
  const regularTop = plate({ id: "g_shirt", name: "ivory camp shirt", category: "top", subtype: "camp shirt", fit: "relaxed" });
  const hoodie = plate({ id: "g_hood", name: "black hoodie", category: "top", subtype: "hoodie", fit: "oversized" });
  const blazer = plate({
    id: "g_blazer",
    name: "navy blazer",
    category: "outerwear",
    subtype: "blazer",
    material: "wool",
    fit: "regular",
  });

  it("FIT-1 notes an oversized top with a wide bottom, not a relaxed one, and does not fail the look", () => {
    const wide = ids(stylistHits({ top, bottom: oversizedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-1");
    expect(wide).toHaveLength(1);
    expect(wide[0]).toMatchObject({ severity: "soft", delta: -10 });
    const relaxed = stylistHits({ top, bottom: relaxedTrousers, shoe: loafers }, "weekend", "fall");
    expect(ids(relaxed, "FIT-1")).toHaveLength(0);
    expect(ids(stylistHits({ top, bottom: jeans, shoe: loafers }, "weekend", "fall"), "FIT-1")).toHaveLength(0);
    const ruled = ruleHits([top, oversizedTrousers, loafers], { occasion: "weekend", season: "fall" });
    expect(ruled.soft).not.toContain("FIT-1");
    expect(ruled.hard).not.toContain("FIT-1");
    expect(passesRules([top, relaxedTrousers, loafers], { occasion: "weekend", season: "fall" }).failed).not.toContain("FIT-1");
    expect(fitOf(top)).toBe("oversized");
    expect(fitOf(relaxedTrousers)).toBe("relaxed");
    const edited = plate({ id: "g_plain", name: "navy shirt", category: "top", subtype: "shirt", fit: "regular" });
    expect(fitOf(edited)).toBe("regular");
    edited.fit = "slim";
    expect(fitOf(edited)).toBe("slim");
  });

  it("FIT-2 fires for oversized top and bottom, and not for a streetwear piece", () => {
    const hit = ids(stylistHits({ top, bottom: oversizedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-2");
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ severity: "soft", delta: -10 });
    expect(ids(stylistHits({ top: hoodie, bottom: oversizedTrousers, shoe: loafers }, "streetwear", "fall"), "FIT-2")).toHaveLength(0);
    expect(ids(stylistHits({ top, bottom: oversizedTrousers, shoe: sneakers }, "weekend", "fall"), "FIT-2")).toHaveLength(0);
    expect(ids(stylistHits({ top, bottom: relaxedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-2")).toHaveLength(0);
  });

  it("a regular blazer over a relaxed shirt stays legal, and an oversized top under it is still JKT-LAY-9", () => {
    const ivory = liveSnapshot.find((g) => g.id === "g_98p2sivflrxg");
    const shirt = liveSnapshot.find((g) => g.id === "g_u0f8e90jp3ez");
    const navy = liveSnapshot.find((g) => g.id === "g_d1awqw83gd3c");
    const trousers = liveSnapshot.find((g) => g.id === "g_k75fdfdsnak0");
    const loafersOwned = liveSnapshot.find((g) => g.id === "g_8ukg5mi9r3fc");
    expect(ivory && shirt && navy && trousers && loafersOwned).toBeTruthy();
    expect(ivory!.fit).toBe("regular");
    expect(shirt!.fit).toBe("relaxed");
    const relaxedLook = [shirt!, trousers!, loafersOwned!, ivory!];
    const relaxedHits = stylistHits(
      { top: shirt!, bottom: trousers!, shoe: loafersOwned!, outer: ivory! },
      "weekend",
      "fall",
    );
    expect(ids(relaxedHits, "FIT-3")).toHaveLength(0);
    expect(ids(relaxedHits, "FIT-1")).toHaveLength(0);
    const relaxedRules = passesRules(relaxedLook, { occasion: "weekend", season: "fall", weatherF: 58, pool: liveSnapshot });
    expect(relaxedRules.failed).not.toContain("FIT-1");
    expect(relaxedRules.failed).not.toContain("FIT-2");
    expect(relaxedRules.failed).not.toContain("FIT-3");
    expect(relaxedRules.failed).not.toContain("JKT-LAY-9");
    expect(relaxedRules.pass, relaxedRules.failed.join(",")).toBe(true);
    const hardFit = stylistHits(
      { outer: blazer, top: regularTop, bottom: relaxedTrousers, shoe: loafers },
      "weekday",
      "fall",
    ).filter((row) => row.id.startsWith("FIT-") && row.severity === "hard");
    expect(hardFit).toHaveLength(0);
    const blocked = passesRules([navy!, trousers!, loafersOwned!, ivory!], {
      occasion: "weekend",
      season: "fall",
      weatherF: 58,
      pool: liveSnapshot,
    });
    expect(blocked.failed).toContain("JKT-LAY-9");
  });

  it("the ivory blazer is drawn on a weekend in fall, and the navy polo on a weekday", () => {
    const pool = lookbookPool(liveSnapshot);
    const weather = { f: 58, label: "Mild", code: 2, measured: true as const };
    const blazerIds = pickLook(pool, {
      occasion: "weekend",
      season: "fall",
      weather,
      lockedIds: ["g_98p2sivflrxg"],
      today: "2026-10-14",
      salt: 1,
    });
    expect(blazerIds).toContain("g_98p2sivflrxg");
    const blazerLook = blazerIds.map((id) => pool.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
    expect(passesRules(blazerLook, { occasion: "weekend", season: "fall", weatherF: 58, pool }).pass).toBe(true);
    const poloIds = pickLook(pool, {
      occasion: "weekday",
      season: "fall",
      weather,
      lockedIds: ["g_reesb6nbrmm4"],
      today: "2026-10-14",
      salt: 2,
    });
    expect(poloIds).toContain("g_reesb6nbrmm4");
    const poloLook = poloIds.map((id) => pool.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
    expect(passesRules(poloLook, { occasion: "weekday", season: "fall", weatherF: 58, pool }).pass).toBe(true);
  });
});
