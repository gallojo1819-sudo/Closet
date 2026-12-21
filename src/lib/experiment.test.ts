import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickDropIds } from "./drop-pick.ts";
import { EXPERIMENT_BOOK_QUOTA, EXPERIMENT_KEY, readExperiment } from "./experiment.ts";
import { isCrossLaneMix } from "./experiment-mix.ts";
import { selectBook } from "./lookbook-book.ts";
import { bookSupply } from "./lookbook-supply.ts";
import { livePool } from "./rack.ts";
import { seasonFromWeather } from "./season.ts";
import { clashes } from "./style.ts";
import { STYLE_FAMILIES, type StyleFamily } from "./style-family.ts";
import { experimentOnlyLook, ruleFails, ruleHits } from "./stylist/legal.ts";
import { emptyTaste } from "./taste.ts";
import type { Garment } from "./types.ts";

const CLOSET = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8")) as Garment[],
);

function named(part: string): Garment {
  const hit = CLOSET.find((g) => g.name.toLowerCase().includes(part));
  assert.ok(hit, part);
  return hit!;
}

function g(partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["fall"],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
}

describe("experiment", () => {
  it("defaults off and the storage key is the only new device key", () => {
    assert.equal(readExperiment(), false);
    assert.equal(EXPERIMENT_KEY, "closet.experiment.v1");
    const today = readFileSync(new URL("../routes/index.tsx", import.meta.url), "utf8");
    const book = readFileSync(new URL("../routes/lookbook.tsx", import.meta.url), "utf8");
    assert.match(today, /ExperimentSwitch/);
    assert.match(book, /ExperimentSwitch/);
    assert.match(book, /\$\{experiment \? ":exp" : ""\}/);
    const sw = readFileSync(new URL("../components/closet/experiment-switch.tsx", import.meta.url), "utf8");
    assert.match(sw, /role="switch"/);
    assert.match(sw, /aria-checked=\{on\}/);
    assert.match(sw, /min-h-\[44px\]/);
    assert.equal(/score|rating|star/i.test(sw), false);
  });

  it("off keeps Today ids identical to the base pick", () => {
    const state = {
      garments: CLOSET,
      journal: [],
      drop: null,
      taste: emptyTaste(),
    };
    const a = pickDropIds(state, { daily: { season: "fall" }, today: "2026-11-14", occasion: "weekday" });
    const b = pickDropIds(state, { daily: { season: "fall" }, today: "2026-11-14", occasion: "weekday", experiment: false });
    assert.deepEqual(a.ids, b.ids);
  });

  it("on lets a relaxed jacket over a tailored trouser and a one-step formality spread through", () => {
    const jacket = named("denim jacket");
    const trouser = named("pleated trousers");
    const shirt = CLOSET.find((g) => g.category === "top")!;
    const loafer = CLOSET.find((g) => /loafer/.test(`${g.name} ${g.subtype}`))!;
    const look = [shirt, trouser, loafer, jacket];
    const ctx = { occasion: "weekend" as const, season: "fall" as const, weatherF: 62, pool: CLOSET };
    const off = ruleFails(look, ctx);
    const on = ruleFails(look, { ...ctx, experiment: true });
    const constructed = [
      g({ id: "t_form2", name: "Navy oxford", category: "top", subtype: "oxford", formality: 4 }),
      g({ id: "b_form2", name: "Grey wool trousers", category: "bottom", subtype: "trouser", formality: 4, material: "wool" }),
      g({ id: "s_form2", name: "Brown loafers", category: "footwear", subtype: "loafer", formality: 4, material: "leather" }),
      g({ id: "j_form2", name: "Blue denim jacket", category: "outerwear", subtype: "denim jacket", formality: 2, material: "denim" }),
    ];
    const form2Ctx = { occasion: "weekend" as const, season: "fall" as const, weatherF: 62 };
    const form2Hits = ruleHits(constructed, form2Ctx);
    assert.equal(form2Hits.hard.includes("JKT-FORM-2"), false);
    assert.ok(form2Hits.soft.includes("JKT-FORM-2"));
    assert.equal(ruleFails(constructed, form2Ctx).includes("JKT-FORM-2"), true);
    assert.equal(ruleFails(constructed, { ...form2Ctx, experiment: true }).includes("JKT-FORM-2"), false);
    const spread = [
      named("cream embroidered shirt"),
      named("light blue striped trousers"),
      named("grey and white low-top sneakers"),
      named("toggle jacket"),
    ];
    const spreadCtx = { occasion: "weekday" as const, season: "fall" as const, weatherF: 68, pool: CLOSET };
    const spreadOff = ruleHits(spread, spreadCtx);
    assert.ok(spreadOff.soft.includes("JKT-FORM-1"));
    assert.equal(spreadOff.hard.includes("JKT-FORM-1"), false);
    assert.ok(ruleFails(spread, spreadCtx).includes("JKT-FORM-1"));
    assert.equal(ruleFails(spread, { ...spreadCtx, experiment: true }).includes("JKT-FORM-1"), false);
    assert.ok(on.length <= off.length);
  });

  it("on still blocks linen with flannel, a sport coat over a cable knit, weather, and hard formality", () => {
    const linen = named("linen shirt");
    const flannel = CLOSET.find((g) => /flannel/.test(g.name) && g.category === "bottom") ?? named("flannel");
    const loafer = CLOSET.find((g) => /loafer/.test(`${g.name} ${g.subtype}`))!;
    const clash = [linen, flannel, loafer];
    assert.equal(clashes(clash), true);
    assert.ok(ruleFails(clash, { occasion: "weekend", season: "fall", weatherF: 62, experiment: true }).length > 0);

    const blazer = named("navy blazer");
    const cable = named("cable-knit sweater");
    const trouser = named("pleated trousers");
    const coatLook = [cable, trouser, loafer, blazer];
    const coatFails = ruleFails(coatLook, { occasion: "weekday", season: "fall", weatherF: 58, experiment: true, pool: CLOSET });
    assert.ok(coatFails.includes("JKT-LAY-2") || coatFails.includes("CUT-KNIT-1"));

    const hardSpread = [
      g({ id: "t_hard", name: "White tee", category: "top", subtype: "tee", formality: 1, colors: ["white"] }),
      g({ id: "b_hard", name: "Navy wool trousers", category: "bottom", subtype: "trouser", formality: 5, material: "wool" }),
      g({ id: "s_hard", name: "Black oxford shoes", category: "footwear", subtype: "oxford", formality: 5, material: "leather", colors: ["black"] }),
      g({ id: "j_hard", name: "Navy blazer", category: "outerwear", subtype: "blazer", formality: 5, material: "wool" }),
    ];
    const hardHits = ruleHits(hardSpread, { occasion: "out", season: "fall", weatherF: 62 });
    assert.ok(hardHits.hard.includes("JKT-FORM-1"));
    assert.ok(ruleFails(hardSpread, { occasion: "out", season: "fall", weatherF: 62, experiment: true }).includes("JKT-FORM-1"));

    const summer = named("linen shirt");
    const cold = ruleFails([summer, trouser, loafer], { occasion: "weekday", season: "winter", weatherF: 32, experiment: true, pool: CLOSET });
    assert.ok(cold.length > 0);
  });

  it("a FAMILY-only cross-lane look can pass on a family chip, and the book keeps at most two such looks", () => {
    const mix = [named("cream embroidered shirt"), named("light blue striped trousers"), named("grey and white low-top sneakers")];
    assert.equal(isCrossLaneMix(mix), true);
    assert.equal(clashes(mix), false);
    const ctx = { occasion: "modern", season: "summer" as const, weatherF: 82, pool: CLOSET };
    const hits = ruleHits(mix, ctx);
    assert.deepEqual(hits.hard, ["FAMILY"]);
    assert.equal(ruleFails(mix, ctx).includes("FAMILY"), true);
    assert.equal(ruleFails(mix, { ...ctx, experiment: true }).includes("FAMILY"), false);
    assert.equal(experimentOnlyLook(mix, ctx), true);

    const weather = { f: 82, highF: 84, label: "x", code: 0, measured: true as const, wet: false, windy: false };
    const conditions = { highF: 84, wet: false, windy: false };
    const bookCtx = { occasion: "modern", season: "summer" as const, weatherF: 82, pool: CLOSET, conditions };
    const offSupply = bookSupply(CLOSET, "modern", weather, { season: "summer", taste: emptyTaste(), widen: true });
    const onSupply = bookSupply(CLOSET, "modern", weather, { season: "summer", taste: emptyTaste(), widen: true, experiment: true });
    assert.ok(onSupply.looks.filter((look) => experimentOnlyLook(look, bookCtx)).length <= EXPERIMENT_BOOK_QUOTA);
    const key = (look: Garment[]) => look.map((g) => g.id).sort().join(".");
    const offBook = selectBook(offSupply.looks, {
      season: "summer",
      weatherF: 82,
      occasion: "modern",
      pool: CLOSET,
      conditions,
      max: 5,
      supply: offSupply.looks,
    });
    const onBook = selectBook(onSupply.looks, {
      season: "summer",
      weatherF: 82,
      occasion: "modern",
      pool: CLOSET,
      conditions,
      max: 5,
      supply: onSupply.looks,
      baseSupply: onSupply.baseLooks,
      experiment: true,
    });
    const extra = onBook.looks.filter((look) => experimentOnlyLook(look, bookCtx));
    assert.ok(extra.length <= EXPERIMENT_BOOK_QUOTA, `experiment-only ${extra.length}`);
    const onKeys = new Set(onBook.looks.map(key));
    for (const look of offBook.looks) assert.equal(onKeys.has(key(look)), true, look.map((g) => g.name).join(" + "));
    assert.ok(onBook.looks.length <= 5);
  });

  it("a full chapter swaps looks 04–05 for experiment-only mixes and keeps 01–03", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-14T16:00:00.000Z") });
    try {
    const temps: { family: StyleFamily; f: number }[] = [
      { family: "preppy", f: 72 },
      { family: "modern", f: 72 },
      { family: "tailored", f: 72 },
    ];
    const key = (look: Garment[]) => look.map((g) => g.id).sort().join(".");
    for (const { family, f } of temps) {
      const season = seasonFromWeather(f, new Date("2026-11-14T16:00:00.000Z"));
      const weather = { f, highF: f, label: "x", code: 0, measured: true as const, wet: false, windy: false };
      const conditions = { highF: f, wet: false, windy: false };
      const bookCtx = { occasion: family, season, weatherF: f, pool: CLOSET, conditions };
      const offSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true });
      assert.equal(offSupply.looks.length, 5, `${family} ${f} off supply`);
      const onSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true, experiment: true });
      const offBook = selectBook(offSupply.looks, {
        season,
        weatherF: f,
        occasion: family,
        pool: CLOSET,
        conditions,
        max: 5,
        supply: offSupply.looks,
      });
      const onBook = selectBook(onSupply.looks, {
        season,
        weatherF: f,
        occasion: family,
        pool: CLOSET,
        conditions,
        max: 5,
        supply: onSupply.looks,
        baseSupply: onSupply.baseLooks,
        experiment: true,
      });
      assert.equal(onBook.looks.length, 5, `${family} ${f} on book`);
      const pageCards = [...offSupply.looks, ...onSupply.looks];
      const pageBook = selectBook(pageCards, {
        season,
        weatherF: f,
        occasion: family,
        pool: CLOSET,
        conditions,
        max: 5,
        supply: onSupply.looks,
        baseSupply: onSupply.baseLooks,
        experiment: true,
      });
      for (let i = 0; i < 3; i += 1) {
        assert.equal(key(pageBook.looks[i]!), key(offBook.looks[i]!), `${family} ${f} page look 0${i + 1}`);
      }
      const extra = onBook.looks.filter((look) => experimentOnlyLook(look, bookCtx));
      assert.ok(extra.length >= 1 && extra.length <= EXPERIMENT_BOOK_QUOTA, `${family} ${f} experiment-only ${extra.length}`);
      for (const look of extra) {
        const at = onBook.looks.findIndex((row) => key(row) === key(look));
        assert.ok(at >= 3, `${family} ${f} experiment look in slot ${at + 1}`);
      }
      for (let i = 0; i < 3; i += 1) {
        assert.equal(key(onBook.looks[i]!), key(offBook.looks[i]!), `${family} ${f} look 0${i + 1}`);
      }
    }
    } finally {
      mock.timers.reset();
    }
  });

  it("a short chapter keeps every Experiment-off look when Experiment is on", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-14T16:00:00.000Z") });
    try {
    const chapters: { family: StyleFamily; f: number }[] = [
      { family: "streetwear", f: 72 },
      { family: "workwear", f: 72 },
      { family: "workwear", f: 82 },
      { family: "workwear", f: 84 },
    ];
    const key = (look: Garment[]) => look.map((g) => g.id).sort().join(".");
    for (const { family, f } of chapters) {
      const season = seasonFromWeather(f, new Date("2026-11-14T16:00:00.000Z"));
      const weather = { f, highF: f, label: "x", code: 0, measured: true as const, wet: false, windy: false };
      const conditions = { highF: f, wet: false, windy: false };
      const bookCtx = { occasion: family, season, weatherF: f, pool: CLOSET, conditions };
      const offSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true });
      const onSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true, experiment: true });
      const offBook = selectBook(offSupply.looks, {
        season,
        weatherF: f,
        occasion: family,
        pool: CLOSET,
        conditions,
        max: 5,
        supply: offSupply.looks,
      });
      assert.equal(offBook.looks.length, 4, `${family} ${f} off book`);
      const onBook = selectBook(onSupply.looks, {
        season,
        weatherF: f,
        occasion: family,
        pool: CLOSET,
        conditions,
        max: 5,
        supply: onSupply.looks,
        baseSupply: onSupply.baseLooks,
        experiment: true,
      });
      const onKeys = new Set(onBook.looks.map(key));
      for (const look of offBook.looks) assert.equal(onKeys.has(key(look)), true, `${family} ${f} ${look.map((g) => g.name).join(" + ")}`);
      const extra = onBook.looks.filter((look) => experimentOnlyLook(look, bookCtx));
      assert.ok(extra.length <= EXPERIMENT_BOOK_QUOTA, `${family} ${f} experiment-only ${extra.length}`);
      assert.ok(onBook.looks.length <= 5);
    }
    } finally {
      mock.timers.reset();
    }
  });

  it("a full chapter with no legal mix keeps the Experiment-off book", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-14T16:00:00.000Z") });
    try {
    const family: StyleFamily = "modern";
    const f = 42;
    const season = seasonFromWeather(f, new Date("2026-11-14T16:00:00.000Z"));
    const weather = { f, highF: f, label: "x", code: 0, measured: true as const, wet: false, windy: false };
    const conditions = { highF: f, wet: false, windy: false };
    const offSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true });
    assert.equal(offSupply.looks.length, 5);
    const onSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true, experiment: true });
    const opts = {
      season,
      weatherF: f,
      occasion: family,
      pool: CLOSET,
      conditions,
      max: 5,
    };
    const offBook = selectBook(offSupply.looks, { ...opts, supply: offSupply.looks });
    const onBook = selectBook(onSupply.looks, {
      ...opts,
      supply: onSupply.looks,
      baseSupply: onSupply.baseLooks,
      experiment: true,
    });
    const key = (look: Garment[]) => look.map((g) => g.id).sort().join(".");
    assert.deepEqual(onBook.looks.map(key), offBook.looks.map(key));
    } finally {
      mock.timers.reset();
    }
  });

  it("Experiment-off supply and book match the base sweep", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-11-14T16:00:00.000Z") });
    try {
    const snap = JSON.parse(readFileSync(new URL("./__fixtures__/experiment-off-book.json", import.meta.url), "utf8")) as Record<
      string,
      { supply: string[]; book: string[] }
    >;
    const key = (look: Garment[]) => look.map((g) => g.id).sort().join(".");
    const temps = [30, 42, 52, 62, 72, 84];
    for (const family of STYLE_FAMILIES) {
      for (const f of temps) {
        const season = seasonFromWeather(f, new Date("2026-11-14T16:00:00.000Z"));
        const weather = { f, highF: f, label: "x", code: 0, measured: true as const, wet: false, windy: false };
        const conditions = { highF: f, wet: false, windy: false };
        const offSupply = bookSupply(CLOSET, family, weather, { season, taste: emptyTaste(), widen: true });
        const offBook = selectBook(offSupply.looks, {
          season,
          weatherF: f,
          occasion: family,
          pool: CLOSET,
          conditions,
          max: 5,
          supply: offSupply.looks,
        });
        const id = `${family}/${f}`;
        const row = snap[id];
        assert.ok(row, id);
        assert.deepEqual(offSupply.looks.map(key), row!.supply, `${id} supply`);
        assert.deepEqual(offBook.looks.map(key), row!.book, `${id} book`);
      }
    }
    } finally {
      mock.timers.reset();
    }
  });

  it("typed vetoes still apply with Experiment on", () => {
    const shirt = CLOSET.find((g) => g.category === "top")!;
    const trouser = named("pleated trousers");
    const loafer = CLOSET.find((g) => /loafer/.test(`${g.name} ${g.subtype}`))!;
    const taste = { ...emptyTaste(), vetoes: [{ kind: "piece" as const, id: shirt.id, source: "ask" as const }] };
    const fails = ruleFails([shirt, trouser, loafer], {
      occasion: "weekday",
      season: "fall",
      weatherF: 62,
      experiment: true,
      taste,
      pool: CLOSET,
    });
    assert.ok(fails.includes("VETO-PIECE"));
  });
});
