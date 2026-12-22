import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rackNotes, WOMENSWEAR_GAP_TITLES, womenswearGaps } from "./gaps.ts";
import type { Garment } from "./types.ts";
import { todayISO } from "./utils.ts";
import {
  realPieceCount,
  whatsMissing,
  whatsMissingShell,
  WHATS_MISSING_MAX_ITEMS,
  WHATS_MISSING_MIN_PIECES,
  type WhatsMissingView,
} from "./whats-missing.ts";

/* Same house-name pin as gaps.test.ts. Case-sensitive, so a garment word like "knit polo" does not trip it. */
const HOUSE_NAMES = /\b(Polo|Purple Label|RRL|ALD|Faloni|545|Sweet Stable|Italian summer|Italian winter|Ralph)\b/;
const SHOP_WORDS = /\b(buy|shop|shopping|cart|store|price|\$|order|checkout|amazon|link)\b/i;
const RATING_WORDS = /\b(score|rating|rated|grade|percent|%)\b/i;
const RATING_MARKS = /\d+\s*\/\s*100|\d+\s*%/;
const JOE = /\bjoe\b/i;

function piece(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: ["fall"],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: false,
    archived: false,
    wornOn: ["2026-09-10"],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
}

function oxfordHole(): Garment[] {
  return [
    piece({
      id: "k1",
      name: "Navy knit",
      category: "top",
      subtype: "knit",
      colors: ["navy"],
    }),
    piece({
      id: "b1",
      name: "Cream trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["cream"],
    }),
    piece({
      id: "s1",
      name: "Navy loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["navy"],
    }),
  ];
}

function oxfordSix(): Garment[] {
  return [
    ...oxfordHole(),
    piece({
      id: "k2",
      name: "Cream knit",
      category: "top",
      subtype: "knit",
      colors: ["cream"],
    }),
    piece({
      id: "k3",
      name: "Grey knit",
      category: "top",
      subtype: "knit",
      colors: ["grey"],
    }),
    piece({
      id: "k4",
      name: "Olive knit",
      category: "top",
      subtype: "knit",
      colors: ["olive"],
    }),
  ];
}

function balancedRack(): Garment[] {
  const g = [
    piece({
      id: "oxw",
      name: "White oxford",
      category: "top",
      subtype: "oxford",
      colors: ["white"],
    }),
    piece({
      id: "lin",
      name: "White linen shirt",
      category: "top",
      subtype: "linen shirt",
      material: "linen",
      colors: ["white"],
      warmth: 1,
      seasons: ["summer"],
    }),
    piece({
      id: "k1",
      name: "Navy knit",
      category: "top",
      subtype: "knit",
      colors: ["navy"],
    }),
    piece({
      id: "b1",
      name: "Khaki chinos",
      category: "bottom",
      subtype: "chino",
      colors: ["khaki"],
    }),
    piece({
      id: "b2",
      name: "Olive trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["olive"],
    }),
    piece({
      id: "s1",
      name: "Brown loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["brown"],
    }),
    piece({
      id: "s2",
      name: "White mules",
      category: "footwear",
      subtype: "mule",
      colors: ["white"],
    }),
  ];
  for (const item of g) item.wornOn = [todayISO()];
  return g;
}

function sittingRack(): Garment[] {
  return [
    ...Array.from({ length: 5 }, (_, i) =>
      piece({
        id: `idle${i}`,
        name: `Sitting knit ${i}`,
        category: "top",
        subtype: "knit",
        colors: ["navy"],
        wornOn: [],
        createdAt: "2026-01-01T12:00:00.000Z",
      }),
    ),
    piece({
      id: "b1",
      name: "Cream trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["cream"],
      wornOn: [],
    }),
    piece({
      id: "s1",
      name: "Navy loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["navy"],
      wornOn: [],
    }),
  ];
}

function knitHeavy(): Garment[] {
  return [
    ...Array.from({ length: 4 }, (_, i) =>
      piece({
        id: `k${i}`,
        name: `Navy knit ${i}`,
        category: "top",
        subtype: "knit",
        colors: ["navy"],
      }),
    ),
    piece({
      id: "b1",
      name: "Navy chinos",
      category: "bottom",
      subtype: "chino",
      colors: ["navy"],
    }),
    piece({
      id: "s1",
      name: "Brown loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["brown"],
    }),
  ];
}

