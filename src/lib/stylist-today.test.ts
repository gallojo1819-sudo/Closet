/**
 * The stylist's "This look" is Today's look. The Today page, the dock and answerTodayAsk read
 * one selector (today-look.ts): the drop when it is dated today, else today's worn entry, else
 * the first queued week look, sorted as the page lists it. A swap that says "today" or "this
 * look" edits Today's ids, not the last answer. The user's own question stays in the thread:
 * restoreIfAskWrote puts back looks and the drop only, and the thread markup renders the
 * question as a bubble before the answer.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { StylistThread, replyLines, sessionMessages } from "@/components/shell/stylist-thread";
import { persistGate, useCloset } from "./store.ts";
import { answerTodayAsk, asksAboutToday, swapBaseIds } from "./stylist-page.ts";
import { recordStylistQuestion, restoreIfAskWrote } from "./stylist-thread.ts";
import { dailyPickWeather } from "./daily-pick.ts";
import { pickDropIds, pickDropWith, rerollWeather } from "./drop-pick.ts";
import { cardiganPiece, nonCollaredKnit } from "./outfit-rules.ts";
import { lookFitsSeason, pieceFitsSeason } from "./season.ts";
import { isTrueOuter, slotOf } from "./style.ts";
import { DELETED_SNEAKERS } from "./stylist/deleted.ts";
import { countsAsOuter, jacketInfo, slotPieces } from "./stylist/jackets.ts";
import { ruleFails } from "./stylist/legal.ts";
import { todayLookIds, todayLookPieces } from "./today-look.ts";
import { todaySuggestions } from "./today-suggest.ts";
import type { DailyDrop, Garment, Look, Occasion, StylistMessage } from "./types.ts";
import { liveSnapshot } from "./__fixtures__/snapshot.ts";

const CLOSET: Garment[] = liveSnapshot;
const TODAY = "2026-10-14";
const YESTERDAY = "2026-10-13";
const by = (category: Garment["category"], n: number) => CLOSET.filter((g) => g.category === category)[n]!;
/* A look of four owned pieces, listed out of the page's order on purpose. */
const LOOK = [by("footwear", 0), by("top", 0), by("outerwear", 0), by("bottom", 0)];
const LOOK_IDS = LOOK.map((g) => g.id);
const OTHER = [by("top", 1), by("bottom", 1), by("footwear", 1)].map((g) => g.id);
const drop = (date: string, garmentIds: string[]): DailyDrop => ({ date, garmentIds, worn: false, verdict: "pending", occasion: "weekday" });
const week = (garmentIds: string[]): Look => ({ id: "week_0", name: "w", occasion: "weekday", garmentIds, source: "ai", lookbook: true, createdAt: `${TODAY}T00:00:00.000Z` });

/** What the Today page renders: the same call its `shown` memo makes. */
const pageShown = (state: Parameters<typeof todayLookPieces>[0]) => todayLookPieces(state, TODAY).map((g) => g.id);

let gateWas = false;
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
  gateWas = persistGate.open;
  persistGate.open = false;
});
afterAll(() => {
  persistGate.open = gateWas;
  vi.useRealTimers();
});

