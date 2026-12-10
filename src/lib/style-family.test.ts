/**
 * Family rules for generation. A blazer refuses a heavy sweater (JKT-LAY-1).
 * Streetwear may wear sneakers. Tailored, preppy, and workwear do not.
 * Workwear does not wear loafers or pleated dress trousers.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { collageSlots } from "./look-collage.ts";
import { jacketHits, slotPieces } from "./stylist/jackets.ts";
import { passesRules } from "./stylist/legal.ts";
import { pickLook, slotOf } from "./style.ts";
import {
  dressOuterTempF,
  familyOfSavedLook,
  garmentForFamily,
  isStyleFamily,
  lookFitsFamily,
  notAJacket,
  type StyleFamily,
} from "./style-family.ts";
import type { Garment } from "./types.ts";
import type { Plate } from "./house-profiles/evaluate.ts";

function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["spring", "summer", "fall", "winter"],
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

function plate(partial: Pick<Plate, "id" | "name" | "category" | "subtype"> & Partial<Plate>): Plate {
  return {
    colors: ["navy"],
    material: "wool",
    warmth: 3,
    ...partial,
  };
}

const blazer = plate({ id: "g_blazer", name: "navy blazer", category: "outerwear", subtype: "blazer", material: "wool" });
const shirt = plate({ id: "g_shirt", name: "white oxford shirt", category: "top", subtype: "shirt", material: "cotton", warmth: 2 });
const loafer = plate({ id: "g_loafer", name: "brown loafers", category: "footwear", subtype: "loafers", material: "leather" });

function lay1(top: Plate): boolean {
  const hits = jacketHits(slotPieces([top, blazer, loafer]), { occasion: "weekday", season: "fall" });
  return hits.some((hit) => hit.id === "JKT-LAY-1" && hit.severity === "hard");
}

describe("engine code has no garment ids", () => {
  it("detectors and the family rules name pieces by their fields", () => {
    const files = [
      ...readdirSync(new URL("./detectors/", import.meta.url))
        .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
        .map((name) => new URL(`./detectors/${name}`, import.meta.url)),
      new URL("./style-family.ts", import.meta.url),
    ];
    const hits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const found = text.match(/\bg_[a-z0-9]{12}\b/g);
      if (found) hits.push(`${file.pathname}: ${found.join(", ")}`);
    }
    assert.deepEqual(hits, []);
  });
});

describe("JKT-LAY-1 heavy sweater under a blazer", () => {
  const heavy: Array<[string, Plate]> = [
    ["chunky", plate({ id: "g_chunky", name: "cream chunky knit", category: "top", subtype: "sweater", warmth: 4 })],
    ["cable", plate({ id: "g_cable", name: "cream cable-knit sweater", category: "top", subtype: "sweater", warmth: 4 })],
    ["fair isle", plate({ id: "g_fair", name: "cream fair isle sweater", category: "top", subtype: "sweater", warmth: 4 })],
    ["textured", plate({ id: "g_tex", name: "beige textured sweater", category: "top", subtype: "sweater", material: "knit", warmth: 4 })],
    ["ribbed warmth 4", plate({ id: "g_rib", name: "beige ribbed sweater", category: "top", subtype: "sweater", material: "ribbed knit", warmth: 4 })],
    ["hoodie", plate({ id: "g_hood", name: "black hoodie", category: "top", subtype: "hoodie", warmth: 3 })],
    ["fleece", plate({ id: "g_fleece", name: "grey fleece pullover", category: "top", subtype: "fleece", material: "fleece", warmth: 3 })],
  ];

  for (const [label, top] of heavy) {
    it(`rejects a ${label} under a blazer`, () => {
      assert.equal(lay1(top), true, label);
    });
  }

  it("a shirt under the blazer is not JKT-LAY-1", () => {
    assert.equal(lay1(shirt), false);
  });

  it("a ribbed polo is not a heavy sweater", () => {
    const polo = plate({ id: "g_polo", name: "navy ribbed polo", category: "top", subtype: "polo", material: "cotton", warmth: 2 });
    assert.equal(lay1(polo), false);
  });
});

const hoodie = piece({ id: "g_hood", name: "black hoodie", category: "top", subtype: "hoodie", fit: "relaxed" });
const relaxedJeans = piece({ id: "g_jeans", name: "blue jeans", category: "bottom", subtype: "jeans", material: "denim", fit: "relaxed", colors: ["blue"] });
const straightJeans = piece({ id: "g_straight", name: "cream straight-leg jeans", category: "bottom", subtype: "jeans", material: "denim", fit: "regular", colors: ["cream"] });
const sneakers = piece({ id: "g_snk", name: "white leather sneakers", category: "footwear", subtype: "sneakers", material: "leather", colors: ["white"] });
const suedeStar = piece({ id: "g_star", name: "pink suede star sneakers", category: "footwear", subtype: "sneakers", material: "suede", colors: ["pink"] });
const distressed = piece({ id: "g_dist", name: "grey distressed sneakers", category: "footwear", subtype: "sneakers", material: "suede", colors: ["grey"] });
const loafers = piece({ id: "g_loaf", name: "brown leather loafers", category: "footwear", subtype: "loafers", material: "leather", colors: ["brown"] });
const boots = piece({ id: "g_boot", name: "brown leather boots", category: "footwear", subtype: "boots", material: "leather", colors: ["brown"] });
const chinos = piece({ id: "g_chino", name: "khaki chinos", category: "bottom", subtype: "chinos", colors: ["khaki"] });
const cords = piece({ id: "g_cord", name: "brown corduroy trousers", category: "bottom", subtype: "gurkha", material: "corduroy", colors: ["brown"] });
const pleated = piece({ id: "g_pleat", name: "grey pleated trousers", category: "bottom", subtype: "trousers", material: "wool", colors: ["grey"] });
const pinstripe = piece({ id: "g_pin", name: "blue pinstripe trousers", category: "bottom", subtype: "trousers", colors: ["blue"] });
const oxford = piece({ id: "g_ox", name: "white oxford shirt", category: "top", subtype: "shirt", colors: ["white"] });
const polo = piece({ id: "g_polo", name: "navy polo", category: "top", subtype: "polo" });
const flannel = piece({ id: "g_flan", name: "grey flannel shirt", category: "top", subtype: "flannel shirt", material: "flannel", colors: ["grey"] });
const crew = piece({ id: "g_crew", name: "grey crewneck sweater", category: "top", subtype: "sweater", material: "merino", warmth: 3 });
const cable = piece({ id: "g_cable", name: "cream cable-knit sweater", category: "top", subtype: "sweater", warmth: 4 });
const cleanTrousers = piece({ id: "g_trouser", name: "cream trousers", category: "bottom", subtype: "trousers", material: "cotton", colors: ["cream"] });
const sport = piece({ id: "g_blazer", name: "navy blazer", category: "outerwear", subtype: "blazer", material: "wool" });

function fits(family: StyleFamily, pieces: Garment[]): boolean {
  return lookFitsFamily(pieces, family, slotOf);
}

describe("family shoe rules", () => {
  it("streetwear may include sneakers, including a suede star and a grey distressed pair", () => {
    assert.equal(fits("streetwear", [hoodie, relaxedJeans, sneakers]), true);
    assert.equal(fits("streetwear", [hoodie, relaxedJeans, suedeStar]), true);
    assert.equal(fits("streetwear", [hoodie, relaxedJeans, distressed]), true);
    assert.equal(fits("streetwear", [hoodie, relaxedJeans, loafers]), false);
  });

  it("tailored, preppy, and workwear do not include sneakers", () => {
    assert.equal(fits("tailored", [oxford, pleated, sneakers]), false);
    assert.equal(fits("tailored", [oxford, pleated, loafers]), true);
    assert.equal(fits("preppy", [polo, chinos, sneakers]), false);
    assert.equal(fits("preppy", [polo, chinos, loafers]), true);
    assert.equal(fits("workwear", [flannel, relaxedJeans, sneakers]), false);
    assert.equal(fits("workwear", [flannel, relaxedJeans, boots]), true);
  });

  it("workwear does not include loafers or pleated dress trousers", () => {
    assert.equal(fits("workwear", [flannel, relaxedJeans, loafers]), false);
    assert.equal(fits("workwear", [flannel, pleated, boots]), false);
    assert.equal(fits("workwear", [flannel, cords, boots]), true);
  });

  it("a plain leather sneaker may finish modern, and a suede sneaker may not", () => {
    assert.equal(fits("modern", [crew, straightJeans, sneakers]), true);
    assert.equal(fits("modern", [crew, straightJeans, suedeStar]), false);
    assert.equal(fits("modern", [crew, cleanTrousers, loafers]), true);
  });

  it("a cable may be the preppy top when there is no blazer, and not under one", () => {
    assert.equal(fits("preppy", [cable, chinos, loafers]), true);
    assert.equal(fits("preppy", [cable, chinos, loafers, sport]), false);
    assert.equal(fits("tailored", [cable, pleated, loafers, sport]), false);
  });

  it("linen and flannel never share a look", () => {
    const linen = piece({ id: "g_linen", name: "pink linen shirt", category: "top", subtype: "shirt", material: "linen" });
    const flannelTrousers = piece({
      id: "g_flan_pant",
      name: "grey flannel trousers",
      category: "bottom",
      subtype: "trousers",
      material: "flannel",
      colors: ["grey"],
    });
    assert.equal(fits("preppy", [linen, chinos, loafers]), true);
    assert.equal(fits("tailored", [linen, flannelTrousers, loafers]), false);
    assert.equal(fits("preppy", [flannel, chinos, loafers]), false);
  });
});

describe("corrected types the family rules read", () => {
  it("g_c5tgp57bcuub is brown jeans, a bottom, never a top", () => {
    const stored = piece({ id: "g_c5tgp57bcuub", name: "Cream knit", category: "other", subtype: "", colors: [] });
    const corrected = garmentForFamily(stored);
    assert.equal(corrected.category, "bottom");
    assert.equal(corrected.subtype, "jeans");
    assert.equal(slotOf(corrected), "bottom");
    /* slotOf reads garment-read first, so the stored "Cream knit" row is already a bottom. */
    assert.equal(slotOf(stored), "bottom");
    assert.notEqual(slotOf(stored), "top");
    assert.equal(fits("workwear", [flannel, corrected, boots]), true);
    assert.equal(fits("streetwear", [corrected, relaxedJeans, sneakers]), false);
  });

  it("g_okvtcabq289s is a shirt and g_7z48xpoqh5tx is a crewneck sweater", () => {
    const shirtStored = piece({ id: "g_okvtcabq289s", name: "Cream knit", category: "other", subtype: "" });
    const shirtFixed = garmentForFamily(shirtStored);
    assert.equal(shirtFixed.category, "top");
    assert.equal(slotOf(shirtFixed), "top");
    assert.match(shirtFixed.name, /shirt/);
    const sweaterStored = piece({ id: "g_7z48xpoqh5tx", name: "grey shirt", category: "top", subtype: "shirt" });
    const sweater = garmentForFamily(sweaterStored);
    assert.equal(sweater.subtype, "sweater");
    assert.match(sweater.name, /crewneck/);
    assert.equal(fits("modern", [sweater, straightJeans, loafers]), true);
  });

  it("g_j5og5jmzh5tx is a sweatshirt, not a jacket, and g_mq1ob9uc1npn is a streetwear shirt", () => {
    const varsity = garmentForFamily(piece({ id: "g_j5og5jmzh5tx", name: "khaki varsity", category: "top", subtype: "" }));
    assert.equal(varsity.subtype, "sweatshirt");
    assert.equal(notAJacket(varsity), true);
    assert.equal(fits("streetwear", [varsity, relaxedJeans, sneakers]), true);
    assert.equal(fits("streetwear", [hoodie, relaxedJeans, sneakers, varsity]), false);
    const graphic = garmentForFamily(
      piece({ id: "g_mq1ob9uc1npn", name: "rust button-down", category: "top", subtype: "button-down" }),
    );
    assert.match(graphic.name, /graphic/);
    assert.equal(fits("streetwear", [graphic, relaxedJeans, sneakers]), true);
    assert.equal(fits("preppy", [graphic, chinos, loafers]), false);
  });

  it("a zip knit is a layer, not the jacket a family counts", () => {
    const zip = garmentForFamily(piece({ id: "g_ukietgtd0g64", name: "Navy Zip Sweater", category: "outerwear", subtype: "" }));
    assert.equal(zip.category, "top");
    assert.equal(notAJacket(zip), true);
    assert.equal(slotOf(zip) === "outerwear", false);
    const field = piece({ id: "g_field", name: "olive field jacket", category: "outerwear", subtype: "field jacket" });
    assert.equal(fits("workwear", [flannel, cords, boots, zip]), true);
    assert.equal(fits("workwear", [zip, cords, boots]), false);
    assert.equal(fits("workwear", [flannel, cords, boots, field]), true);
  });

  it("g_hslm9n4nmc79 is a sweater for family rules, not a sweatshirt", () => {
    const stored = piece({ id: "g_hslm9n4nmc79", name: "beige mock-neck sweatshirt", category: "top", subtype: "sweatshirt" });
    const knit = garmentForFamily(stored);
    assert.equal(knit.subtype, "sweater");
    assert.equal(fits("streetwear", [knit, relaxedJeans, sneakers]), false);
    assert.equal(fits("modern", [knit, straightJeans, loafers]), true);
  });
});