function tailored(): Garment[] {
  return [
    piece({
      id: "oxn",
      name: "Navy oxford",
      category: "top",
      subtype: "oxford",
      colors: ["navy"],
    }),
    piece({
      id: "k1",
      name: "Cream knit",
      category: "top",
      subtype: "knit",
      colors: ["cream"],
    }),
    piece({
      id: "b1",
      name: "Cream trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["cream"],
    }),
    piece({
      id: "b2",
      name: "Charcoal trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["charcoal"],
    }),
    piece({
      id: "s1",
      name: "Navy loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["navy"],
    }),
    piece({
      id: "s2",
      name: "Brown loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["brown"],
    }),
  ];
}

function manyHoles(): Garment[] {
  return [
    ...Array.from({ length: 4 }, (_, i) =>
      piece({
        id: `nk${i}`,
        name: `Navy knit ${i}`,
        category: "top",
        subtype: "knit",
        colors: ["navy"],
        warmth: 2,
      }),
    ),
    piece({
      id: "b1",
      name: "Cream trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["cream"],
      warmth: 1,
      seasons: ["summer"],
    }),
    piece({
      id: "b2",
      name: "Navy chinos",
      category: "bottom",
      subtype: "chino",
      colors: ["navy"],
    }),
    piece({
      id: "b3",
      name: "Burgundy cords",
      category: "bottom",
      subtype: "cord",
      colors: ["burgundy"],
    }),
    piece({
      id: "s1",
      name: "Navy loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["navy"],
    }),
    piece({
      id: "s2",
      name: "White sneakers",
      category: "footwear",
      subtype: "sneaker",
      colors: ["white"],
    }),
  ];
}

function oneUnlockCloset(): Garment[] {
  return [
    piece({
      id: "k1",
      name: "Navy knit",
      category: "top",
      subtype: "knit",
      colors: ["navy"],
    }),
    piece({
      id: "k2",
      name: "Cream knit",
      category: "top",
      subtype: "knit",
      colors: ["cream"],
    }),
    piece({
      id: "k3",
      name: "Grey knit",
      category: "top",
      subtype: "knit",
      colors: ["grey"],
    }),
    piece({
      id: "k4",
      name: "Olive knit",
      category: "top",
      subtype: "knit",
      colors: ["olive"],
    }),
    piece({
      id: "b1",
      name: "Cream trousers",
      category: "bottom",
      subtype: "trouser",
      colors: ["cream"],
    }),
    piece({
      id: "s1",
      name: "Navy loafers",
      category: "footwear",
      subtype: "loafer",
      colors: ["navy"],
    }),
  ];
}

function viewBlob(view: WhatsMissingView): string {
  const parts = [view.summary];
  for (const item of view.items) {
    parts.push(item.title, item.body, item.unlockLine ?? "", ...item.worksWith);
  }
  return parts.join(" | ");
}

function assertCopy(view: WhatsMissingView) {
  const blob = viewBlob(view);
  assert.equal(HOUSE_NAMES.test(blob), false, blob);
  assert.equal(SHOP_WORDS.test(blob), false, blob);
  assert.equal(RATING_WORDS.test(blob), false, blob);
  assert.equal(RATING_MARKS.test(blob), false, blob);
  assert.equal(JOE.test(blob), false, blob);
}

function gapTitles(garments: Garment[]): string[] {
  return rackNotes(garments)
    .filter((n) => n.title !== "The rack is even" && n.title !== "Wear what’s sitting")
    .map((n) => n.title)
    .slice(0, WHATS_MISSING_MAX_ITEMS);
}

