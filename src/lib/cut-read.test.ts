import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  cutChipOptions,
  cutLabels,
  cutPatchFromRead,
  lengthOf,
  legOf,
  parseCues,
  parseCutRead,
  stampCutManual,
  weightOf,
} from "./cut-read.ts";

describe("parseCutRead", () => {
  it("keeps valid top fields and drops junk", () => {
    assert.deepEqual(
      parseCutRead({ length: "cropped", cut: "boxy", weight: "heavy", leg: "wide", fit: "slim" }, "top"),
      { cutLength: "cropped", cutFit: "boxy", knitWeight: "heavy" },
    );
    assert.deepEqual(parseCutRead({ length: "tiny", cut: "slim", weight: "chunky" }, "top"), {});
  });

  it("bottoms get legCut only; shoes and accessories get nothing", () => {
    assert.deepEqual(parseCutRead({ length: "long", cut: "boxy", leg: "tapered", weight: "mid" }, "bottom"), {
      legCut: "tapered",
    });
    assert.deepEqual(parseCutRead({ length: "regular", cut: "fitted" }, "footwear"), {});
    assert.deepEqual(parseCutRead({ leg: "wide" }, "accessory"), {});
  });

  it("maps mini, midi, and maxi on a dress, and leaves a top alone", () => {
    assert.deepEqual(parseCutRead({ length: "midi" }, "dress"), { cutLength: "regular" });
    assert.deepEqual(parseCutRead({ length: "maxi" }, "dress"), { cutLength: "long" });
    assert.deepEqual(parseCutRead({ length: "mini" }, "dress"), { cutLength: "cropped" });
    assert.deepEqual(parseCutRead({ length: "midi" }, "top"), {});
    assert.deepEqual(parseCutRead({ length: "midi" }, "bottom", "midi skirt"), { cutLength: "regular" });
    assert.deepEqual(parseCutRead({ length: "midi" }, "bottom", "trousers"), {});
  });

  it("dresses take length and cut, not weight or leg", () => {
    assert.deepEqual(parseCutRead({ length: "long", cut: "fitted", weight: "light", leg: "slim" }, "dress"), {
      cutLength: "long",
      cutFit: "fitted",
    });
  });
});

describe("cutPatchFromRead", () => {
  it("does not overwrite a manual cut", () => {
    assert.deepEqual(
      cutPatchFromRead({ cutSource: "manual", category: "top" }, { length: "cropped", cut: "boxy" }),
      {},
    );
  });

  it("writes vision fields when the row is not manual", () => {
    assert.deepEqual(cutPatchFromRead({ category: "top" }, { length: "long", cut: "regular", weight: "mid" }), {
      cutLength: "long",
      cutFit: "regular",
      knitWeight: "mid",
      cutSource: "vision",
    });
  });
});

describe("text fallbacks and labels", () => {
  it("reads obvious words and leaves unknown as undefined", () => {
    assert.equal(lengthOf({ name: "cropped wool jacket" }), "cropped");
    assert.equal(lengthOf({ name: "navy field jacket" }), undefined);
    assert.equal(legOf({ name: "wide-leg trousers" }), "wide");
    assert.equal(legOf({ name: "grey trousers" }), undefined);
    assert.equal(weightOf({ name: "cream cable-knit sweater" }), "heavy");
    assert.equal(weightOf({ name: "navy oxford" }), undefined);
    assert.equal(lengthOf({ name: "long coat", cutLength: "regular" }), "regular");
  });

  it("dresses and skirts say Mini, Midi, and Maxi in womens and both", () => {
    const dressHem = cutChipOptions("dress", { wardrobe: "womens" })
      .filter((chip) => chip.field === "cutLength")
      .map((chip) => chip.label);
    assert.deepEqual(dressHem, ["Mini", "Midi", "Maxi"]);
    assert.deepEqual(
      cutChipOptions("dress", { wardrobe: "womens" })
        .filter((chip) => chip.field === "cutLength")
        .map((chip) => chip.value),
      ["cropped", "regular", "long"],
    );
    assert.deepEqual(
      cutChipOptions("dress")
        .filter((chip) => chip.field === "cutLength")
        .map((chip) => chip.label),
      ["Cropped", "Regular length", "Long"],
    );
    assert.deepEqual(
      cutChipOptions("dress", { wardrobe: "mens" })
        .filter((chip) => chip.field === "cutLength")
        .map((chip) => chip.label),
      ["Cropped", "Regular length", "Long"],
    );
    assert.deepEqual(
      cutChipOptions("bottom", { wardrobe: "both", subtype: "midi skirt" })
        .filter((chip) => chip.field === "cutLength")
        .map((chip) => chip.label),
      ["Mini", "Midi", "Maxi"],
    );
    assert.equal(
      cutChipOptions("bottom", { wardrobe: "mens", subtype: "midi skirt" }).some((chip) => chip.field === "cutLength"),
      false,
    );
    assert.equal(
      cutChipOptions("bottom", { wardrobe: "womens", subtype: "trousers" }).some((chip) => chip.field === "cutLength"),
      false,
    );
    assert.deepEqual(cutLabels({ category: "dress", cutLength: "regular" }, { wardrobe: "womens" }), ["Midi"]);
    assert.deepEqual(cutLabels({ category: "dress", cutLength: "cropped" }, { wardrobe: "both" }), ["Mini"]);
    assert.deepEqual(cutLabels({ category: "dress", cutLength: "long" }, { wardrobe: "womens" }), ["Maxi"]);
    assert.deepEqual(cutLabels({ category: "dress", cutLength: "regular" }), ["Regular length"]);
    assert.deepEqual(cutLabels({ category: "bottom", subtype: "skirt", cutLength: "long" }, { wardrobe: "womens" }), [
      "Maxi",
    ]);
    assert.deepEqual(cutLabels({ category: "top", cutLength: "cropped" }, { wardrobe: "womens" }), ["Cropped"]);
  });

  it("labels are plain English with no numbers", () => {
    assert.deepEqual(cutLabels({ cutLength: "cropped", cutFit: "boxy", knitWeight: "heavy" }), [
      "Cropped",
      "Boxy",
      "Heavy knit",
    ]);
    assert.deepEqual(cutLabels({ legCut: "tapered" }), ["Tapered leg"]);
    assert.equal(cutLabels({}).length, 0);
    for (const label of cutLabels({ cutLength: "cropped", cutFit: "boxy", legCut: "wide", knitWeight: "heavy" })) {
      assert.equal(/\d/.test(label), false, label);
    }
  });

  it("a chip tap marks the cut manual", () => {
    assert.deepEqual(stampCutManual({ cutFit: "boxy" }), { cutFit: "boxy", cutSource: "manual" });
  });

  it("cues stay short and unique", () => {
    assert.deepEqual(parseCues([" flap pockets ", "flap pockets", "horn buttons"]), ["flap pockets", "horn buttons"]);
  });
});
