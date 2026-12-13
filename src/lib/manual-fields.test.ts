/**
 * Sticky labels. No model call. Nothing is written to closet.v6, closet_meta, or Supabase.
 */
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const { applyAiTag, isManual, markManual, stampUserPatch } = await import("./manual-fields.ts");
const { mergeGarmentFields } = await import("./cloud/merge.ts");
const { enqueueTag } = await import("./print-queue.ts");
const { recolorFromPlate } = await import("./plate-pass.ts");
const { packPersist, readClosetSeed } = await import("./store-persist.ts");
const { useCloset } = await import("./store.ts");
const { NEW_PIECE_NAME } = await import("./ingest.ts");
import type { Garment } from "./types.ts";

function row(partial: Partial<Garment> = {}): Garment {
  return {
    id: "g_manual",
    name: "Navy oxford",
    category: "top",
    subtype: "sweater",
    colors: ["navy"],
    material: "cotton",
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
    ...partial,
  };
}

const tag = {
  name: "Grey tee",
  category: "top" as const,
  subtype: "tee",
  colors: ["grey"],
  material: "linen",
  brand: "label",
  needsCategory: false,
  fit: "slim" as const,
  fitSource: "tag" as const,
};

describe("applyAiTag", () => {
  it("omits a subtype set by a tile and still writes a field nobody touched", () => {
    const piece = markManual(row(), ["subtype"]);
    const patch = applyAiTag(piece, tag);
    assert.equal("subtype" in patch, false);
    assert.equal(patch.name, "Grey tee");
    assert.equal(patch.material, "linen");
    useCloset.setState({ garments: [piece] });
    useCloset.getState().updateGarment(piece.id, patch);
    const saved = useCloset.getState().garments.find((item) => item.id === piece.id);
    assert.equal(saved?.subtype, "sweater");
    assert.equal(saved?.name, "Grey tee");
  });

  it("a row with no manual fields is still updated by the tag", () => {
    const piece = row({ subtype: "shirt" });
    assert.equal(isManual(piece, "subtype"), false);
    const patch = applyAiTag(piece, tag);
    assert.equal(patch.subtype, "tee");
    assert.equal(patch.fit, "slim");
    assert.equal(patch.fitSource, "tag");
  });

  it("fitSource manual keeps the fit through a tag, a plate name, and a colour write", () => {
    const piece = row({ fit: "relaxed", fitSource: "manual" });
    assert.equal(isManual(piece, "fit"), true);
    const camera = applyAiTag(piece, tag);
    assert.equal("fit" in camera, false);
    assert.equal("fitSource" in camera, false);
    const plate = applyAiTag(piece, {
      cutoutSrc: "idb:g:c",
      imageSource: "official",
      name: "Shop title",
      brand: "label",
    });
    assert.equal(plate.name, "Shop title");
    assert.equal("fit" in plate, false);
    const colors = applyAiTag(piece, { colors: ["black"] });
    assert.deepEqual(colors.colors, ["black"]);
  });

  it("stampUserPatch records the fields a person edited and keeps fitSource manual", () => {
    const next = stampUserPatch(row(), { fit: "oversized", fitSource: "manual", oversized: true });
    assert.deepEqual(next.manualFields, ["fit"]);
    assert.equal(next.fitSource, "manual");
    assert.equal(next.oversized, true);
    const named = stampUserPatch(row({ fitSource: "manual" }), { name: "Blue oxford" });
    assert.deepEqual(named.manualFields, ["name", "fit"]);
    assert.equal(named.fitSource, "manual");
  });
});

describe("mergeGarmentFields manual side", () => {
  const base = row();

  it("a manual field both sides changed keeps the manual side", () => {
    const local = markManual({ ...base, subtype: "hoodie", name: "local name" }, ["subtype"]);
    const cloud = { ...base, subtype: "tee", name: "cloud name" };
    const merged = mergeGarmentFields(base, local, cloud);
    assert.equal(merged.subtype, "hoodie");
    assert.equal(merged.name, "cloud name");
    assert.ok(merged.manualFields?.includes("subtype"));
  });

  it("when only the cloud copy is manual, that value wins", () => {
    const local = { ...base, subtype: "hoodie" };
    const cloud = markManual({ ...base, subtype: "polo" }, ["subtype"]);
    const merged = mergeGarmentFields(base, local, cloud);
    assert.equal(merged.subtype, "polo");
  });

  it("an old fitSource manual keeps its fit when the cloud fit also changed", () => {
    const local = { ...base, fit: "relaxed" as const, fitSource: "manual" as const };
    const cloud = { ...base, fit: "slim" as const, fitSource: "tag" as const };
    const merged = mergeGarmentFields(base, local, cloud);
    assert.equal(merged.fit, "relaxed");
    assert.equal(merged.fitSource, "manual");
    assert.ok(merged.manualFields?.includes("fit"));
  });

  it("a row with no manual fields still lets the cloud win when both changed", () => {
    const local = { ...base, name: "local" };
    const cloud = { ...base, name: "cloud" };
    const merged = mergeGarmentFields(base, local, cloud);
    assert.equal(merged.name, "cloud");
    assert.equal(merged.manualFields, undefined);
  });
});

describe("tag paths leave manual fields alone", () => {
  it("print-queue applyTag keeps a tile subtype and still names the piece", async () => {
    const prev = useCloset.getState().garments;
    const piece = markManual(row({ id: "g_tag_manual", name: NEW_PIECE_NAME, category: "other", subtype: "sweater" }), [
      "subtype",
    ]);
    useCloset.setState({ garments: [piece] });
    try {
      await enqueueTag(piece.id, "data:image/jpeg;base64,aa", {
        timeoutMs: 20,
        tag: () =>
          Promise.resolve({
            ok: true as const,
            name: "Grey tee",
            category: "top" as const,
            subtype: "tee",
            colors: ["grey"],
            material: "cotton",
            fit: "slim",
          }),
        mirror: () => {},
      });
      const saved = useCloset.getState().garments.find((item) => item.id === piece.id);
      assert.equal(saved?.subtype, "sweater");
      assert.equal(saved?.name, "Grey tee");
      assert.equal(saved?.category, "top");
    } finally {
      useCloset.setState({ garments: prev });
    }
  });

  it("plate colour write skips a manual colour", async () => {
    const prev = useCloset.getState().garments;
    const piece = markManual(row({ id: "g_color_manual", colors: ["navy"] }), ["colors"]);
    useCloset.setState({ garments: [piece] });
    try {
      const colors = await recolorFromPlate(piece.id, "data:image/jpeg;base64,aa", async () => ({
        ok: true as const,
        colors: ["black"],
      }));
      assert.deepEqual(colors, ["black"]);
      const saved = useCloset.getState().garments.find((item) => item.id === piece.id);
      assert.deepEqual(saved?.colors, ["navy"]);
    } finally {
      useCloset.setState({ garments: prev });
    }
  });
});

describe("old closet load", () => {
  it("every stored field is unchanged after a closet.v6 round trip", () => {
    const garments = JSON.parse(
      readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8"),
    ) as Garment[];
    assert.equal(garments.some((item) => item.manualFields), false);
    const packed = packPersist({
      garments,
      looks: [],
      journal: [],
      avoid: {},
      drop: null,
      refPhoto: null,
      refPhotoBackup: null,
      messages: [],
    });
    const loaded = readClosetSeed(packed);
    assert.equal(loaded?.garments.length, garments.length);
    assert.deepEqual(loaded?.garments, garments);
  });
});