function shuffle<T>(list: T[], salt: number): T[] {
  const out = [...list];
  let s = salt;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

function cloneGarments(garments: Garment[]): Garment[] {
  return JSON.parse(JSON.stringify(garments)) as Garment[];
}

describe("whatsMissing", () => {
  it("hides under 6 real pieces; demo and archived do not count", () => {
    assert.equal(WHATS_MISSING_MIN_PIECES, 6);
    assert.equal(whatsMissing([]).show, false);
    assert.equal(whatsMissing(oxfordHole()).show, false);
    assert.equal(whatsMissing(oxfordHole().slice(0, 3)).show, false);
    const five = oxfordSix().slice(0, 5);
    assert.equal(realPieceCount(five), 5);
    assert.equal(whatsMissing(five).show, false);

    const padded = [
      ...five,
      piece({
        id: "d1",
        name: "Demo oxford",
        category: "top",
        subtype: "oxford",
        demo: true,
      }),
      piece({
        id: "a1",
        name: "Archived oxford",
        category: "top",
        subtype: "oxford",
        archived: true,
      }),
    ];
    assert.equal(realPieceCount(padded), 5);
    assert.equal(whatsMissing(padded).show, false);
    assert.deepEqual(whatsMissing(five), { show: false, items: [], summary: "" });
  });

  it("shows White oxford on a 6-piece hole, with cream trousers and navy loafers", () => {
    const g = oxfordSix();
    assert.ok(realPieceCount(g) >= 6);
    const view = whatsMissing(g);
    assert.equal(view.show, true);
    assert.equal(view.items[0]!.title, "White oxford");
    assert.ok(view.items[0]!.worksWith.includes("Cream trousers"), view.items[0]!.worksWith.join(","));
    assert.ok(view.items[0]!.worksWith.includes("Navy loafers"), view.items[0]!.worksWith.join(","));
    assert.equal(view.summary, view.items.length === 1 ? "1 gap" : `${view.items.length} gaps`);
    assertCopy(view);
  });

  it("hides a balanced rack: the even note is never a gap", () => {
    const g = balancedRack();
    assert.ok(realPieceCount(g) >= 6);
    assert.equal(rackNotes(g)[0]!.title, "The rack is even");
    const view = whatsMissing(g);
    assert.equal(view.show, false);
    assert.deepEqual(view.items, []);
  });

  it("never lists Wear what’s sitting", () => {
    const g = sittingRack();
    assert.ok(realPieceCount(g) >= 6);
    assert.equal(rackNotes(g)[0]!.title, "Wear what’s sitting");
    const view = whatsMissing(g);
    assert.equal(
      view.items.some((item) => item.title === "Wear what’s sitting"),
      false,
    );
    if (view.show) {
      assert.ok(view.items.some((item) => item.title === "White oxford"));
    }
    assertCopy(view);
  });

  it("keeps at most 4 items in rackNotes order", () => {
    const g = manyHoles();
    const view = whatsMissing(g);
    assert.ok(view.items.length <= WHATS_MISSING_MAX_ITEMS);
    assert.deepEqual(
      view.items.map((item) => item.title),
      gapTitles(g),
    );
    assertCopy(view);
  });

  it("unlock counts are stable integers; filling the gap drops the item", () => {
    const g = oxfordSix();
    const a = whatsMissing(g);
    const b = whatsMissing(g);
    assert.deepEqual(a, b);
    for (const item of a.items) {
      assert.equal(Number.isInteger(item.unlocks), true);
      assert.ok(item.unlocks >= 0);
      if (item.unlocks === 0) assert.equal(item.unlockLine, null);
      else if (item.unlocks === 1) {
        assert.equal(item.unlockLine, "Could finish 1 outfit with pieces you own.");
      } else {
        assert.equal(item.unlockLine, `Could finish ${item.unlocks} outfits with pieces you own.`);
      }
    }

    const filled = [
      ...g,
      piece({
        id: "oxw",
        name: "White oxford",
        category: "top",
        subtype: "oxford",
        colors: ["white"],
      }),
    ];
    const after = whatsMissing(filled);
    assert.equal(
      after.items.some((item) => item.title === "White oxford"),
      false,
    );

    const one = whatsMissing(oneUnlockCloset());
    const oxford = one.items.find((item) => item.title === "White oxford");
    assert.ok(oxford, one.items.map((item) => item.title).join(","));
    if (oxford!.unlocks === 1) {
      assert.equal(oxford!.unlockLine, "Could finish 1 outfit with pieces you own.");
    }
  });

  it("copy carries no house, shop, rating or per-user words", () => {
    for (const g of [oxfordSix(), sittingRack(), knitHeavy(), tailored(), manyHoles(), balancedRack()]) {
      assertCopy(whatsMissing(g));
    }
  });

  it("is deterministic; shuffle matches only when rackNotes is order-independent", () => {
    const knit = knitHeavy();
    const dress = tailored();
    assert.deepEqual(whatsMissing(knit), whatsMissing(knit));
    assert.deepEqual(whatsMissing(dress), whatsMissing(dress));

    const knitShuffled = shuffle(knit, 7);
    const dressShuffled = shuffle(dress, 11);
    const notesStable =
      JSON.stringify(rackNotes(knit)) === JSON.stringify(rackNotes(knitShuffled)) &&
      JSON.stringify(rackNotes(dress)) === JSON.stringify(rackNotes(dressShuffled));
    if (notesStable) {
      assert.deepEqual(whatsMissing(knit), whatsMissing(knitShuffled));
      assert.deepEqual(whatsMissing(dress), whatsMissing(dressShuffled));
    } else {
      assert.deepEqual(whatsMissing(knitShuffled), whatsMissing(knitShuffled));
      assert.deepEqual(whatsMissing(dressShuffled), whatsMissing(dressShuffled));
    }
  });

  it("does not mutate the input or leak a hypothetical piece", () => {
    const g = oxfordSix();
    const before = cloneGarments(g);
    const ids = g.map((item) => item.id);
    whatsMissing(g);
    assert.deepEqual(g, before);
    assert.deepEqual(
      g.map((item) => item.id),
      ids,
    );
    assert.equal(
      g.some((item) => item.id.startsWith("whats-missing:")),
      false,
    );
  });

  it("ignores closet.experiment.v1", () => {
    const g = oxfordSix();
    const store = new Map<string, string>();
    const fake = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
    try {
      store.delete("closet.experiment.v1");
      const off = whatsMissing(g);
      store.set("closet.experiment.v1", "1");
      const on = whatsMissing(g);
      assert.deepEqual(on, off);
    } finally {
      if (prev) Object.defineProperty(globalThis, "localStorage", prev);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
    const src = readFileSync(new URL("./whats-missing.ts", import.meta.url), "utf8");
    assert.equal(src.includes("closet.experiment.v1"), false);
    assert.equal(src.includes("experiment"), false);
  });

  it("keeps the 157-piece fixture view and a cheap synchronous shell", () => {
    const closet = JSON.parse(
      readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8"),
    ) as Garment[];
    const shellTimes: number[] = [];
    let shell = whatsMissingShell(closet);
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      shell = whatsMissingShell(closet);
      shellTimes.push(performance.now() - t0);
    }
    const shellMs = Math.max(...shellTimes);
    assert.ok(shellMs < 50, `shell ${shellMs.toFixed(1)}ms`);
    assert.equal(shell.show, true);
    for (const item of shell.items) {
      assert.equal(item.unlocks, 0);
      assert.equal(item.unlockLine, null);
    }

    const view = whatsMissing(closet);
    assert.deepEqual(view, FIXTURE_VIEW);
    assert.deepEqual(whatsMissing(closet, { wardrobe: "mens" }), view);
    assert.deepEqual(whatsMissingShell(closet, { wardrobe: "mens" }), shell);
    assert.deepEqual(
      shell.items.map((item) => ({ title: item.title, body: item.body, worksWith: item.worksWith })),
      view.items.map((item) => ({ title: item.title, body: item.body, worksWith: item.worksWith })),
    );

    const noLeather = closet.filter((g) => !/loafer|mule/i.test(`${g.subtype} ${g.name}`));
    const t1 = performance.now();
    const thinShell = whatsMissingShell(noLeather);
    const thinMs = performance.now() - t1;
    assert.ok(thinMs < 50, `no-leather shell ${thinMs.toFixed(1)}ms`);
    assert.equal(thinShell.show, true);
    assert.ok(thinShell.items.length >= 3);

    whatsMissingShell(closet, { wardrobe: "womens" });
    const womensTimes: number[] = [];
    let womensShell = whatsMissingShell(closet, { wardrobe: "womens" });
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      womensShell = whatsMissingShell(closet, { wardrobe: "womens" });
      womensTimes.push(performance.now() - t0);
    }
    const womensMs = Math.max(...womensTimes);
    assert.ok(womensMs < 10, `womens shell ${womensMs.toFixed(1)}ms`);
    for (const item of womensShell.items) {
      assert.equal(WOMENSWEAR_GAP_TITLES.includes(item.title as (typeof WOMENSWEAR_GAP_TITLES)[number]), true, item.title);
      assert.equal(item.title === "White oxford" || item.title === "Khaki chino", false);
      assert.equal(item.unlocks, 0);
    }
    const bothTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      whatsMissingShell(closet, { wardrobe: "both" });
      bothTimes.push(performance.now() - t0);
    }
    assert.ok(Math.max(...bothTimes) < 10, `both shell ${Math.max(...bothTimes).toFixed(1)}ms`);
  });

  it("womens gaps stay on the womenswear list and both merges under the cap", () => {
    const six = oxfordSix();
    const hidden = whatsMissing(six.slice(0, 5), { wardrobe: "womens" });
    assert.equal(hidden.show, false);

    const womens = whatsMissing(six, { wardrobe: "womens" });
    assert.equal(womens.show, true);
    assert.ok(womens.items.length <= WHATS_MISSING_MAX_ITEMS);
    assert.deepEqual(
      womens.items.map((item) => item.title),
      ["White blouse or shirt", "Midi dress", "Neutral trench or jacket"],
    );
    for (const item of womens.items) {
      assert.equal(item.title === "White oxford" || item.title === "Khaki chino", false);
      assert.equal(WOMENSWEAR_GAP_TITLES.includes(item.title as (typeof WOMENSWEAR_GAP_TITLES)[number]), true);
    }
    assertCopy(womens);
    const withJacket = [
      ...six,
      piece({ id: "tr", name: "Beige trench", category: "outerwear", subtype: "trench", colors: ["beige"] }),
    ];
    const dressed = whatsMissing(withJacket, { wardrobe: "womens" });
    const midi = dressed.items.find((item) => item.title === "Midi dress");
    assert.ok(midi, dressed.items.map((item) => item.title).join(","));
    assert.ok(midi.unlocks >= 1, `midi dress unlocks ${midi.unlocks}`);

    const both = whatsMissingShell(six, { wardrobe: "both" });
    assert.deepEqual(
      both.items.map((item) => item.title),
      ["White oxford", "Linen camp shirt", "White blouse or shirt", "Midi dress"],
    );
    assert.equal(both.items.length, WHATS_MISSING_MAX_ITEMS);

    const full = [
      piece({ id: "bl", name: "Navy blouse", category: "top", subtype: "blouse", colors: ["navy"] }),
      piece({ id: "sk", name: "Black mini skirt", category: "bottom", subtype: "mini skirt", colors: ["black"] }),
      piece({ id: "sn", name: "White sneakers", category: "footwear", subtype: "sneaker", colors: ["white"] }),
      piece({ id: "md", name: "Black mini dress", category: "dress", subtype: "mini dress", colors: ["black"] }),
      piece({ id: "k1", name: "Grey knit", category: "top", subtype: "knit", colors: ["grey"] }),
      piece({ id: "k2", name: "Olive knit", category: "top", subtype: "knit", colors: ["olive"] }),
    ];
    const capped = whatsMissingShell(full, { wardrobe: "womens" });
    assert.deepEqual(
      capped.items.map((item) => item.title),
      WOMENSWEAR_GAP_TITLES.slice(0, WHATS_MISSING_MAX_ITEMS),
    );
    assert.deepEqual(
      womenswearGaps(full).map((note) => note.title),
      [...WOMENSWEAR_GAP_TITLES],
    );
    const flatsCloset = [
      piece({ id: "md2", name: "Black mini dress", category: "dress", subtype: "mini dress", colors: ["black"] }),
      piece({ id: "sn2", name: "White sneakers", category: "footwear", subtype: "sneaker", colors: ["white"] }),
      piece({ id: "tr2", name: "Beige trench", category: "outerwear", subtype: "trench", colors: ["beige"] }),
      piece({ id: "bl2", name: "Navy blouse", category: "top", subtype: "blouse", colors: ["navy"] }),
      piece({ id: "k5", name: "Grey knit", category: "top", subtype: "knit", colors: ["grey"] }),
      piece({ id: "k6", name: "Olive knit", category: "top", subtype: "knit", colors: ["olive"] }),
    ];
    const flats = whatsMissing(flatsCloset, { wardrobe: "womens" }).items.find(
      (item) => item.title === "Classic flats or loafers",
    );
    assert.ok(flats);
    assert.ok(flats.unlocks >= 1, `flats unlocks ${flats.unlocks}`);
  });
});

const FIXTURE_VIEW: WhatsMissingView = {
  show: true,
  items: [
    {
      title: "White oxford",
      body: "Tucked into the light blue striped trousers with the navy leather tassel loafers for a weekday. You have the bottom and the shoe. The cream ribbed half-zip sweater is doing the shirt’s job.",
      worksWith: ["light blue striped trousers", "navy leather tassel loafers"],
      unlocks: 980,
      unlockLine: "Could finish 980 outfits with pieces you own.",
    },
    {
      title: "Khaki chino",
      body: "navy sweater and the rest of the navy knits have no khaki or olive bottom — weekday is navy-on-navy. Earth tones sit better under navy. Not another navy knit.",
      worksWith: ["navy sweater", "navy leather tassel loafers"],
      unlocks: 782,
      unlockLine: "Could finish 782 outfits with pieces you own.",
    },
  ],
  summary: "2 gaps",
};
