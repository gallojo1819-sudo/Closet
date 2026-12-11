/**
 * Fit from the upload tag, and the soft pairing rules that read it.
 * No model call. Nothing is written to closet.v6, closet_meta, or Supabase.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decideCameraTag } from "../camera-tag.ts";
import { fitFromTag, parseFit } from "../fit-tag.ts";
import type { Garment } from "../types.ts";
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

  it("FIT-1 fires for an oversized top with a loose bottom, and jeans are fine", () => {
    const hit = ids(stylistHits({ top, bottom: relaxedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-1");
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ severity: "soft", delta: -10 });
    expect(ids(stylistHits({ top, bottom: jeans, shoe: loafers }, "weekend", "fall"), "FIT-1")).toHaveLength(0);
    expect(ids(stylistHits({ top: regularTop, bottom: relaxedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-1")).toHaveLength(0);
    expect(fitOf(top)).toBe("oversized");
    expect(fitOf(relaxedTrousers)).toBe("relaxed");
    expect(fitOf(plate({ id: "g_plain", name: "navy shirt", category: "top", subtype: "shirt" }))).toBe("regular");
  });

  it("FIT-2 fires for oversized top and bottom, and not for a streetwear piece", () => {
    const hit = ids(stylistHits({ top, bottom: oversizedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-2");
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ severity: "soft", delta: -10 });
    expect(ids(stylistHits({ top: hoodie, bottom: oversizedTrousers, shoe: loafers }, "streetwear", "fall"), "FIT-2")).toHaveLength(0);
    expect(ids(stylistHits({ top, bottom: oversizedTrousers, shoe: sneakers }, "weekend", "fall"), "FIT-2")).toHaveLength(0);
    expect(ids(stylistHits({ top, bottom: relaxedTrousers, shoe: loafers }, "weekend", "fall"), "FIT-2")).toHaveLength(0);
  });

  it("FIT-3 fires for a slim or regular blazer over a relaxed top, and not for an oversized top", () => {
    const hit = ids(stylistHits({ outer: blazer, top: regularTop, bottom: relaxedTrousers, shoe: loafers }, "weekday", "fall"), "FIT-3");
    expect(hit).toHaveLength(1);
    expect(hit[0]).toMatchObject({ severity: "soft", delta: -10 });
    const slim = { ...blazer, fit: "slim" as const };
    expect(ids(stylistHits({ outer: slim, top: regularTop, bottom: relaxedTrousers, shoe: loafers }, "weekday", "fall"), "FIT-3")).toHaveLength(1);
    expect(ids(stylistHits({ outer: blazer, top, bottom: relaxedTrousers, shoe: loafers }, "weekday", "fall"), "FIT-3")).toHaveLength(0);
    const roomy = { ...blazer, fit: "oversized" as const, oversized: undefined };
    expect(fitOf(roomy)).toBe("oversized");
    expect(ids(stylistHits({ outer: roomy, top: regularTop, bottom: relaxedTrousers, shoe: loafers }, "weekday", "fall"), "FIT-3")).toHaveLength(0);
    const chore = plate({ id: "g_chore", name: "brown chore jacket", category: "outerwear", subtype: "chore", fit: "regular" });
    expect(ids(stylistHits({ outer: chore, top: regularTop, bottom: relaxedTrousers, shoe: loafers }, "weekday", "fall"), "FIT-3")).toHaveLength(0);
    const hard = stylistHits({ outer: blazer, top: regularTop, bottom: relaxedTrousers, shoe: loafers }, "weekday", "fall").filter(
      (row) => row.id.startsWith("FIT-") && row.severity === "hard",
    );
    expect(hard).toHaveLength(0);
  });
});
