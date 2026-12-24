import { describe, expect, it } from "vitest";
import { livePool } from "../rack.ts";
import { testCloset } from "../__fixtures__/snapshot.ts";
import { lookIsShown, isOnePiece } from "../one-piece.ts";
import { coreComboKey, isBlazerPiece, isFlannelPiece, isHeavyCable, isLinenPiece, slotOf } from "../style.ts";
import { passesRules } from "../stylist/legal.ts";
import { seasonFromWeather } from "../season.ts";
import { comboKey } from "../lookbook.ts";
import { dateFromIso, manualSnap } from "../trip/trip-weather.ts";
import type { Garment } from "../types.ts";
import { weekDates, weekStartFor } from "./week-dates.ts";
import {
  planWeek,
  replanWeek,
  repairMissingPieces,
  setWeekDayNote,
  setWeekLength,
  swapWeekDay,
  toggleWeekDayLock,
  useOccasionLookForDay,
  type WeekOpts,
  type WeekPlan,
} from "./week-plan.ts";

const CLOSET = livePool(testCloset);
const BY_ID = new Map(CLOSET.map((g) => [g.id, g]));
const TODAY = "2026-12-23";

function piecesOf(ids: string[]): Garment[] {
  return ids.map((id) => BY_ID.get(id)).filter((g): g is Garment => Boolean(g));
}

function weatherDays(start: string, length: 5 | 7, highF = 48) {
  return weekDates(start, length).map((date) => ({
    date,
    weather: manualSnap(highF, false, false)!,
    weatherSource: "forecast" as const,
    lowF: highF - 9,
  }));
}

function opts(partial: Partial<WeekOpts> = {}): WeekOpts {
  return {
    garments: CLOSET,
    today: TODAY,
    ownerSeed: "fixture-owner",
    ...partial,
  };
}

function makePlan(length: 5 | 7 = 5, today = TODAY, highF = 48): WeekPlan {
  const start = weekStartFor(today);
  return planWeek(
    {
      startDate: start,
      length,
      city: "New York",
      place: "New York",
      days: weatherDays(start, length, highF),
    },
    opts({ today }),
  );
}

function slotId(ids: string[], slot: "top" | "bottom" | "outerwear"): string | undefined {
  if (slot === "top") {
    return ids.find((id) => {
      const g = BY_ID.get(id);
      if (!g) return false;
      const s = slotOf(g);
      return s === "top" || s === "dress";
    });
  }
  return ids.find((id) => {
    const g = BY_ID.get(id);
    return g ? slotOf(g) === slot : false;
  });
}

function assertLegal(plan: WeekPlan, wardrobe: "mens" | "womens" | "both" = "mens") {
  for (const day of plan.days) {
    if (day.ids.length === 0) continue;
    const pieces = piecesOf(day.ids);
    expect(lookIsShown(pieces, wardrobe), day.date).toBe(true);
    const season = seasonFromWeather(day.weather.f, dateFromIso(day.date));
    const verdict = passesRules(pieces, {
      occasion: day.occasion,
      season,
      weatherF: day.weather.f,
      conditions: { highF: day.weather.highF ?? day.weather.f, wet: day.weather.wet, windy: day.weather.windy },
      pool: CLOSET,
      ...(day.relaxed.length ? { relax: day.relaxed } : {}),
      ...(wardrobe === "womens" || wardrobe === "both" ? { wardrobe } : {}),
    });
    expect(verdict.pass, `${day.date} ${verdict.failed.join(",")}`).toBe(true);
    expect(pieces.some(isLinenPiece) && pieces.some(isFlannelPiece)).toBe(false);
    expect(pieces.some(isBlazerPiece) && pieces.some(isHeavyCable)).toBe(false);
  }
}

