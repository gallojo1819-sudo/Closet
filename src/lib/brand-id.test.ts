import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const { canonicalBrand, decideBrand, isJunkBrand } = await import("./brand-id.ts");
const { applyBrandSignals } = await import("./brand-apply.ts");
const { brandHintFor, resetBrandHints, skipBrandHint } = await import("./brand-hint.ts");
const { useCloset } = await import("./store.ts");
import type { Garment } from "./types.ts";

describe("canonicalBrand and isJunkBrand", () => {
  it("collapses aliases to one display form", () => {
    assert.equal(canonicalBrand("AMI"), "AMI Paris");
    assert.equal(canonicalBrand("AMI PARIS"), "AMI Paris");
    assert.equal(canonicalBrand("ami paris"), "AMI Paris");
    assert.equal(canonicalBrand("KITH"), "Kith");
    assert.equal(canonicalBrand("Kith"), "Kith");
    assert.equal(canonicalBrand("  Kith™ "), "Kith");
  });

  it("rejects junk and keeps a real brand", () => {
    assert.equal(isJunkBrand("sho"), true);
    assert.equal(isJunkBrand("ART EAFH"), true);
    assert.equal(isJunkBrand("NEOGOO"), true);
    assert.equal(isJunkBrand(""), true);
    assert.equal(isJunkBrand("unknown"), true);
    assert.equal(isJunkBrand("AMI"), false);
    assert.equal(isJunkBrand("Kith"), false);
    assert.equal(isJunkBrand("Rhude"), false);
  });
});

describe("decideBrand", () => {
  it("a legible hangtag wins", () => {
    const decision = decideBrand(
      { hangtag: "AMI", photoTag: "Kith", lensNames: ["Kith", "Kith"] },
      {},
    );
    assert.deepEqual(decision, { action: "save", brand: "AMI Paris" });
  });

  it("two Lens matches save when the photo tag agrees or is empty", () => {
    assert.deepEqual(decideBrand({ lensNames: ["KITH", "Kith"], photoTag: "" }, {}), {
      action: "save",
      brand: "Kith",
    });
    assert.deepEqual(decideBrand({ lensNames: ["AMI", "AMI PARIS"], photoTag: "ami" }, {}), {
      action: "save",
      brand: "AMI Paris",
    });
  });

  it("disagreement offers a chip and saves nothing", () => {
    const decision = decideBrand({ photoTag: "Kith", lensNames: ["AMI Paris", "AMI"] }, {});
    assert.equal(decision.action, "confirm");
    if (decision.action === "confirm") assert.equal(decision.brand, "AMI Paris");
  });

  it("a manual brand is preserved", () => {
    const decision = decideBrand(
      { hangtag: "Kith", lensNames: ["Kith", "Kith"] },
      { brand: "Vintage", manualFields: ["brand"] },
    );
    assert.deepEqual(decision, { action: "keep", brand: "Vintage" });
  });

  it("nothing stays empty, and junk is not saved", () => {
    assert.deepEqual(decideBrand({}, {}), { action: "empty" });
    assert.deepEqual(decideBrand({ photoTag: "sho" }, {}), { action: "empty" });
    assert.deepEqual(decideBrand({ photoTag: "ART EAFH" }, {}), { action: "empty" });
    assert.deepEqual(decideBrand({ lensNames: ["NEOGOO"] }, {}), { action: "empty" });
  });

  it("one weak Lens match offers a chip", () => {
    const decision = decideBrand({ lensNames: ["Kith"] }, {});
    assert.deepEqual(decision, { action: "confirm", brand: "Kith" });
  });
});

function garment(partial: Partial<Garment> & Pick<Garment, "id">): Garment {
  return {
    name: "Navy jacket",
    category: "outerwear",
    subtype: "jacket",
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-12-21T12:00:00.000Z",
    ...partial,
  };
}

describe("group crop brand gate", () => {
  it("a verified crop saves the brand and an unverified crop stays empty", () => {
    resetBrandHints();
    const prev = useCloset.getState().garments;
    const verified = garment({ id: "g_group_ok" });
    const unverified = garment({ id: "g_group_no" });
    useCloset.setState({ garments: [verified, unverified] });
    try {
      applyBrandSignals(verified.id, { lensNames: ["Kith", "KITH"], photoTag: "" });
      applyBrandSignals(unverified.id, { lensNames: ["sho"], photoTag: "NEOGOO" });
      assert.equal(useCloset.getState().garments.find((g) => g.id === verified.id)?.brand, "Kith");
      assert.equal(useCloset.getState().garments.find((g) => g.id === unverified.id)?.brand, "");
      assert.equal(brandHintFor(unverified.id), null);
    } finally {
      useCloset.setState({ garments: prev });
      resetBrandHints();
    }
  });

  it("skip hides the chip and leaves the brand empty", () => {
    resetBrandHints();
    const prev = useCloset.getState().garments;
    const row = garment({ id: "g_skip" });
    useCloset.setState({ garments: [row] });
    try {
      applyBrandSignals(row.id, { lensNames: ["Kith"] });
      assert.equal(brandHintFor(row.id)?.suggestion, "Kith");
      skipBrandHint(row.id);
      assert.equal(brandHintFor(row.id), null);
      assert.equal(useCloset.getState().garments[0]?.brand, "");
    } finally {
      useCloset.setState({ garments: prev });
      resetBrandHints();
    }
  });
});
