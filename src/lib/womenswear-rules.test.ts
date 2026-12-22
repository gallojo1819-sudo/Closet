import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { passesRules } from "./stylist/legal.ts";
import type { Garment } from "./types.ts";
import { W_PROP_1, W_SHOE_COLD, W_SHOE_WET } from "./womenswear-rules.ts";

function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> &
    Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: ["spring", "summer", "fall", "winter"],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-09-12T12:00:00.000Z",
    ...partial,
  };
}

const dress = piece({
  id: "dress",
  name: "navy midi dress",
  category: "dress",
  subtype: "midi dress",
  colors: ["navy"],
  warmth: 3,
});
const loafers = piece({
  id: "loafers",
  name: "brown loafers",
  category: "footwear",
  subtype: "loafers",
  material: "leather",
  colors: ["brown"],
  warmth: 2,
});
const flats = piece({
  id: "flats",
  name: "black ballet flats",
  category: "footwear",
  subtype: "ballet flats",
  material: "leather",
  colors: ["black"],
  warmth: 2,
});
const sandals = piece({
  id: "sandals",
  name: "black sandals",
  category: "footwear",
  subtype: "sandals",
  material: "leather",
  colors: ["black"],
  warmth: 1,
});
const openHeels = piece({
  id: "open-heels",
  name: "black open-toe heels",
  category: "footwear",
  subtype: "heels",
  material: "leather",
  colors: ["black"],
  warmth: 1,
});
const heels = piece({
  id: "heels",
  name: "black heels",
  category: "footwear",
  subtype: "heels",
  material: "leather",
  colors: ["black"],
  warmth: 2,
});
const suedeHeels = piece({
  id: "suede-heels",
  name: "brown suede heels",
  category: "footwear",
  subtype: "heels",
  material: "suede",
  colors: ["brown"],
  warmth: 2,
});
const suedeBoots = piece({
  id: "suede-boots",
  name: "brown suede ankle boots",
  category: "footwear",
  subtype: "ankle boots",
  material: "suede",
  colors: ["brown"],
  warmth: 3,
});
const ankleBoots = piece({
  id: "ankle",
  name: "black ankle boots",
  category: "footwear",
  subtype: "ankle boots",
  material: "leather",
  colors: ["black"],
  warmth: 3,
});
const kneeBoots = piece({
  id: "knee",
  name: "black knee-high boots",
  category: "footwear",
  subtype: "knee-high boots",
  material: "leather",
  colors: ["black"],
  warmth: 3,
});
const blouse = piece({
  id: "blouse",
  name: "white blouse",
  category: "top",
  subtype: "blouse",
  colors: ["white"],
  warmth: 2,
});
const bigBlouse = piece({
  id: "big-blouse",
  name: "ivory oversized blouse",
  category: "top",
  subtype: "blouse",
  colors: ["ivory"],
  warmth: 2,
  cutFit: "oversized",
});
const skirt = piece({
  id: "skirt",
  name: "navy midi skirt",
  category: "bottom",
  subtype: "midi skirt",
  colors: ["navy"],
});
const wideSkirt = piece({
  id: "wide-skirt",
  name: "black full midi skirt",
  category: "bottom",
  subtype: "midi skirt",
  colors: ["black"],
  legCut: "wide",
});
const croppedJacket = piece({
  id: "crop-jacket",
  name: "black cropped jacket",
  category: "outerwear",
  subtype: "cropped jacket",
  colors: ["black"],
  warmth: 3,
  cutLength: "cropped",
});
const coat = piece({
  id: "coat",
  name: "navy wool coat",
  category: "outerwear",
  subtype: "wool coat",
  material: "wool",
  colors: ["navy"],
  warmth: 5,
});
const trench = piece({
  id: "trench",
  name: "beige trench",
  category: "outerwear",
  subtype: "trench",
  colors: ["beige"],
  warmth: 3,
});
const sweater = piece({
  id: "sweater",
  name: "navy wool sweater",
  category: "top",
  subtype: "knit",
  material: "wool",
  colors: ["navy"],
  warmth: 4,
});
const trousers = piece({
  id: "trousers",
  name: "charcoal wool trousers",
  category: "bottom",
  subtype: "trousers",
  material: "wool",
  colors: ["charcoal"],
  warmth: 3,
});
const oxford = piece({
  id: "oxford",
  name: "light blue oxford",
  category: "top",
  subtype: "oxford",
  colors: ["light blue"],
});
const chinos = piece({
  id: "chinos",
  name: "khaki chinos",
  category: "bottom",
  subtype: "chino",
  colors: ["khaki"],
});