describe("one selector for Today, the dock and the ask", () => {
  it("the drop dated today: the dock's ids are the page's ids, in the page's order", () => {
    const state = { drop: drop(TODAY, LOOK_IDS), journal: [], thisWeek: [], garments: CLOSET };
    const shown = pageShown(state);
    expect(new Set(shown)).toEqual(new Set(LOOK_IDS));
    expect(shown).not.toEqual(LOOK_IDS);
    expect(todayLookIds(state, TODAY)).toEqual(shown);
    const asked = answerTodayAsk({ ...state, today: TODAY });
    expect(asked.garmentIds).toEqual(shown);
    expect(asked.text).toMatch(/^Wear your /);
  });

  it("a drop dated yesterday is not today: the page shows today's worn entry, and so does the ask", () => {
    const state = {
      drop: drop(YESTERDAY, LOOK_IDS),
      journal: [{ date: TODAY, garmentIds: OTHER, verdict: "worn" }],
      thisWeek: [week(LOOK_IDS)],
      garments: CLOSET,
    };
    const shown = pageShown(state);
    expect(new Set(shown)).toEqual(new Set(OTHER));
    expect(answerTodayAsk({ ...state, today: TODAY }).garmentIds).toEqual(shown);
  });

  it("no drop and nothing worn: the week row fills the strip's empty days in order, today last", () => {
    /* One queued look lands on the earliest empty day, so today's cell is empty: the page and the
       ask both show the daily pick itself (today-look.ts), never nothing. */
    const one = { drop: null, journal: [], thisWeek: [week(OTHER)], garments: CLOSET, season: "fall" as const };
    const picked = pageShown(one);
    expect(picked.length).toBeGreaterThanOrEqual(3);
    expect(picked).not.toEqual([...OTHER].sort());
    const composed = answerTodayAsk({ ...one, today: TODAY });
    expect(composed.garmentIds).toEqual(picked);
    /* Seven queued looks reach today: the page's today cell and the ask are the same seventh look. */
    const seven = Array.from({ length: 7 }, (_, i) => ({ ...week(i === 6 ? OTHER : LOOK_IDS), id: `week_${i}` }));
    const full = { drop: null, journal: [], thisWeek: seven, garments: CLOSET };
    const shown = pageShown(full);
    expect(new Set(shown)).toEqual(new Set(OTHER));
    expect(answerTodayAsk({ ...full, today: TODAY }).garmentIds).toEqual(shown);
  });

  it("after the stylist answers \"what should I wear today?\" the ids are still Today's", () => {
    const state = { drop: drop(TODAY, LOOK_IDS), journal: [], thisWeek: [], garments: CLOSET };
    const before = pageShown(state);
    const answer = answerTodayAsk({ ...state, today: TODAY });
    expect(answer.garmentIds).toEqual(before);
    expect(pageShown(state)).toEqual(before);
  });
});

describe("a swap about today edits Today's look", () => {
  it("asksAboutToday reads today and this look", () => {
    expect(asksAboutToday("swap the shoes in this look")).toBe(true);
    expect(asksAboutToday("different jacket today")).toBe(true);
    expect(asksAboutToday("swap the shoes")).toBe(false);
  });

  it("todayIds lead when the ask says so; the session's last answer leads otherwise", () => {
    const todayIds = pageShown({ drop: drop(TODAY, LOOK_IDS), journal: [], thisWeek: [], garments: CLOSET });
    const page = { route: "today" as const, onScreenLookIds: [] as string[] };
    expect(swapBaseIds({ previousIds: OTHER, page, looks: [], drop: drop(TODAY, LOOK_IDS), todayIds, aboutToday: true, garments: CLOSET, today: TODAY })).toEqual(todayIds);
    expect(swapBaseIds({ previousIds: OTHER, page, looks: [], drop: drop(TODAY, LOOK_IDS), todayIds, aboutToday: false, garments: CLOSET, today: TODAY })).toEqual(OTHER);
    /* No answer this session and nothing on the page: Today's ids. */
    expect(swapBaseIds({ previousIds: undefined, page, looks: [], drop: drop(TODAY, LOOK_IDS), todayIds, garments: CLOSET, today: TODAY })).toEqual(todayIds);
  });
});