describe("saved looks keep the old occasion and are classified by clothes", () => {
  it("a weekday look of a hoodie, relaxed jeans, and sneakers is streetwear", () => {
    const look = {
      occasion: "weekday",
      garmentIds: [hoodie.id, relaxedJeans.id, sneakers.id],
    };
    assert.equal(isStyleFamily(look.occasion), false);
    assert.equal(familyOfSavedLook(look, [hoodie, relaxedJeans, sneakers, sport], slotOf), "streetwear");
    assert.equal(look.occasion, "weekday");
  });

  it("a family id already stored is that family", () => {
    const look = { occasion: "tailored", garmentIds: [oxford.id, pleated.id, loafers.id] };
    assert.equal(familyOfSavedLook(look, [oxford, pleated, loafers], slotOf), "tailored");
  });
});

describe("generation draws inside the family", () => {
  const weather = { f: 78, label: "Warm", code: 2 };

  it("a streetwear draw may wear the sneakers and does not wear the loafers", () => {
    const ids = pickLook([hoodie, relaxedJeans, sneakers, loafers, sport, oxford], {
      occasion: "streetwear",
      season: "summer",
      weather,
      salt: 3,
      today: "2026-07-15",
    });
    assert.ok(ids.includes(sneakers.id), ids.join(","));
    assert.equal(ids.includes(loafers.id), false);
    assert.equal(ids.includes(sport.id), false);
    assert.equal(passesRules(ids.map((id) => [hoodie, relaxedJeans, sneakers, loafers, sport, oxford].find((g) => g.id === id)!), {
      occasion: "streetwear",
      season: "summer",
      weatherF: 78,
    }).failed.includes("FAMILY"), false);
  });

  it("a tailored draw wears loafers, not sneakers", () => {
    const pool = [oxford, pleated, pinstripe, loafers, sneakers, boots];
    const ids = pickLook(pool, { occasion: "tailored", season: "summer", weather, salt: 5, today: "2026-07-15" });
    assert.ok(ids.includes(loafers.id), ids.join(","));
    assert.equal(ids.includes(sneakers.id), false);
    assert.equal(ids.includes(boots.id), false);
  });

  it("a workwear draw wears brown boots, not loafers or pleated trousers", () => {
    const field = piece({ id: "g_field", name: "olive field jacket", category: "outerwear", subtype: "field jacket", colors: ["olive"] });
    const pool = [flannel, relaxedJeans, cords, pleated, boots, loafers, sneakers, field];
    const ids = pickLook(pool, {
      occasion: "workwear",
      season: "fall",
      weather: { f: 58, label: "Cool", code: 2 },
      salt: 8,
      today: "2026-10-15",
    });
    assert.ok(ids.includes(boots.id), ids.join(","));
    assert.equal(ids.includes(loafers.id), false);
    assert.equal(ids.includes(sneakers.id), false);
    assert.equal(ids.includes(pleated.id), false);
    assert.ok(ids.includes(field.id), ids.join(","));
  });
});

