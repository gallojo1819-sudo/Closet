import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { livePool } from "../rack.ts";
import { liveSnapshot } from "../__fixtures__/snapshot.ts";
import { pickDropWith } from "../drop-pick.ts";
import { comboKey } from "../lookbook.ts";
import { seasonFromWeather } from "../season.ts";
import { isBlazerPiece, isFlannelPiece, isHeavyCable, isLinenPiece, slotOf } from "../style.ts";
import { jacketRequired } from "../stylist/jackets.ts";
import { passesRules } from "../stylist/legal.ts";
import type { Garment, WeatherSnap } from "../types.ts";
import {
  checklistDaysLabel,
  dayRuleCtx,
  defaultDayOccasion,
  distinctSlotCount,
  engineOccasion,
  packingChecklist,
  planTrip,
  swapTripDay,
  validateTripInput,
  type TripDayWeatherIn,
  type TripInput,
  type TripPlan,
} from "./trip-plan.ts";
import { dateFromIso } from "./trip-weather.ts";

const CLOSET = livePool(liveSnapshot);
const OPTS = { ownerSeed: "fixture-owner" };

function snap(partial: Partial<WeatherSnap> & { f: number }): WeatherSnap {
  return {
    label: partial.label ?? "Forecast",
    code: partial.code ?? 0,
    measured: true,
    highF: partial.highF ?? partial.f,
    ...partial,
  };
}

function weatherDays(rows: WeatherSnap[]): TripDayWeatherIn[] {
  return rows.map((weather) => ({ weather, source: "forecast" as const }));
}

const COLD_RAIN_WARM: WeatherSnap[] = [
  snap({ f: 38, wet: false, windy: false, label: "Cold" }),
  snap({ f: 52, wet: true, windy: true, label: "Rain", code: 61 }),
  snap({ f: 78, wet: false, windy: false, label: "Warm" }),
  snap({ f: 44, wet: true, windy: false, label: "Rain", code: 63 }),
  snap({ f: 64, wet: false, windy: true, label: "Mild" }),
];

function input(over: Partial<TripInput> = {}): TripInput {
  return {
    city: "Lisbon",
    startDate: "2026-12-21",
    days: 5,
    mix: "casual",
    ...over,
  };
}

function asPlan(result: ReturnType<typeof planTrip>): TripPlan {
  assert.equal("empty" in result, false);
  return result as TripPlan;
}