describe("planWeek", () => {
  it("plans Sunday onto the coming Monday and Wednesday onto this Monday", () => {
    expect(weekStartFor("2026-12-27")).toBe("2026-12-28");
    expect(weekStartFor("2026-12-23")).toBe("2026-12-21");
    const sunday = makePlan(5, "2026-12-27");
    expect(sunday.startDate).toBe("2026-12-28");
    expect(sunday.days).toHaveLength(5);
    const wed = makePlan(5, "2026-12-23");
    expect(wed.startDate).toBe("2026-12-21");
  });

  it("Mon–Fri is five days and Full week is seven, each legal", () => {
    const five = makePlan(5);
    const seven = makePlan(7);
    expect(five.days).toHaveLength(5);
    expect(seven.days).toHaveLength(7);
    assertLegal(five);
    assertLegal(seven);
  });

  it("does not repeat a top, bottom or outer on back-to-back days, or an exact combo in the week", () => {
    const plan = makePlan(5, "2026-12-27");
    const keys = new Set<string>();
    for (let i = 0; i < plan.days.length; i += 1) {
      const day = plan.days[i]!;
      if (day.ids.length) keys.add(coreComboKey(day.ids, CLOSET));
      if (i === 0) continue;
      const prev = plan.days[i - 1]!;
      if (!day.ids.length || !prev.ids.length) continue;
      expect(slotId(day.ids, "top")).not.toBe(slotId(prev.ids, "top"));
      const bottom = slotId(day.ids, "bottom");
      const prevBottom = slotId(prev.ids, "bottom");
      if (bottom && prevBottom) expect(bottom).not.toBe(prevBottom);
      const outer = slotId(day.ids, "outerwear");
      const prevOuter = slotId(prev.ids, "outerwear");
      if (outer && prevOuter) expect(outer).not.toBe(prevOuter);
    }
    expect(keys.size).toBe(plan.days.filter((d) => d.ids.length).length);
  });

  it("swap changes only that day and returns a different combo when one exists", () => {
    const plan = makePlan(5, "2026-12-27");
    const before = plan.days.map((d) => d.ids.join("|"));
    const swapped = swapWeekDay(plan, 1, opts({ today: "2026-12-27" }));
    expect(swapped.days[0]!.ids).toEqual(plan.days[0]!.ids);
    expect(swapped.days[2]!.ids).toEqual(plan.days[2]!.ids);
    if (plan.days[1]!.ids.length) {
      expect(coreComboKey(swapped.days[1]!.ids, CLOSET)).not.toBe(coreComboKey(plan.days[1]!.ids, CLOSET));
    }
    expect(swapped.days.map((d, i) => (i === 1 ? "" : d.ids.join("|")))).toEqual(
      before.map((row, i) => (i === 1 ? "" : row)),
    );
    assertLegal(swapped);
  });

  it("a client dinner note re-picks only that day for out", () => {
    const plan = makePlan(5, "2026-12-27");
    const noted = setWeekDayNote(plan, 2, "client dinner", opts({ today: "2026-12-27" }));
    expect(noted.days[2]!.occasion).toBe("out");
    expect(noted.days[2]!.note).toBe("client dinner");
    expect(noted.days[0]!.ids).toEqual(plan.days[0]!.ids);
    expect(noted.days[1]!.ids).toEqual(plan.days[1]!.ids);
    expect(noted.days[3]!.ids).toEqual(plan.days[3]!.ids);
    expect(noted.days[4]!.ids).toEqual(plan.days[4]!.ids);
    assertLegal(noted);
  });

  it("lock two days and re-plan leaves those ids identical", () => {
    let plan = makePlan(5, "2026-12-27");
    plan = toggleWeekDayLock(plan, 0);
    plan = toggleWeekDayLock(plan, 2);
    const locked0 = [...plan.days[0]!.ids];
    const locked2 = [...plan.days[2]!.ids];
    const unlocked = plan.days.map((d, i) => (i === 0 || i === 2 ? null : d.ids.join("|")));
    const next = replanWeek(plan, opts({ today: "2026-12-27" }));
    expect(next.days[0]!.ids).toEqual(locked0);
    expect(next.days[2]!.ids).toEqual(locked2);
    expect(next.days[0]!.locked).toBe(true);
    expect(next.days[2]!.locked).toBe(true);
    const changed = next.days.some((d, i) => unlocked[i] !== null && d.ids.join("|") !== unlocked[i]);
    expect(changed).toBe(true);
    assertLegal(next);
  });

  it("today's skip is excluded only for today", () => {
    const first = makePlan(5, TODAY);
    const todayDay = first.days.find((d) => d.date === TODAY);
    expect(todayDay?.ids.length).toBeGreaterThan(0);
    const skipped = comboKey(todayDay!.ids);
    const again = planWeek(
      {
        startDate: first.startDate,
        length: 5,
        city: "New York",
        place: "New York",
        days: weatherDays(first.startDate, 5),
      },
      opts({ skippedTodayKeys: [skipped, coreComboKey(todayDay!.ids, CLOSET)] }),
    );
    const againToday = again.days.find((d) => d.date === TODAY);
    expect(comboKey(againToday!.ids)).not.toBe(skipped);
    const later = again.days.find((d) => d.date > TODAY && d.ids.length);
    expect(later).toBeTruthy();
  });

  it("Use for a day sets the look and locks it", () => {
    const plan = makePlan(5, "2026-12-27");
    const ids = plan.days[0]!.ids;
    const placed = useOccasionLookForDay(plan, 3, ids, opts({ today: "2026-12-27" }));
    expect(placed.days[3]!.ids).toEqual(ids);
    expect(placed.days[3]!.locked).toBe(true);
    expect(placed.days[3]!.fromOccasion).toBe(true);
    const replanned = replanWeek(placed, opts({ today: "2026-12-27" }));
    expect(replanned.days[3]!.ids).toEqual(ids);
  });

  it("repairs a missing piece on an unlocked day and unlocks a locked one", () => {
    const plan = makePlan(5, "2026-12-27");
    const live = new Set(CLOSET.map((g) => g.id));
    const gone = plan.days[1]!.ids[0]!;
    live.delete(gone);
    const repaired = repairMissingPieces(plan, live, opts({ today: "2026-12-27" }));
    expect(repaired.days[1]!.ids.includes(gone)).toBe(false);

    let locked = toggleWeekDayLock(plan, 1);
    const lockedGone = locked.days[1]!.ids[0]!;
    const live2 = new Set(CLOSET.map((g) => g.id));
    live2.delete(lockedGone);
    locked = repairMissingPieces(locked, live2, opts({ today: "2026-12-27" }));
    expect(locked.days[1]!.locked).toBe(false);
    expect(locked.days[1]!.message).toBe("A piece in this look is no longer in your closet");
  });

  it("same inputs give the same plan", () => {
    const a = makePlan(5, "2026-12-27");
    const b = makePlan(5, "2026-12-27");
    expect(a.days.map((d) => d.ids)).toEqual(b.days.map((d) => d.ids));
  });

  it("length toggle keeps existing days' ids, notes and locks", () => {
    let plan = makePlan(5, "2026-12-27");
    plan = setWeekDayNote(plan, 1, "client dinner", opts({ today: "2026-12-27" }));
    plan = toggleWeekDayLock(plan, 0);
    const kept = plan.days.map((d) => ({ ids: d.ids, note: d.note, locked: d.locked }));
    const full = setWeekLength(plan, 7, weatherDays(plan.startDate, 7).slice(5), opts({ today: "2026-12-27" }));
    expect(full.days).toHaveLength(7);
    for (let i = 0; i < 5; i += 1) {
      expect(full.days[i]!.ids).toEqual(kept[i]!.ids);
      expect(full.days[i]!.note).toBe(kept[i]!.note);
      expect(full.days[i]!.locked).toBe(kept[i]!.locked);
    }
    const back = setWeekLength(full, 5, [], opts({ today: "2026-12-27" }));
    expect(back.days).toHaveLength(5);
    expect(back.days[0]!.ids).toEqual(kept[0]!.ids);
  });

  it("wardrobe parity: womens and both may use a dress; mens never", () => {
    const dress = (id: string, name: string, color: string): Garment => ({
      id,
      name,
      category: "dress",
      subtype: "midi dress",
      colors: [color],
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
    });
    const shoe = (id: string, name: string, subtype: string): Garment => ({
      ...dress(id, name, "black"),
      category: "footwear",
      subtype,
      warmth: 2,
    });
    const trench: Garment = {
      ...dress("g_trench_w", "beige trench", "beige"),
      category: "outerwear",
      subtype: "trench",
    };
    const closet = [
      dress("g_dress_a", "navy midi dress", "navy"),
      dress("g_dress_b", "black midi dress", "black"),
      dress("g_dress_c", "grey midi dress", "grey"),
      shoe("g_loafers_w", "brown loafers", "loafers"),
      shoe("g_flats_w", "black ballet flats", "ballet flats"),
      shoe("g_heels_w", "black heels", "heels"),
      trench,
    ];
    const start = "2026-10-12";
    const input = {
      startDate: start,
      length: 7 as const,
      city: "New York",
      place: "New York",
      days: weatherDays(start, 7, 68),
    };
    const womens = planWeek(input, { garments: closet, today: "2026-10-12", ownerSeed: "w", wardrobe: "womens" });
    const both = planWeek(input, { garments: closet, today: "2026-10-12", ownerSeed: "w", wardrobe: "both" });
    const mens = planWeek(input, { garments: closet, today: "2026-10-12", ownerSeed: "w", wardrobe: "mens" });
    const hasDress = (plan: WeekPlan) =>
      plan.days.some((day) => day.ids.some((id) => isOnePiece(closet.find((g) => g.id === id)!)));
    expect(hasDress(womens)).toBe(true);
    expect(hasDress(both)).toBe(true);
    expect(mens.days.every((day) => day.ids.every((id) => !closet.find((g) => g.id === id) || !isOnePiece(closet.find((g) => g.id === id)!)))).toBe(
      true,
    );
  });

  it("allows loafers in any season", () => {
    for (const highF of [32, 48, 72]) {
      const plan = makePlan(5, "2026-12-27", highF);
      assertLegal(plan);
      for (const day of plan.days) {
        const shoes = piecesOf(day.ids).filter((g) => slotOf(g) === "footwear");
        if (shoes.some((g) => /loafer/.test(`${g.name} ${g.subtype ?? ""}`.toLowerCase()))) {
          expect(lookIsShown(piecesOf(day.ids), "mens")).toBe(true);
        }
      }
    }
  });
});
