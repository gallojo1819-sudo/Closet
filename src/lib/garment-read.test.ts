/**
 * Photo-checked label corrections (2026-12-09) apply on read, by garment id,
 * before slot classification. The stored row is not written.
 */
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { derivedCategory } from "./garment-category.ts";
import { hasReadCorrection, readGarment, readPool } from "./garment-read.ts";
import { liveSnapshot } from "./__fixtures__/snapshot.ts";
import { lookbookPool } from "./lookbook.ts";
import { isMidlayer, isTrueOuter, slotOf, wornRole } from "./style.ts";
import { jacketInfo, wearSlot } from "./stylist/jackets.ts";
import { slotOfPlate } from "./house-profiles/evaluate.ts";
import type { Category, Garment } from "./types.ts";

const JEANS = "g_c5tgp57bcuub";
const STRIPED = "g_okvtcabq289s";
const SWEATSHIRT = "g_j5og5jmzh5tx";
const CREW = "g_7z48xpoqh5tx";
const KNIT_LAYERS = ["g_xc4gr022xmvm", "g_k0mfejxiu5f8", "g_hhbz4ghpjmd1", "g_j2id379jo424"];

function garment(partial: Partial<Garment> & Pick<Garment, "id" | "name" | "category">): Garment {
  return {
    subtype: "",
    colors: [],
    material: "",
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
    wornOn: [],
    archived: false,
    createdAt: "2026-10-10T14:19:24.012Z",
    ...partial,
  };
}

function stored(id: string): Garment {
  const g = liveSnapshot.find((piece) => piece.id === id);
  assert.ok(g, id);
  return g;
}