describe("the user's question stays in the thread", () => {
  it("restoreIfAskWrote puts back looks and the drop only; the store keeps the user message", () => {
    useCloset.setState({ garments: CLOSET, looks: [], messages: [], drop: drop(TODAY, LOOK_IDS), journal: [], thisWeek: [] });
    const before = useCloset.getState();
    const staged = recordStylistQuestion(before, "what should I wear today?");
    const snap = { looks: before.looks, drop: before.drop };
    useCloset.getState().pushMessage({ role: "user", text: "what should I wear today?" });
    useCloset.getState().pushMessage({ role: "stylist", text: "Wear your shirt with the trousers and the loafers.", garmentIds: LOOK_IDS });
    /* The ask wrote a look by mistake: the undo covers looks and the drop, nothing else. */
    useCloset.setState({ looks: [week(OTHER)], drop: drop(TODAY, OTHER) });
    const undo = restoreIfAskWrote(staged, snap, useCloset.getState(), false);
    expect(undo).not.toBeNull();
    expect(Object.keys(undo!).sort()).toEqual(["drop", "looks"]);
    useCloset.setState(undo!);
    const messages = useCloset.getState().messages;
    expect(messages.map((m) => m.role)).toEqual(["user", "stylist"]);
    expect(messages[0]!.text).toBe("what should I wear today?");
    expect(useCloset.getState().drop?.garmentIds).toEqual(LOOK_IDS);
    expect(useCloset.getState().looks).toEqual([]);
  });

  it("the thread markup renders the question as a bubble before the answer, in order", () => {
    const messages: StylistMessage[] = [
      { id: "m1", role: "user", text: "what should I wear today?", createdAt: `${TODAY}T10:00:01.000Z` },
      { id: "m2", role: "stylist", text: "Wear your shirt with the trousers and the loafers.", createdAt: `${TODAY}T10:00:02.000Z` },
      { id: "m3", role: "user", text: "swap the shoes in this look", createdAt: `${TODAY}T10:00:03.000Z` },
    ];
    const html = renderToStaticMarkup(createElement(StylistThread, { messages }));
    expect(html).toContain("data-stylist-thread");
    const users = html.match(/data-stylist-user/g) ?? [];
    expect(users.length).toBe(2);
    expect(html.indexOf("what should I wear today?")).toBeLessThan(html.indexOf("Wear your shirt"));
    expect(html.indexOf("Wear your shirt")).toBeLessThan(html.indexOf("swap the shoes in this look"));
    expect(renderToStaticMarkup(createElement(StylistThread, { messages: [] }))).toBe("");
    expect(replyLines("weekday\nWear your shirt with the trousers.")).toEqual(["Wear your shirt with the trousers."]);
  });

  it("only this session's messages are the thread; an earlier session's answer is not this look", () => {
    const old: StylistMessage = { id: "o", role: "stylist", text: "Wear your old look.", garmentIds: OTHER, createdAt: `${YESTERDAY}T18:00:00.000Z` };
    const now: StylistMessage = { id: "n", role: "user", text: "hello", createdAt: `${TODAY}T10:00:05.000Z` };
    expect(sessionMessages([old, now], `${TODAY}T10:00:00.000Z`)).toEqual([now]);
    expect(sessionMessages([old], `${TODAY}T10:00:00.000Z`)).toEqual([]);
  });
});