describe("a fine knit over a collared shirt", () => {
  it("fits preppy, modern, and tailored, and both pieces stay on the card", () => {
    const stack = [crew, oxford, chinos, loafers];
    assert.equal(fits("preppy", stack), true);
    assert.equal(fits("modern", [crew, oxford, straightJeans, loafers]), true);
    assert.equal(fits("tailored", [crew, oxford, pleated, loafers]), true);
    assert.equal(fits("streetwear", [crew, oxford, relaxedJeans, sneakers]), false);
    assert.equal(fits("preppy", [cable, oxford, chinos, loafers, sport]), false);
    assert.equal(fits("tailored", [cable, oxford, pleated, loafers, sport]), false);
    const cableLayer = piece({ id: "cable-zip", name: "brown cable zip sweater", category: "top", subtype: "zip sweater", material: "wool", colors: ["brown"] });
    assert.equal(fits("preppy", [oxford, cableLayer, chinos, loafers, sport]), false);
    assert.equal(fits("tailored", [oxford, cableLayer, pleated, loafers, sport]), false);
    const slots = collageSlots(stack);
    const slotOfId = (id: string) => slots.find((row) => row.g.id === id)?.slot;
    assert.ok(slotOfId(crew.id) === "top" || slotOfId(crew.id) === "top2");
    assert.ok(slotOfId(oxford.id) === "top" || slotOfId(oxford.id) === "top2");
    assert.notEqual(slotOfId(crew.id), slotOfId(oxford.id));
  });
});