const cold = { weatherF: 42, conditions: { highF: 42 } };
const mild = { weatherF: 68, conditions: { highF: 68 } };

describe("womenswear rules", () => {
  it("fails sandals and open heels under a measured high of 50, and keeps loafers and boots", () => {
    const sandalLook = passesRules([dress, sandals], {
      occasion: "weekend",
      season: "fall",
      ...cold,
      wardrobe: "womens",
    });
    assert.equal(sandalLook.pass, false);
    assert.ok(
      sandalLook.failed.includes(W_SHOE_COLD),
      sandalLook.failed.join(","),
    );

    const open = passesRules([dress, openHeels], {
      occasion: "weekend",
      season: "fall",
      ...cold,
      wardrobe: "both",
    });
    assert.ok(open.failed.includes(W_SHOE_COLD), open.failed.join(","));

    const warm = passesRules([dress, sandals], {
      occasion: "weekend",
      season: "fall",
      ...mild,
      wardrobe: "womens",
    });
    assert.equal(
      warm.failed.includes(W_SHOE_COLD),
      false,
      warm.failed.join(","),
    );
    assert.equal(warm.pass, true, warm.failed.join(","));

    const closed = passesRules([dress, heels], {
      occasion: "weekend",
      season: "fall",
      ...cold,
      wardrobe: "womens",
    });
    assert.equal(
      closed.failed.includes(W_SHOE_COLD),
      false,
      closed.failed.join(","),
    );

    for (const shoe of [ankleBoots, kneeBoots, loafers, flats]) {
      const look = passesRules([dress, shoe], {
        occasion: "weekend",
        season: "fall",
        ...cold,
        wardrobe: "womens",
      });
      assert.equal(
        look.failed.includes(W_SHOE_COLD),
        false,
        `${shoe.name}: ${look.failed.join(",")}`,
      );
    }

    const winterLoafers = passesRules([sweater, trousers, loafers, coat], {
      occasion: "weekend",
      season: "winter",
      weatherF: 35,
      conditions: { highF: 35 },
      wardrobe: "womens",
    });
    assert.equal(winterLoafers.pass, true, winterLoafers.failed.join(","));
    assert.equal(winterLoafers.failed.includes(W_SHOE_COLD), false);

    const winterFlats = passesRules(
      [
        dress,
        { ...flats, colors: ["brown"], name: "brown ballet flats" },
        coat,
      ],
      {
        occasion: "weekend",
        season: "winter",
        weatherF: 35,
        conditions: { highF: 35 },
        wardrobe: "womens",
      },
    );
    assert.equal(
      winterFlats.failed.includes(W_SHOE_COLD),
      false,
      winterFlats.failed.join(","),
    );
    assert.equal(winterFlats.pass, true, winterFlats.failed.join(","));

    const mens = passesRules([dress, sandals], {
      occasion: "weekend",
      season: "fall",
      ...cold,
      wardrobe: "mens",
    });
    const absent = passesRules([dress, sandals], {
      occasion: "weekend",
      season: "fall",
      ...cold,
    });
    assert.equal(mens.failed.includes(W_SHOE_COLD), false);
    assert.equal(absent.failed.includes(W_SHOE_COLD), false);
    assert.deepEqual(mens.failed, absent.failed);
  });

  it("fails suede heels and boots on a wet day", () => {
    const wet = { weatherF: 68, conditions: { highF: 68, wet: true } };
    const suede = passesRules([dress, suedeHeels, trench], {
      occasion: "weekend",
      season: "fall",
      ...wet,
      wardrobe: "womens",
    });
    assert.ok(suede.failed.includes(W_SHOE_WET), suede.failed.join(","));

    const boots = passesRules([dress, suedeBoots, trench], {
      occasion: "weekend",
      season: "fall",
      ...wet,
      wardrobe: "both",
    });
    assert.ok(boots.failed.includes(W_SHOE_WET), boots.failed.join(","));

    const dry = passesRules([dress, suedeHeels], {
      occasion: "weekend",
      season: "fall",
      ...mild,
      wardrobe: "womens",
    });
    assert.equal(dry.failed.includes(W_SHOE_WET), false, dry.failed.join(","));

    const leather = passesRules([dress, heels, trench], {
      occasion: "weekend",
      season: "fall",
      ...wet,
      wardrobe: "womens",
    });
    assert.equal(
      leather.failed.includes(W_SHOE_WET),
      false,
      leather.failed.join(","),
    );

    const suedeLoafer = piece({
      id: "suede-loafer",
      name: "brown suede loafers",
      category: "footwear",
      subtype: "loafers",
      material: "suede",
      colors: ["brown"],
    });
    const loaf = passesRules([blouse, skirt, suedeLoafer, trench], {
      occasion: "weekend",
      season: "fall",
      ...wet,
      wardrobe: "womens",
    });
    assert.equal(
      loaf.failed.includes(W_SHOE_WET),
      false,
      loaf.failed.join(","),
    );
  });

  it("fails a voluminous top on a voluminous bottom unless one is tucked, cropped, or a cropped jacket meets a midi", () => {
    const volume = passesRules([bigBlouse, wideSkirt, flats], {
      occasion: "weekend",
      season: "fall",
      ...mild,
      wardrobe: "womens",
    });
    assert.ok(volume.failed.includes(W_PROP_1), volume.failed.join(","));

    const tucked = passesRules(
      [{ ...bigBlouse, notes: "tucked" }, wideSkirt, flats],
      {
        occasion: "weekend",
        season: "fall",
        ...mild,
        wardrobe: "both",
      },
    );
    assert.equal(
      tucked.failed.includes(W_PROP_1),
      false,
      tucked.failed.join(","),
    );

    const croppedTop = passesRules(
      [{ ...bigBlouse, cutLength: "cropped" }, wideSkirt, flats],
      {
        occasion: "weekend",
        season: "fall",
        ...mild,
        wardrobe: "womens",
      },
    );
    assert.equal(
      croppedTop.failed.includes(W_PROP_1),
      false,
      croppedTop.failed.join(","),
    );

    const withJacket = passesRules(
      [bigBlouse, wideSkirt, flats, croppedJacket],
      {
        occasion: "weekend",
        season: "fall",
        ...mild,
        wardrobe: "womens",
      },
    );
    assert.equal(
      withJacket.failed.includes(W_PROP_1),
      false,
      withJacket.failed.join(","),
    );

    const midiDress = passesRules(
      [
        dress,
        loafers,
        { ...croppedJacket, colors: ["navy"], name: "navy cropped jacket" },
      ],
      {
        occasion: "weekend",
        season: "fall",
        ...mild,
        wardrobe: "womens",
      },
    );
    assert.equal(midiDress.pass, true, midiDress.failed.join(","));

    const mens = passesRules([bigBlouse, wideSkirt, flats], {
      occasion: "weekend",
      season: "fall",
      ...mild,
      wardrobe: "mens",
    });
    assert.equal(mens.failed.includes(W_PROP_1), false);
  });

  it("leaves a menswear look unchanged in mens, absent, and both", () => {
    const look = [oxford, chinos, loafers];
    const ctx = {
      occasion: "weekend" as const,
      season: "fall" as const,
      ...mild,
    };
    const absent = passesRules(look, ctx);
    const mens = passesRules(look, { ...ctx, wardrobe: "mens" });
    const both = passesRules(look, { ...ctx, wardrobe: "both" });
    assert.deepEqual(mens.failed, absent.failed);
    assert.deepEqual(both.failed, absent.failed);
    assert.equal(both.failed.includes(W_SHOE_COLD), false);
    assert.equal(both.failed.includes(W_SHOE_WET), false);
    assert.equal(both.failed.includes(W_PROP_1), false);
  });
});