describe("Today's weather", () => {
  const SALT = 7;
  const nap = (g: Garment) => /suede|shearling|sherpa/i.test(`${g.material} ${g.subtype} ${g.name}`);
  const knitLayer = (g: Garment) => /\bknit\b|fleece|cardigan/i.test(`${g.material} ${g.subtype}`);
  const owned = (ids: readonly string[]) =>
    ids.map((id) => CLOSET.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
  const suedeShoe = (g: Garment) => slotOf(g) === "footwear" && /suede/i.test(`${g.material} ${g.name}`);
  const noSuedeShoes = CLOSET.filter((g) => !suedeShoe(g));

  /** A suede shoe is legal only when the same draw, with those shoes removed, finds nothing. */
  function assertSuedeOnlyAsLastResort(
    picked: { ids: readonly string[]; relaxed: readonly string[] },
    occasion: Occasion,
    weather: ReturnType<typeof dailyPickWeather>,
    salt: number,
    today: string,
  ) {
    if (!owned(picked.ids).some(suedeShoe)) return;
    expect(picked.relaxed, `${occasion} ${today} salt ${salt}`).toContain("JKT-WET-2");
    const again = pickDropWith(noSuedeShoes, weather, occasion, { salt, season: "fall", today });
    expect(again.ids.length, `${occasion} ${today} salt ${salt} without suede shoes`).toBeLessThan(3);
  }

  function assertDressed(ids: readonly string[], occasion: string) {
    expect(ids.length, occasion).toBeGreaterThanOrEqual(3);
    expect(ids.every((id) => CLOSET.some((g) => g.id === id)), occasion).toBe(true);
    for (const id of DELETED_SNEAKERS) expect(ids, occasion).not.toContain(id);
    const look = owned(ids);
    const outers = look.filter((g) => slotOf(g) === "outerwear" || isTrueOuter(g));
    expect(outers.some((g) => isTrueOuter(g) && !nap(g) && !knitLayer(g)), occasion).toBe(true);
    expect(outers.some(nap), occasion).toBe(false);
    expect(outers.some(knitLayer), occasion).toBe(false);
    const suedeShoe = look.some((g) => slotOf(g) === "footwear" && /suede/i.test(`${g.material} ${g.name}`));
    return suedeShoe;
  }

  it("a dry fall day with nothing frozen matches the bucket reading", () => {
    const bucket = dailyPickWeather("fall");
    expect(bucket).toEqual({ f: 64, label: "Mild", code: 2 });
    const plain = pickDropWith(CLOSET, { f: 64, label: "Mild", code: 2 }, "weekday", { salt: SALT, season: "fall", today: TODAY });
    const dry = pickDropWith(CLOSET, bucket, "weekday", { salt: SALT, season: "fall", today: TODAY });
    const explicit = pickDropWith(CLOSET, dailyPickWeather("fall", { wet: false, windy: false }), "weekday", {
      salt: SALT,
      season: "fall",
      today: TODAY,
    });
    expect(dry.ids).toEqual(plain.ids);
    expect(explicit.ids).toEqual(plain.ids);
    expect(dry.relaxed).toEqual(plain.relaxed);
  });

  it("a wet fall weekend and its Suggest looks wear a true outer, never suede", () => {
    const weather = dailyPickWeather("fall", { wet: true, highF: 60 });
    const picked = pickDropWith(CLOSET, weather, "weekend", { salt: SALT, season: "fall", today: TODAY });
    assertDressed(picked.ids, "weekend");
    assertSuedeOnlyAsLastResort(picked, "weekend", weather, SALT, TODAY);
    for (const occasion of ["weekend", "weekday", "travel"] as const satisfies readonly Occasion[]) {
      const sug = todaySuggestions(
        { garments: CLOSET, journal: [], drop: null },
        { todayIds: picked.ids, occasion, season: "fall", today: TODAY, conditions: { date: TODAY, wet: true, highF: 60 } },
      );
      expect(sug.alternates.length, occasion).toBeGreaterThan(0);
      for (const alt of sug.alternates) {
        assertDressed(alt.ids, occasion);
        if (!alt.pieces.some(suedeShoe)) continue;
        expect(alt.relaxed, occasion).toContain("JKT-WET-2");
        const bare = todaySuggestions(
          { garments: noSuedeShoes, journal: [], drop: null },
          { todayIds: [], occasion, season: "fall", today: TODAY, conditions: { date: TODAY, wet: true, highF: 60 } },
        );
        expect(bare.alternates, occasion).toEqual([]);
      }
    }
  });

  it("a suede shoe on a wet day is used only when the closet without one cannot dress", () => {
    const weather = dailyPickWeather("fall", { wet: true, highF: 60 });
    const occasions = ["weekday", "out", "weekend", "travel", "comfy"] as const satisfies readonly Occasion[];
    const dates = ["2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10"];
    const salts = [1, 2, 3, 4];
    for (const today of dates) {
      for (const salt of salts) {
        for (const occasion of occasions) {
          const picked = pickDropWith(CLOSET, weather, occasion, { salt, season: "fall", today });
          assertSuedeOnlyAsLastResort(picked, occasion, weather, salt, today);
        }
      }
    }
  }, 180_000);

  it("a windy summer weekday and out at 86F still return a look", () => {
    const weather = dailyPickWeather("summer", { windy: true, highF: 86 });
    for (const occasion of ["weekday", "out"] as const) {
      const picked = pickDropWith(CLOSET, weather, occasion, { salt: 1, season: "summer", today: "2026-07-15" });
      expect(picked.ids.length, occasion).toBeGreaterThanOrEqual(3);
      expect(picked.ids.every((id) => CLOSET.some((g) => g.id === id)), occasion).toBe(true);
    }
  });

  it("a Skip with a live wet snap and no frozen key matches the measured reading alone", () => {
    const live = { f: 60, label: "Rain", code: 61, measured: true, wet: true, windy: true, highF: 48 };
    const plain = { f: 60, label: "Rain", code: 61, measured: true };
    expect(rerollWeather(live, TODAY)).toEqual(plain);
    const previous = CLOSET.slice(0, 3).map((g) => g.id);
    const state = { garments: CLOSET, journal: [], drop: null, skipCount: 1 };
    const withLive = pickDropIds(state, { weather: live, previousIds: previous, today: TODAY, occasion: "weekday" });
    const measured = pickDropIds(state, { weather: plain, previousIds: previous, today: TODAY, occasion: "weekday" });
    expect(withLive.ids).toEqual(measured.ids);
    expect(withLive.relaxed).toEqual(measured.relaxed);
  });

  it("a frozen day replaces the live high, rain and wind on a Skip", () => {
    const mem = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => mem.get(key) ?? null,
        setItem: (key: string, value: string) => {
          mem.set(key, value);
        },
        removeItem: (key: string) => {
          mem.delete(key);
        },
        clear: () => mem.clear(),
        key: () => null,
        length: 0,
      },
    });
    try {
      mem.set("closet.today-conditions.v1", JSON.stringify({ date: TODAY, highF: 58, wet: true, windy: false }));
      const live = { f: 70, label: "Clear", code: 0, measured: true, wet: false, windy: true, highF: 80 };
      expect(rerollWeather(live, TODAY)).toEqual({
        f: 70,
        label: "Clear",
        code: 0,
        measured: true,
        highF: 58,
        wet: true,
        windy: false,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("December jacket weather", () => {
  const MILD_DAY = "2026-12-05";
  const COLD_DAY = "2026-12-15";
  const nap = (g: Garment) => /suede|shearling|sherpa/i.test(`${g.material ?? ""} ${g.subtype} ${g.name}`);
  const knitLayer = (g: Garment) => /\bknit\b|fleece|cardigan/i.test(`${g.material ?? ""} ${g.subtype}`);
  const owned = (ids: readonly string[]) =>
    ids.map((id) => CLOSET.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
  const leatherShoe = (g: Garment) => {
    const b = `${g.material ?? ""} ${g.name} ${g.subtype}`.toLowerCase();
    return !/suede/.test(b) && /leather|\bboots?\b/.test(b);
  };

  it("a mild dry December day dresses by the thermometer", () => {
    const weather = dailyPickWeather("winter", { highF: 65, wet: false, windy: false });
    const linen = CLOSET.find((g) => /linen/i.test(`${g.name} ${g.material}`) && (g.category === "top" || g.category === "dress"));
    expect(linen).toBeTruthy();
    expect(pieceFitsSeason(linen!, "winter")).toBe(false);
    const bottom = CLOSET.find((g) => g.category === "bottom")!;
    const shoe = CLOSET.find((g) => g.category === "footwear")!;
    expect(lookFitsSeason([linen!, bottom, shoe], "winter")).toBe(false);
    const asShorts: Garment = { ...bottom, id: "shorts-check", name: "navy shorts", subtype: "shorts" };
    expect(pieceFitsSeason(asShorts, "winter")).toBe(false);
    const shearlingOuter = (g: Garment) =>
      (g.category === "outerwear" || countsAsOuter(g)) && /shearling|sherpa/i.test(`${g.material ?? ""} ${g.subtype} ${g.name}`);
    for (const occasion of ["weekend", "travel"] as const) {
      const picked = pickDropWith(CLOSET, weather, occasion, { salt: 3, season: "winter", today: MILD_DAY });
      expect(picked.ids.length, occasion).toBeGreaterThanOrEqual(3);
      for (const id of DELETED_SNEAKERS) expect(picked.ids, occasion).not.toContain(id);
      const look = owned(picked.ids);
      expect(look.some(shearlingOuter), occasion).toBe(false);
      expect(look.some((g) => g.id === linen!.id), occasion).toBe(false);
      const failed = ruleFails(look, {
        occasion,
        season: "winter",
        weatherF: 65,
        conditions: { highF: 65, wet: false, windy: false },
        pool: CLOSET,
        relax: picked.relaxed,
      });
      expect(failed, occasion).toEqual([]);
      const sug = todaySuggestions(
        { garments: CLOSET, journal: [], drop: null },
        { todayIds: picked.ids, occasion, season: "winter", today: MILD_DAY, conditions: { date: MILD_DAY, highF: 65, wet: false, windy: false } },
      );
      expect(sug.alternates.length, occasion).toBeGreaterThan(0);
      for (const alt of sug.alternates) expect(alt.pieces.filter(shearlingOuter).map((g) => g.name), occasion).toEqual([]);
    }
  }, 120_000);

  it("a cold wet December day is a legal non-suede look", () => {
    const weather = dailyPickWeather("winter", { highF: 38, wet: true, windy: false });
    for (const occasion of ["weekday", "weekend", "out", "travel"] as const) {
      const picked = pickDropWith(CLOSET, weather, occasion, { salt: 4, season: "winter", today: COLD_DAY });
      expect(picked.ids.length, occasion).toBeGreaterThanOrEqual(3);
      for (const id of DELETED_SNEAKERS) expect(picked.ids, occasion).not.toContain(id);
      const look = owned(picked.ids);
      const outer = look.find((g) => countsAsOuter(g));
      expect(outer, occasion).toBeTruthy();
      expect(nap(outer!), occasion).toBe(false);
      expect(knitLayer(outer!), occasion).toBe(false);
      expect(isTrueOuter(outer!), occasion).toBe(true);
      const shoe = look.find((g) => slotOf(g) === "footwear");
      expect(shoe, occasion).toBeTruthy();
      if (nap(shoe!)) expect(picked.relaxed, occasion).toContain("JKT-WET-2");
      else expect(leatherShoe(shoe!), occasion).toBe(true);
      const failed = ruleFails(look, {
        occasion,
        season: "winter",
        weatherF: 38,
        conditions: { highF: 38, wet: true, windy: false },
        pool: CLOSET,
        relax: picked.relaxed,
      });
      expect(failed, occasion).toEqual([]);
      expect(picked.relaxed, occasion).not.toContain("JKT-WET-1");
    }
  }, 180_000);

  it("a cold wet day puts a knit under a non-suede mid jacket", () => {
    const weather = dailyPickWeather("winter", { highF: 40, wet: true, windy: false });
    const knitUnder = (g: Parameters<typeof nonCollaredKnit>[0]) => nonCollaredKnit(g) || cardiganPiece(g);
    for (const occasion of ["weekday", "weekend", "out", "travel"] as const) {
      for (let salt = 0; salt < 24; salt += 1) {
        const where = `${occasion} salt ${salt}`;
        const picked = pickDropWith(CLOSET, weather, occasion, { salt, season: "winter", today: COLD_DAY });
        expect(picked.ids.length, where).toBeGreaterThanOrEqual(3);
        for (const id of DELETED_SNEAKERS) expect(picked.ids, where).not.toContain(id);
        const look = owned(picked.ids);
        expect(look.some(nap), where).toBe(false);
        const slots = slotPieces(look);
        const under = slots.mid ?? slots.top;
        expect(under && knitUnder(under), where).toBe(true);
        const outer = look.find((g) => countsAsOuter(g));
        expect(outer, where).toBeTruthy();
        expect(nap(outer!), where).toBe(false);
        expect(jacketInfo(outer!).weight, where).toBe("mid");
        const shoe = look.find((g) => slotOf(g) === "footwear");
        expect(shoe && leatherShoe(shoe), where).toBe(true);
        const failed = ruleFails(look, {
          occasion,
          season: "winter",
          weatherF: 40,
          conditions: { highF: 40, wet: true, windy: false },
          pool: CLOSET,
          relax: picked.relaxed,
        });
        expect(failed, where).toEqual([]);
      }
    }
  }, 180_000);

  it("a Harrington over the cream cable fails JKT-LAY-5, and with no mid fails JKT-COV-2 in winter", () => {
    const donor = CLOSET.find((g) => g.category === "outerwear" && g.warmth === 3 && !/suede|shearling|sherpa/i.test(`${g.material} ${g.name}`));
    expect(donor).toBeTruthy();
    const harrington: Garment = {
      ...donor!,
      id: "g_v8836tq76i9r",
      name: "Grey Harrington Jacket",
      category: "outerwear",
      subtype: "",
      material: "",
      warmth: 3,
      colors: ["grey"],
      brand: "",
      notes: "",
      fit: "regular",
    };
    const sweater = CLOSET.find((g) => g.id === "g_mqjsmpqgwwvm")!;
    const bottom = CLOSET.find((g) => g.category === "bottom")!;
    const shoe = CLOSET.find((g) => g.category === "footwear" && /leather/i.test(`${g.material} ${g.name}`))!;
    const pool = [...CLOSET, harrington];
    const layered = ruleFails([sweater, bottom, shoe, harrington], { occasion: "weekend", season: "fall", pool });
    expect(layered).toContain("JKT-LAY-5");
    const shirt = CLOSET.find((g) => g.category === "top" && !/cable|chunky|knit|sweater/i.test(`${g.name} ${g.subtype}`))!;
    const bare = ruleFails([shirt, bottom, shoe, harrington], {
      occasion: "weekday",
      season: "winter",
      weatherF: 40,
      conditions: { highF: 40, wet: false, windy: false },
      pool,
    });
    expect(bare).toContain("JKT-COV-2");
  });
});