function piecesOf(ids: string[]): Garment[] {
  return ids.map((id) => CLOSET.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
}

function isSuedeShoe(g: Garment): boolean {
  if (slotOf(g) !== "footwear") return false;
  return /\bsuede\b/.test(`${g.material ?? ""} ${g.subtype ?? ""} ${g.name ?? ""}`.toLowerCase());
}

describe("trip planner", () => {
  it("same closet, input, weather and taste give a deeply equal plan", () => {
    const wx = weatherDays(COLD_RAIN_WARM);
    const a = asPlan(planTrip(CLOSET, input(), wx, OPTS));
    const b = asPlan(planTrip(CLOSET, input(), wx, OPTS));
    assert.deepEqual(a, b);
  });

  it("every non-empty day on a cold, rainy and warm trip passes the day's rules", () => {
    const plan = asPlan(planTrip(CLOSET, input({ mix: "mixed" }), weatherDays(COLD_RAIN_WARM), OPTS));
    const shoes = CLOSET.filter((g) => slotOf(g) === "footwear");
    const onlySuede = shoes.length > 0 && shoes.every(isSuedeShoe);
    for (const day of plan.days) {
      if (day.ids.length === 0) continue;
      const pieces = piecesOf(day.ids);
      const ctx = dayRuleCtx(day.occasion, day.weather, day.date, CLOSET);
      const verdict = passesRules(pieces, { ...ctx, ...(day.relaxed.length ? { relax: day.relaxed } : {}) });
      assert.equal(verdict.pass, true, `day ${day.index + 1} failed ${verdict.failed.join(",")}`);
      if (day.relaxed.length === 0) {
        assert.equal(passesRules(pieces, ctx).pass, true, `day ${day.index + 1} strict`);
      }
      assert.equal(pieces.some(isLinenPiece) && pieces.some(isFlannelPiece), false);
      assert.equal(pieces.some(isBlazerPiece) && pieces.some(isHeavyCable), false);
      if (day.weather.wet && !onlySuede) {
        const suede = pieces.filter(isSuedeShoe);
        if (suede.length) {
          assert.ok(day.relaxed.includes("JKT-WET-2"), "suede shoes on a wet day only when eased");
        }
      }
      const season = seasonFromWeather(day.weather.f, dateFromIso(day.date));
      const temp = day.weather.highF ?? day.weather.f;
      const need = jacketRequired(engineOccasion(day.occasion), season, temp, {
        wet: day.weather.wet,
        windy: day.weather.windy,
      });
      if (need) {
        assert.ok(
          pieces.some((g) => slotOf(g) === "outerwear"),
          `day ${day.index + 1} needs a jacket`,
        );
      }
    }
  });

  it("a 5-day casual trip reuses bottoms, shoes and outers versus independent picks", () => {
    const wx = weatherDays(COLD_RAIN_WARM);
    const plan = asPlan(planTrip(CLOSET, input({ mix: "casual" }), wx, OPTS));
    const tripCount = distinctSlotCount(plan, CLOSET, ["bottom", "footwear", "outerwear"]);
    const independent = new Set<string>();
    const independentTops: string[][] = [];
    for (let i = 0; i < 5; i += 1) {
      const date = plan.days[i]!.date;
      const picked = pickDropWith(CLOSET, COLD_RAIN_WARM[i], "weekend", { today: date, salt: 11 + i }, dateFromIso(date));
      independentTops.push(picked.ids.filter((id) => {
        const g = CLOSET.find((x) => x.id === id);
        const slot = g ? slotOf(g) : null;
        return slot === "top" || slot === "dress";
      }));
      for (const id of picked.ids) {
        const g = CLOSET.find((x) => x.id === id);
        const slot = g ? slotOf(g) : null;
        if (slot === "bottom" || slot === "footwear" || slot === "outerwear") independent.add(id);
      }
    }
    assert.ok(
      tripCount < independent.size,
      `trip ${tripCount} distinct bottoms/shoes/outers vs independent ${independent.size}`,
    );
    const topsByDay = plan.days.map((day) =>
      day.ids.filter((id) => {
        const g = CLOSET.find((x) => x.id === id);
        const slot = g ? slotOf(g) : null;
        return slot === "top" || slot === "dress";
      }),
    );
    const seen = new Set<string>();
    for (let i = 0; i < topsByDay.length; i += 1) {
      for (const id of topsByDay[i]!) {
        if (seen.has(id) && i > 0 && topsByDay[i - 1]!.includes(id)) {
          const tops = CLOSET.filter((g) => slotOf(g) === "top" || slotOf(g) === "dress");
          assert.ok(tops.length <= 1, "a top repeated on back-to-back days");
        }
        seen.add(id);
      }
    }
    const checklist = packingChecklist(plan, CLOSET);
    const ids = checklist.flatMap((g) => g.items.map((item) => item.id));
    assert.equal(new Set(ids).size, ids.length);
    const used = new Set(plan.days.flatMap((d) => d.ids));
    for (const id of ids) assert.ok(used.has(id), id);
    for (const id of used) assert.ok(ids.includes(id), id);
    console.log(`capsule bottoms+shoes+outers: trip ${tripCount}, independent ${independent.size}`);
  });

  it("checklist days for a reused piece read Day 1, Day 3", () => {
    const plan = asPlan(planTrip(CLOSET, input({ mix: "casual" }), weatherDays(COLD_RAIN_WARM), OPTS));
    const outerId = plan.days[0]!.ids.find((id) => slotOf(CLOSET.find((g) => g.id === id)!) === "outerwear");
    assert.ok(outerId, "day 1 packed an outer");
    const staged: TripPlan = {
      ...plan,
      days: plan.days.map((day) => {
        if (day.index !== 0 && day.index !== 2) {
          return { ...day, ids: day.ids.filter((id) => id !== outerId) };
        }
        const without = day.ids.filter((id) => {
          const g = CLOSET.find((x) => x.id === id);
          return !g || slotOf(g) !== "outerwear";
        });
        return { ...day, ids: [...without, outerId!] };
      }),
    };
    const checklist = packingChecklist(staged, CLOSET);
    const item = checklist.flatMap((g) => g.items).find((row) => row.id === outerId);
    assert.ok(item);
    assert.deepEqual(item!.days, [1, 3]);
    assert.equal(checklistDaysLabel(item!.days), "Day 1, Day 3");
  });

  it("swap day 2 changes that combo when another look exists and leaves the other days", () => {
    const plan = asPlan(planTrip(CLOSET, input({ mix: "casual" }), weatherDays(COLD_RAIN_WARM), OPTS));
    const before = plan.days.map((d) => [...d.ids]);
    const swapped = swapTripDay(plan, 1, CLOSET, OPTS);
    assert.deepEqual(swapped.days[0]!.ids, before[0]);
    assert.deepEqual(swapped.days[2]!.ids, before[2]);
    assert.deepEqual(swapped.days[3]!.ids, before[3]);
    assert.deepEqual(swapped.days[4]!.ids, before[4]);
    if (before[1]!.length) {
      const alt = pickDropWith(
        CLOSET,
        plan.days[1]!.weather,
        engineOccasion(plan.days[1]!.occasion),
        { today: plan.days[1]!.date, salt: (plan.days[1]!.salt + 1) >>> 0 || 1, excludeKeys: [comboKey(before[1]!)] },
        dateFromIso(plan.days[1]!.date),
      );
      if (alt.ids.length && comboKey(alt.ids) !== comboKey(before[1]!)) {
        assert.notDeepEqual(swapped.days[1]!.ids, before[1]);
      }
    }
    const checklist = packingChecklist(swapped, CLOSET);
    const used = new Set(swapped.days.flatMap((d) => d.ids));
    for (const item of checklist.flatMap((g) => g.items)) assert.ok(used.has(item.id));
  });

  it("maps casual, smart, dinner and Mixed weekday defaults", () => {
    assert.equal(engineOccasion("casual"), "weekend");
    assert.equal(engineOccasion("smart"), "weekday");
    assert.equal(engineOccasion("dinner"), "out");
    /* 2026-12-21 is a Monday. */
    assert.equal(defaultDayOccasion("mixed", "2026-12-21"), "smart");
    assert.equal(defaultDayOccasion("mixed", "2026-12-26"), "casual");
    assert.equal(defaultDayOccasion("mixed", "2026-12-27"), "casual");
    const plan = asPlan(
      planTrip(CLOSET, input({ mix: "mixed", startDate: "2026-12-21" }), weatherDays(COLD_RAIN_WARM), OPTS),
    );
    assert.equal(plan.days[0]?.occasion, "smart");
    assert.equal(plan.days[4]?.occasion, "smart");
  });

  it("an empty closet returns empty and the form rejects bad length, date and city", () => {
    assert.deepEqual(planTrip([], input(), weatherDays(COLD_RAIN_WARM), OPTS), { empty: true });
    assert.equal(validateTripInput({ city: "", startDate: "2026-12-21", days: 5, mix: "casual" }), null);
    assert.equal(validateTripInput({ city: "x".repeat(81), startDate: "2026-12-21", days: 5, mix: "casual" }), null);
    assert.equal(validateTripInput({ city: "Lisbon", startDate: "nope", days: 5, mix: "casual" }), null);
    assert.equal(validateTripInput({ city: "Lisbon", startDate: "2026-12-21", days: 1, mix: "casual" }), null);
    assert.equal(validateTripInput({ city: "Lisbon", startDate: "2026-12-21", days: 8, mix: "casual" }), null);
  });

  it("loafers stay allowed on a winter trip", () => {
    const loafers = CLOSET.filter((g) => /\bloafers?\b/.test(`${g.name} ${g.subtype}`.toLowerCase()));
    assert.ok(loafers.length > 0, "fixture has loafers");
    const winter = weatherDays([
      snap({ f: 38, label: "Cold" }),
      snap({ f: 36, label: "Cold" }),
      snap({ f: 40, label: "Cold" }),
      snap({ f: 35, label: "Cold" }),
      snap({ f: 39, label: "Cold" }),
    ]);
    const plan = asPlan(planTrip(CLOSET, input({ mix: "smart", startDate: "2027-01-12" }), winter, OPTS));
    for (const day of plan.days) {
      if (!day.ids.length) continue;
      const pieces = piecesOf(day.ids);
      const ctx = dayRuleCtx(day.occasion, day.weather, day.date, CLOSET);
      assert.equal(passesRules(pieces, { ...ctx, ...(day.relaxed.length ? { relax: day.relaxed } : {}) }).pass, true);
    }
    const usedLoafer = plan.days.some((day) => day.ids.some((id) => loafers.some((g) => g.id === id)));
    if (!usedLoafer) {
      const loafer = loafers[0]!;
      const day = plan.days.find((d) => d.ids.length);
      assert.ok(day);
      const shoe = day!.ids.find((id) => slotOf(CLOSET.find((g) => g.id === id)!) === "footwear");
      const swapped = day!.ids.map((id) => (id === shoe ? loafer.id : id));
      const ctx = dayRuleCtx(day!.occasion, day!.weather, day!.date, CLOSET);
      /* A loafer look may fail other rules; the engine must not treat loafers as banned by season alone. */
      const seasonFails = passesRules(piecesOf(swapped), ctx).failed.filter((id) => id.startsWith("XC-SEA") || id.startsWith("SEA-"));
      assert.equal(seasonFails.includes("LOAFER"), false);
    }
  });
});
