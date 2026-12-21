import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import {
  avoidedUniformLine,
  clashes,
  coreComboKey,
  pairKey,
  pickLook,
  sameScaleChecks,
  slotOf,
  todayOccasion,
} from "./style.ts";
import type { DailyDrop, Garment, WearEntry } from "./types.ts";


/** These draws assume a fall day. A December or January clock would dress the fixture as winter. */
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-10-14T16:00:00.000Z") });
function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> &
    Partial<Garment>,
): Garment {
  const g: Garment = {
    colors: ["olive"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["fall"],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
  /* Every rule is pass or fail now: a rack of one colour and one cloth would fail its own colour rules
     (COL-11), so an untagged piece takes the colour its name says, else a plain one for its slot. */
  if (partial.colors == null) {
    const said = /\b(light blue|navy|white|grey|khaki|indigo|brown|olive|cream|tan|black|charcoal|burgundy|green|pink)\b/.exec(`${g.name} ${g.subtype}`.toLowerCase())?.[1];
    g.colors = [said ?? ({ top: "white", bottom: "khaki", footwear: "brown", outerwear: "navy" } as Record<string, string>)[g.category] ?? "olive"];
  }
  return g;
}

/* A fall weekday above 72F asks for no jacket, so these jacket-less racks can dress; the season is fall, not the reading's. */
const opts = {
  occasion: "weekday" as const,
  season: "fall" as const,
  weather: { f: 73, label: "Warm", code: 2, measured: true },
};

const tue = new Date(2026, 9, 6, 12, 0, 0);
const sat = new Date(2026, 9, 10, 12, 0, 0);

function datedDrop(partial: Pick<DailyDrop, "date"> & Partial<DailyDrop>): DailyDrop {
  return { garmentIds: [], worn: false, ...partial };
}

describe("todayOccasion", () => {
  it("follows the local day when the drop is missing or from another date", () => {
    assert.equal(todayOccasion(null, "2026-10-06", tue), "weekday");
    assert.equal(todayOccasion(null, "2026-10-10", sat), "weekend");
    assert.equal(
      todayOccasion(datedDrop({ date: "2026-10-05", occasion: "weekend" }), "2026-10-06", tue),
      "weekday",
    );
    assert.equal(
      todayOccasion(datedDrop({ date: "2026-10-06", occasion: "out" }), "2026-10-06", tue),
      "out",
    );
    assert.equal(
      todayOccasion(datedDrop({ date: "2026-10-06" }), "2026-10-06", tue),
      "weekday",
    );
  });
});

describe("slotOf", () => {
  it("a loafer tagged bottom is still footwear, never pants", () => {
    assert.equal(
      slotOf(piece({ id: "x", name: "Navy loafers", category: "bottom", subtype: "loafer" })),
      "footwear",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Brown suede mules", category: "other", subtype: "" })),
      "footwear",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Olive chinos", category: "bottom", subtype: "chino" })),
      "bottom",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Boot cut jeans", category: "other", subtype: "jean" })),
      "bottom",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Black 90s hoodie", category: "outerwear", subtype: "hoodie" })),
      "top",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Flag sweatshirt", category: "top", subtype: "sweatshirt" })),
      "top",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Navy bomber", category: "outerwear", subtype: "bomber" })),
      "outerwear",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Brown jacket", category: "top", subtype: "" })),
      "outerwear",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Grey hoodie", category: "top", subtype: "hoodie" })),
      "top",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Brown fleece jacket", category: "outerwear", subtype: "fleece" })),
      "top",
    );
    assert.equal(
      slotOf(piece({ id: "x", name: "Navy vest", category: "outerwear", subtype: "vest" })),
      "top",
    );
  });

  it("two checks of the same scale are flagged; gingham plus fair isle is not", () => {
    const small = piece({ id: "g", name: "Blue gingham", category: "top", subtype: "gingham" });
    const small2 = piece({ id: "g2", name: "Red gingham", category: "bottom", subtype: "trouser" });
    const fair = piece({ id: "f", name: "Fair isle knit", category: "top", subtype: "fair isle" });
    const window = piece({ id: "w", name: "Windowpane jacket", category: "outerwear", subtype: "blazer" });
    assert.equal(sameScaleChecks([small, small2]), true);
    assert.equal(sameScaleChecks([small, fair]), false);
    assert.equal(sameScaleChecks([small, window]), false);
  });
});

describe("pickLook", () => {
  const tops = [1, 2, 3, 4, 5].map((n) =>
    piece({ id: `t${n}`, name: `Shirt ${n}`, category: "top", subtype: "oxford" }),
  );
  const bottoms = [1, 2, 3, 4, 5].map((n) =>
    piece({ id: `b${n}`, name: `Chino ${n}`, category: "bottom", subtype: "chino" }),
  );
  const shoes = [
    piece({ id: "s1", name: "Navy loafers", category: "other", subtype: "loafer" }),
    piece({ id: "s2", name: "White sneakers", category: "footwear", subtype: "sneaker" }),
    piece({ id: "s3", name: "Brown mules", category: "footwear", subtype: "mule" }),
    piece({ id: "s4", name: "Black boots", category: "footwear", subtype: "boot" }),
    piece({
      id: "s5",
      name: "Tan loafer",
      category: "bottom",
      subtype: "loafer",
    }),
  ];
  const closet = [...tops, ...bottoms, ...shoes];

  it("sees all 15 eligible ids, not just 3 tagged perfectly", () => {
    const seen = new Set<string>();
    let prev: string[] = [];
    for (let i = 0; i < 80; i++) {
      const ids = pickLook(closet, { ...opts, previousIds: prev, salt: 1_000 + i * 17 });
      assert.equal(ids.length, 3, `look ${i} should be top+bottom+footwear`);
      for (const id of ids) seen.add(id);
      prev = ids;
    }
    assert.ok(seen.size >= 12, `eligible ids seen: ${[...seen].join(",")} (${seen.size})`);
  });

  it("skip 3 times yields three different triples, sharing at most one with the last", () => {
    const looks: string[][] = [];
    let prev: string[] = [];
    const exclude: string[] = [];
    for (let i = 0; i < 3; i++) {
      const ids = pickLook(closet, {
        ...opts,
        previousIds: prev,
        salt: 50_000 + i,
        excludeKeys: exclude,
        minSlotChange: prev.length ? 2 : 0,
        requireSilhouetteChange: prev.length > 0,
      });
      looks.push(ids);
      if (prev.length) {
        const share = ids.filter((id) => prev.includes(id)).length;
        assert.ok(share <= 1, `skip ${i} shared ${share}: ${ids} vs ${prev}`);
      }
      exclude.push([...ids].sort().join("|"));
      prev = ids;
    }
    const keys = looks.map((ids) => [...ids].sort().join(","));
    assert.equal(new Set(keys).size, 3, `triples: ${keys.join(" | ")}`);
  });

  it("loafers are never selected as the bottom", () => {
    for (let i = 0; i < 20; i++) {
      const ids = pickLook(closet, opts);
      const pieces = ids.map((id) => closet.find((g) => g.id === id)!);
      const bottom = pieces.find((g) => slotOf(g) === "bottom");
      assert.ok(bottom, "weekday look needs a bottom");
      assert.equal(slotOf(bottom), "bottom");
      assert.doesNotMatch(
        `${bottom.subtype} ${bottom.name}`,
        /loafer|mule|sneaker|boot|shoe/i,
      );
      const feet = pieces.filter((g) => slotOf(g) === "footwear");
      for (const s of feet) {
        assert.equal(slotOf(s), "footwear");
      }
    }
  });

  it("out wears the loafers while loafers are owned; jeans are first-class and may come up", () => {
    const mix = [
      piece({ id: "tee", name: "Striped shirt", category: "top", subtype: "shirt", formality: 3 }),
      piece({ id: "ox", name: "Navy oxford", category: "top", subtype: "oxford", formality: 3 }),
      piece({ id: "jeans", name: "Cream jeans", category: "bottom", subtype: "jean", formality: 2 }),
      piece({ id: "tr", name: "Navy trousers", category: "bottom", subtype: "trouser", formality: 4 }),
      piece({ id: "sn", name: "White sneakers", category: "footwear", subtype: "sneaker", formality: 1 }),
      piece({ id: "lf", name: "Brown loafers", category: "footwear", subtype: "loafer", formality: 3 }),
    ];
    const prev = ["tee", "jeans", "sn"];
    let jeans = 0;
    for (let i = 0; i < 12; i++) {
      const ids = pickLook(mix, {
        occasion: "out",
        weather: opts.weather,
        previousIds: prev,
        salt: i + 1,
      });
      assert.ok(ids.length >= 3, `out found nothing: ${ids.join(",")}`);
      assert.ok(ids.includes("lf"), `shoes should be loafers: ${ids.join(",")}`);
      assert.ok(!ids.includes("sn"), `out wore sneakers beside loafers: ${ids.join(",")}`);
      if (ids.includes("jeans")) jeans += 1;
    }
    /* No rule bans jeans from Out; the draw is not "trousers win". */
    assert.ok(jeans >= 1, "jeans never drawn on Out in 12 seeds");
  });

  it("does not put a loafer on the legs when it is the only 'bottom' tag", () => {
    const tiny = [
      piece({ id: "t", name: "Olive shirt", category: "top", subtype: "shirt" }),
      piece({
        id: "fake",
        name: "Navy loafers",
        category: "bottom",
        subtype: "loafer",
      }),
    ];
    assert.equal(slotOf(tiny[1]!), "footwear");
    /* No real bottom: the rules (one top, one bottom, one pair of shoes) admit no look, and the loafers are never the legs. */
    const ids = pickLook(tiny, opts);
    assert.deepEqual(ids, []);
  });

  it("does not mix a 90s hoodie with pleated trousers and loafers", () => {
    const mix = [
      piece({
        id: "hood",
        name: "Black 90s hoodie",
        category: "outerwear",
        subtype: "hoodie",
        formality: 2,
      }),
      piece({
        id: "ox",
        name: "White oxford",
        category: "top",
        subtype: "oxford",
        formality: 3,
      }),
      piece({
        id: "pleat",
        name: "Cream pleated trousers",
        category: "bottom",
        subtype: "trouser",
        formality: 4,
      }),
      piece({
        id: "jean",
        name: "Indigo jeans",
        category: "bottom",
        subtype: "jean",
        formality: 2,
      }),
      piece({
        id: "lf",
        name: "Navy loafers",
        category: "footwear",
        subtype: "loafer",
        formality: 3,
      }),
      piece({
        id: "sn",
        name: "White sneakers",
        category: "footwear",
        subtype: "sneaker",
        formality: 1,
      }),
    ];
    /* A hoodie over pleated trousers is a rule (XC-TEX-4), not a penalty: the rule check refuses it. */
    assert.equal(clashes([mix[0]!, mix[2]!, mix[4]!]) || !pickLook([mix[0]!, mix[2]!, mix[4]!], { occasion: "weekend", weather: opts.weather, salt: 3 }).includes("pleat"), true);
    const cool = {
      occasion: "weekend" as const,
      season: "fall" as const,
      weather: { f: 60, label: "Mild", code: 3, measured: true },
    };
    for (let i = 0; i < 16; i++) {
      const ids = pickLook(mix, { ...cool, salt: i + 1 });
      const hasHood = ids.includes("hood");
      const hasPleat = ids.includes("pleat");
      const hasLf = ids.includes("lf");
      assert.ok(
        !(hasHood && hasPleat && hasLf),
        `hoodie + pleat + loafer: ${ids.join(",")}`,
      );
    }
  });

  it("40° drop never picks linen camp as the only top if a knit exists", () => {
    const closet = [
      piece({
        id: "camp",
        name: "Linen camp collar",
        category: "top",
        subtype: "camp shirt",
        warmth: 1,
      }),
      piece({ id: "knit", name: "Grey merino", category: "top", subtype: "knit", warmth: 3, colors: ["grey"], seasons: ["fall", "winter"] }),
      piece({ id: "ch", name: "Khaki chinos", category: "bottom", subtype: "chino", colors: ["khaki"], seasons: ["fall", "winter"] }),
      piece({ id: "lf", name: "Navy loafers", category: "footwear", subtype: "loafer", colors: ["navy"], seasons: ["fall", "winter"] }),
      piece({ id: "coat", name: "Camel wool overcoat", category: "outerwear", subtype: "overcoat", warmth: 5, colors: ["camel"], material: "wool", seasons: ["fall", "winter"] }),
    ];
    for (let i = 0; i < 16; i++) {
      const ids = pickLook(closet, {
        occasion: "weekday",
        season: "winter",
        weather: { f: 40, label: "Cold", code: 3, measured: true },
        salt: i + 1,
      });
      assert.ok(ids.length >= 3, `nothing at 40F: ${ids.join(",")}`);
      assert.ok(ids.includes("knit") || !ids.includes("camp"), `camp without knit: ${ids.join(",")}`);
      if (ids.includes("camp") && !ids.includes("knit")) {
        assert.fail("linen camp as the only top");
      }
    }
  });

  it("locked loafer stays when occasion changes", () => {
    const closet = [
      piece({ id: "ox", name: "White oxford", category: "top", subtype: "oxford" }),
      piece({ id: "polo", name: "Navy polo", category: "top", subtype: "polo" }),
      piece({ id: "tr", name: "Charcoal trousers", category: "bottom", subtype: "trouser", formality: 4 }),
      piece({ id: "ch", name: "Khaki chinos", category: "bottom", subtype: "chino" }),
      piece({ id: "lf", name: "Navy loafers", category: "footwear", subtype: "loafer" }),
      piece({ id: "sn", name: "White sneakers", category: "footwear", subtype: "sneaker", formality: 1 }),
    ];
    const dinner = pickLook(closet, {
      occasion: "out",
      weather: opts.weather,
      lockedIds: ["lf"],
    });
    assert.ok(dinner.includes("lf"), `out lost loafer: ${dinner.join(",")}`);
    assert.ok(!dinner.includes("hood"));
    const week = pickLook(closet, {
      occasion: "weekday",
      weather: opts.weather,
      lockedIds: ["lf"],
      previousIds: dinner,
    });
    assert.ok(week.includes("lf"), `weekday lost loafer: ${week.join(",")}`);
  });

  it("avoids last week's chino + loafer pair unless locked", () => {
    const closet = [
      piece({ id: "ox", name: "White oxford", category: "top", subtype: "oxford" }),
      piece({ id: "polo", name: "Navy polo", category: "top", subtype: "polo" }),
      piece({ id: "ch", name: "Cream chino", category: "bottom", subtype: "chino" }),
      piece({ id: "tr", name: "Navy trousers", category: "bottom", subtype: "trouser", formality: 4 }),
      piece({ id: "lf", name: "Navy loafers", category: "footwear", subtype: "loafer" }),
      piece({ id: "lf2", name: "Brown loafers", category: "footwear", subtype: "loafer" }),
    ];
    const repeats = new Set([pairKey("ch", "lf")]);
    let other = 0;
    for (let i = 0; i < 12; i++) {
      const ids = pickLook(closet, {
        occasion: "weekday",
        weather: opts.weather,
        repeatPairs: repeats,
      });
      const hasPair = ids.includes("ch") && ids.includes("lf");
      if (!hasPair) other += 1;
    }
    assert.ok(other >= 1, "should sometimes pick a different pair");
    const journal: WearEntry[] = [
      {
        date: "2026-09-12",
        garmentIds: ["ox", "ch", "lf"],
        verdict: "worn",
      },
    ];
    const reused = avoidedUniformLine(journal, ["polo", "ch", "lf"], closet, "2026-09-13");
    assert.equal(reused, "Same Cream chino + Navy loafers as last wear.");
    const fresh = avoidedUniformLine(journal, ["polo", "tr", "lf2"], closet, "2026-09-13");
    assert.equal(fresh, null);
  });

  it("10× Skip on a 40-piece fixture → ≥8 distinct combos; no id in all 10", () => {
    const g: Garment[] = [
      ...Array.from({ length: 15 }, (_, i) =>
        piece({
          id: `t${i + 1}`,
          name: i % 3 === 0 ? `Navy polo ${i}` : `Oxford ${i}`,
          category: "top",
          subtype: i % 3 === 0 ? "polo" : "oxford",
        }),
      ),
      ...Array.from({ length: 15 }, (_, i) =>
        piece({
          id: `b${i + 1}`,
          name: i % 2 ? `Jean ${i}` : `Chino ${i}`,
          category: "bottom",
          subtype: i % 2 ? "jean" : "chino",
        }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        piece({
          id: `s${i + 1}`,
          name: i % 2 ? `Sneaker ${i}` : `Loafer ${i}`,
          category: "footwear",
          subtype: i % 2 ? "sneaker" : "loafer",
        }),
      ),
    ];
    const usedCount = new Map<string, number>();
    for (const x of g) usedCount.set(x.id, 99);
    const combos: string[] = [];
    const hits = new Map<string, number>();
    let prev: string[] = [];
    const exclude: string[] = [];
    for (let i = 0; i < 10; i++) {
      const ids = pickLook(g, {
        ...opts,
        salt: i + 1,
        previousIds: prev,
        excludeKeys: exclude,
        usedCount,
        minSlotChange: prev.length ? 2 : 0,
        requireSilhouetteChange: prev.length > 0,
      });
      assert.ok(ids.length >= 3, `skip ${i} empty`);
      const key = coreComboKey(ids, g);
      combos.push(key);
      exclude.push(key);
      for (const id of ids) hits.set(id, (hits.get(id) ?? 0) + 1);
      prev = ids;
    }
    assert.ok(new Set(combos).size >= 8, `combos ${combos.join(" / ")}`);
    for (const [id, n] of hits) {
      assert.ok(n < 10, `${id} in all 10`);
    }
  });

  it("locked hoodie pairs with jean and sneaker, not pleat + loafer", () => {
    const closet = [
      piece({ id: "hood", name: "Black 90s hoodie", category: "top", subtype: "hoodie", formality: 2 }),
      piece({ id: "ox", name: "White oxford", category: "top", subtype: "oxford" }),
      piece({ id: "pleat", name: "Cream pleated trousers", category: "bottom", subtype: "trouser", formality: 4 }),
      piece({ id: "jean", name: "Indigo jeans", category: "bottom", subtype: "jean", formality: 2 }),
      piece({ id: "lf", name: "Navy loafers", category: "footwear", subtype: "loafer" }),
      piece({ id: "sn", name: "White sneakers", category: "footwear", subtype: "sneaker", formality: 1 }),
    ];
    for (let i = 0; i < 8; i++) {
      const ids = pickLook(closet, {
        occasion: "weekend",
        weather: opts.weather,
        lockedIds: ["hood"],
      });
      assert.ok(ids.includes("hood"));
      assert.ok(!(ids.includes("pleat") && ids.includes("lf")), `clash: ${ids.join(",")}`);
    }
  });
});

describe("cut fields on a closet that has none", () => {
  it("pickLook still returns a look when no piece carries cut fields", () => {
    const closet = [
      piece({ id: "ox", name: "White oxford", category: "top", subtype: "oxford" }),
      piece({ id: "ch", name: "Khaki chinos", category: "bottom", subtype: "chino" }),
      piece({ id: "lf", name: "Brown loafers", category: "footwear", subtype: "loafer" }),
    ];
    const ids = pickLook(closet, { occasion: "weekend", weather: { f: 62, label: "Mild", code: 1 } });
    assert.ok(ids.includes("ox"));
    assert.ok(ids.includes("ch"));
    assert.ok(ids.includes("lf"));
  });
});