describe("read-side label corrections", () => {
  it("uses the brown jeans as a bottom, never as a top", () => {
    const raw = garment({ id: JEANS, name: "Cream knit", category: "other", colors: ["cream"] });
    const view = readGarment(raw);
    assert.equal(slotOf(raw), "bottom");
    assert.notEqual(slotOf(raw), "top");
    assert.equal(slotOfPlate(raw), "bottom");
    assert.equal(view.category, "bottom");
    assert.equal(view.subtype, "jeans");
    assert.equal(view.material, "denim");
    assert.deepEqual(view.colors, ["brown"]);
    assert.equal(raw.name, "Cream knit");
    assert.equal(raw.category, "other");
    const top = garment({ id: "g_top", name: "White oxford", category: "top", subtype: "shirt" });
    const shoe = garment({ id: "g_shoe", name: "Brown loafers", category: "footwear", subtype: "loafers" });
    assert.equal(wornRole(raw, [raw, top, shoe]), "bottom");
    const pool = lookbookPool(liveSnapshot);
    const dressed = pool.find((g) => g.id === JEANS)!;
    assert.equal(dressed.category, "bottom");
    assert.equal(dressed.subtype, "jeans");
    assert.equal(slotOf(dressed), "bottom");
    assert.equal(derivedCategory(raw), "bottom");
    const stillAKnit = garment({ id: "g_real_knit", name: "Cream knit", category: "other", colors: ["cream"] });
    assert.equal(slotOf(stillAKnit), "top");
    assert.equal(derivedCategory(stillAKnit), "top");
  });

  it("uses the light grey striped shirt as a shirt", () => {
    const raw = garment({ id: STRIPED, name: "Cream knit", category: "other" });
    const view = readGarment(raw);
    assert.equal(slotOf(raw), "top");
    assert.equal(slotOfPlate(raw), "top");
    assert.equal(view.category, "top");
    assert.equal(view.subtype, "shirt");
    assert.match(view.name, /striped shirt/i);
    assert.equal(raw.category, "other");
    const dressed = lookbookPool(liveSnapshot).find((g) => g.id === STRIPED)!;
    assert.equal(dressed.subtype, "shirt");
    assert.equal(slotOf(dressed), "top");
  });

  it("uses the cream and blue sweatshirt as a sweatshirt, not a jacket", () => {
    const raw = garment({ id: SWEATSHIRT, name: "Khaki varsity", category: "top", colors: ["khaki", "beige"] });
    const view = readGarment(raw);
    assert.equal(view.category, "top");
    assert.equal(view.subtype, "sweatshirt");
    assert.doesNotMatch(`${view.name} ${view.subtype}`, /varsity/i);
    assert.equal(slotOf(raw), "top");
    assert.notEqual(slotOf(raw), "outerwear");
    assert.equal(slotOfPlate(raw), "top");
    assert.equal(isTrueOuter(view), false);
    assert.notEqual(wearSlot(view), "outer");
    assert.equal(jacketInfo(view).countsAsJacket, false);
    assert.equal(jacketInfo(view).class, null);
    const bottom = garment({ id: "g_bottom", name: "Navy chinos", category: "bottom", subtype: "chinos" });
    const shoe = garment({ id: "g_shoe", name: "White sneakers", category: "footwear", subtype: "sneakers" });
    assert.equal(wornRole(raw, [raw, bottom, shoe]), "top");
    assert.notEqual(wornRole(raw, [raw, bottom, shoe]), "outer");
    const dressed = lookbookPool(liveSnapshot).find((g) => g.id === SWEATSHIRT)!;
    assert.equal(dressed.subtype, "sweatshirt");
    assert.equal(isTrueOuter(dressed), false);
    assert.equal(jacketInfo(dressed).countsAsJacket, false);
  });

  it("uses the grey crewneck as a sweater", () => {
    const raw = stored(CREW);
    assert.equal(raw.subtype, "shirt");
    const view = readGarment(raw);
    assert.equal(view.category, "top");
    assert.equal(view.subtype, "sweater");
    assert.match(view.name, /sweater/i);
    assert.doesNotMatch(view.subtype, /shirt/);
    assert.equal(slotOf(raw), "top");
    assert.equal(slotOfPlate(view), "top");
    assert.equal(raw.subtype, "shirt");
    const dressed = lookbookPool(liveSnapshot).find((g) => g.id === CREW)!;
    assert.equal(dressed.subtype, "sweater");
    assert.equal(slotOf(dressed), "top");
  });

  it("applies the subtype corrections on read", () => {
    const cases: { id: string; category: Category; subtype: string; name: RegExp }[] = [
      { id: "g_mq1ob9uc1npn", category: "top", subtype: "shirt", name: /graphic/i },
      { id: "g_i2191l774tad", category: "top", subtype: "shirt", name: /rose/i },
      { id: "g_dzsh3qh7v6sb", category: "bottom", subtype: "trousers", name: /^Navy denim trousers$/ },
      { id: "g_v8836tq76i9r", category: "outerwear", subtype: "harrington", name: /harrington/i },
      { id: "g_ukietgtd0g64", category: "top", subtype: "zip sweater", name: /zip sweater/i },
      { id: "g_zzrq3j5n2njk", category: "top", subtype: "shirt", name: /gingham shirt/i },
      { id: "g_yo7mwga1xi3m", category: "top", subtype: "denim shirt", name: /denim shirt/i },
      { id: "g_oyyiaxx6rls7", category: "outerwear", subtype: "field jacket", name: /field jacket/i },
      { id: "g_m7bg5j5z10wc", category: "top", subtype: "henley", name: /lavender henley/i },
      { id: "g_hslm9n4nmc79", category: "top", subtype: "sweater", name: /sweater/i },
    ];
    for (const row of cases) {
      const found = liveSnapshot.find((g) => g.id === row.id);
      const raw = found ?? garment({ id: row.id, name: "stored", category: "other", subtype: "stored" });
      const before = { name: raw.name, category: raw.category, subtype: raw.subtype };
      const view = readGarment(raw);
      assert.equal(view.category, row.category, row.id);
      assert.equal(view.subtype, row.subtype, row.id);
      assert.match(view.name, row.name, row.id);
      assert.equal(raw.name, before.name, row.id);
      assert.equal(raw.category, before.category, row.id);
      assert.equal(raw.subtype, before.subtype, row.id);
      assert.equal(readGarment(view), view, row.id);
    }
    const rose = readGarment(stored("g_i2191l774tad"));
    assert.equal(rose.subtype, "shirt");
    assert.deepEqual(rose.colors, ["pink"]);
    const henley = readGarment(stored("g_m7bg5j5z10wc"));
    assert.equal(henley.subtype, "henley");
    assert.deepEqual(henley.colors, ["lavender"]);
    assert.equal(henley.colors.includes("light blue"), false);
    const trousers = readGarment(stored("g_dzsh3qh7v6sb"));
    assert.equal(trousers.material, "denim");
    assert.deepEqual(trousers.colors, ["navy"]);
    const graphic = readGarment(stored("g_mq1ob9uc1npn"));
    assert.equal(graphic.subtype, "shirt");
    assert.deepEqual(graphic.colors, ["red"]);
    const harrington = readGarment(garment({ id: "g_v8836tq76i9r", name: "Grey Harrington Jacket", category: "outerwear" }));
    assert.equal(harrington.subtype, "harrington");
    assert.equal(slotOf(harrington), "outerwear");
    assert.equal(slotOfPlate(harrington), "outer");
    assert.equal(isTrueOuter(harrington), true);
    assert.equal(jacketInfo(harrington).weight, "light");
    const zip = readGarment(garment({ id: "g_ukietgtd0g64", name: "Navy Zip Sweater", category: "top" }));
    assert.equal(zip.subtype, "zip sweater");
    assert.equal(zip.category, "top");
    assert.equal(slotOf(zip), "top");
    assert.notEqual(slotOf(zip), "outerwear");
    assert.equal(slotOfPlate(zip), "top");
    assert.equal(isMidlayer(zip), true);
    assert.equal(isTrueOuter(zip), false);
    assert.equal(jacketInfo(zip).countsAsJacket, false);
    assert.notEqual(wearSlot(zip), "outer");
    const mockNeck = readGarment(stored("g_hslm9n4nmc79"));
    assert.equal(mockNeck.subtype, "sweater");
    assert.equal(stored("g_hslm9n4nmc79").subtype, "sweatshirt");
    assert.doesNotMatch(mockNeck.name, /sweatshirt/i);
    const dressShirt = readGarment(stored("g_zzrq3j5n2njk"));
    assert.equal(dressShirt.subtype, "shirt");
    assert.notEqual(dressShirt.subtype, "dress shirt");
    assert.equal(stored("g_zzrq3j5n2njk").subtype, "dress shirt");
  });

  it("leaves the gurkha and the knit-layer ids unchanged", () => {
    const gurkha = stored("g_ayfv9c97ohmv");
    assert.equal(gurkha.subtype, "gurkha");
    assert.equal(hasReadCorrection(gurkha.id), false);
    assert.equal(readGarment(gurkha), gurkha);
    for (const id of KNIT_LAYERS) {
      const layer = garment({ id, name: "Cream cable-knit cardigan", category: "outerwear", subtype: "cardigan", material: "knit" });
      assert.equal(hasReadCorrection(id), false);
      assert.equal(readGarment(layer), layer);
      assert.equal(layer.category, "outerwear");
    }
  });

  it("does not write closet data", () => {
    const before = liveSnapshot.map((g) => ({
      id: g.id,
      name: g.name,
      category: g.category,
      subtype: g.subtype,
      material: g.material,
      colors: [...g.colors],
    }));
    const raw = garment({ id: JEANS, name: "Cream knit", category: "other", subtype: "", colors: ["cream"] });
    const frozen = structuredClone(raw);
    readGarment(raw);
    readPool([raw]);
    slotOf(raw);
    lookbookPool(liveSnapshot);
    lookbookPool([raw, stored(CREW), stored(SWEATSHIRT)]);
    assert.deepEqual(raw, frozen);
    for (const g of liveSnapshot) {
      const prev = before.find((row) => row.id === g.id)!;
      assert.equal(g.name, prev.name, g.id);
      assert.equal(g.category, prev.category, g.id);
      assert.equal(g.subtype, prev.subtype, g.id);
      assert.equal(g.material, prev.material, g.id);
      assert.deepEqual(g.colors, prev.colors, g.id);
    }
    const src = readFileSync(new URL("./garment-read.ts", import.meta.url), "utf8");
    assert.equal(/from ["'][^"']*store/.test(src), false);
    assert.equal(/from ["'][^"']*supabase/.test(src), false);
    assert.equal(/updateGarment|localStorage/.test(src), false);
  });
});