describe("Joe's fall shape", () => {
  it("fits modern, and a pleated dress trouser stays out of workwear", () => {
    const knit = piece({ id: "g_xowln4uos3ug", name: "beige knit sweater", category: "top", subtype: "sweater", material: "knit", colors: ["beige"], warmth: 3 });
    const trousers = piece({ id: "g_yfkavdj5irwe", name: "light grey pleated trousers", category: "bottom", subtype: "trousers", material: "woven", colors: ["light grey"] });
    const shoe = piece({ id: "g_8nrtffa2s13s", name: "brown suede tassel loafers", category: "footwear", subtype: "loafers", material: "suede", colors: ["brown"] });
    const jacket = piece({ id: "g_3qjmw7n4wj2a", name: "navy brown plaid jacket", category: "outerwear", subtype: "jacket", material: "wool", colors: ["navy", "brown"] });
    assert.equal(fits("modern", [knit, trousers, shoe, jacket]), true);
    assert.equal(fits("tailored", [knit, trousers, shoe, jacket]), false);
    assert.equal(fits("workwear", [flannel, trousers, boots]), false);
    assert.equal(fits("workwear", [flannel, pleated, boots]), false);
  });
});

describe("cold dress jackets under 55F", () => {
  const field = piece({
    id: "g_field",
    name: "olive field jacket",
    category: "outerwear",
    subtype: "field jacket",
    material: "cotton",
    warmth: 3,
    colors: ["olive"],
  });
  const suede = piece({
    id: "g_suede",
    name: "brown suede jacket",
    category: "outerwear",
    subtype: "jacket",
    material: "suede",
    warmth: 3,
    colors: ["brown"],
  });
  const harrington = piece({
    id: "g_harr",
    name: "grey harrington jacket",
    category: "outerwear",
    subtype: "harrington",
    material: "cotton",
    warmth: 3,
    colors: ["grey"],
  });
  const chore = piece({
    id: "g_chore",
    name: "brown chore jacket",
    category: "outerwear",
    subtype: "chore jacket",
    material: "cotton",
    warmth: 3,
    colors: ["brown"],
  });

  function at(family: StyleFamily, parts: Garment[], weatherF: number): boolean {
    return lookFitsFamily(parts, family, slotOf, weatherF);
  }

  it("a cold Preppy or Tailored look may wear a field, suede, or Harrington jacket", () => {
    for (const jacket of [field, suede, harrington]) {
      for (const f of [44, 50, 51, 52, 54]) {
        assert.equal(at("preppy", [oxford, chinos, loafers, jacket], f), true, `${jacket.name} ${f}`);
        assert.equal(at("tailored", [oxford, pleated, loafers, jacket], f), true, `${jacket.name} ${f}`);
      }
      assert.equal(at("preppy", [oxford, chinos, loafers, jacket], 55), false, jacket.name);
      assert.equal(at("tailored", [oxford, pleated, loafers, jacket], 55), false, jacket.name);
      assert.equal(at("tailored", [oxford, pleated, loafers, jacket], 58), false, jacket.name);
      assert.equal(fits("preppy", [oxford, chinos, loafers, jacket]), false, jacket.name);
    }
    assert.equal(at("preppy", [crew, chinos, loafers, field], 44), true);
    assert.equal(at("preppy", [oxford, chinos, loafers, chore], 44), false);
    assert.equal(at("tailored", [oxford, pleated, loafers, chore], 44), false);
    assert.equal(dressOuterTempF({ highF: 55, f: 51, measured: true }), 55);
    assert.equal(dressOuterTempF({ f: 52, measured: true }), 52);
    assert.equal(dressOuterTempF({ f: 44, measured: false }), undefined);
  });

  it("the four kept rules still block", () => {
    assert.equal(at("preppy", [cable, chinos, loafers, sport], 44), false);
    assert.equal(at("tailored", [cable, pleated, loafers, sport], 44), false);
    assert.equal(at("preppy", [cable, chinos, loafers, field], 44), false);
    assert.equal(at("workwear", [flannel, relaxedJeans, loafers, field], 44), false);
    assert.equal(at("workwear", [flannel, relaxedJeans, sneakers, field], 44), false);
    assert.equal(at("workwear", [flannel, pleated, boots, field], 44), false);
    assert.equal(at("preppy", [oxford, chinos, sneakers, field], 44), false);
    const linen = piece({ id: "g_linen_cold", name: "pink linen shirt", category: "top", subtype: "shirt", material: "linen" });
    const flannelTrousers = piece({
      id: "g_flan_cold",
      name: "grey flannel trousers",
      category: "bottom",
      subtype: "trousers",
      material: "flannel",
      colors: ["grey"],
    });
    assert.equal(at("tailored", [linen, flannelTrousers, loafers, field], 44), false);
    assert.ok(
      passesRules([linen, flannelTrousers, loafers], { occasion: "tailored", season: "fall", weatherF: 44 }).failed.includes("XC-SEA-5"),
    );
    const plaidShirt = piece({ id: "g_plaid_shirt", name: "brown plaid shirt", category: "top", subtype: "shirt", colors: ["brown"] });
    const plaidBlazer = piece({
      id: "g_plaid_blazer",
      name: "navy plaid blazer",
      category: "outerwear",
      subtype: "blazer",
      material: "wool",
      colors: ["navy"],
    });
    assert.ok(
      passesRules([plaidShirt, chinos, loafers, plaidBlazer], { occasion: "preppy", season: "fall", weatherF: 44 }).failed.includes("XC-PAT-1"),
    );
  });
});
