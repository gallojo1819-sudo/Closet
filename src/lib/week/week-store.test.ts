import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  clearOtherWeekPlans,
  clearWeekState,
  readWeekState,
  weekStorageKey,
  writeWeekState,
  type StoredWeek,
  type WeekStorage,
} from "./week-store.ts";
import type { WeekPlan } from "./week-plan.ts";

function memoryStorage(init?: Record<string, string>): WeekStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(init ?? {}));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    key: (index) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

function samplePlan(): WeekPlan {
  return {
    v: 1,
    startDate: "2026-12-28",
    length: 5,
    city: "New York",
    place: "New York",
    roll: 0,
    wardrobe: "mens",
    days: [0, 1, 2, 3, 4].map((index) => ({
      index,
      date: `2026-12-${String(28 + index).padStart(2, "0")}`,
      occasion: "weekday" as const,
      note: "",
      weather: { f: 48, label: "Clear", code: 0, highF: 48 },
      weatherSource: "forecast" as const,
      ids: ["g_a", "g_b", "g_c"],
      relaxed: [],
      salt: 0,
      locked: false,
      fromOccasion: false,
      swappedKeys: [],
    })),
  };
}

function sampleState(owner: string, city = "Boston"): StoredWeek {
  return { v: 1, owner, homeCity: city, plan: samplePlan() };
}

describe("week store isolation", () => {
  it("keys closet.week.v1.<owner> and isolates owners", () => {
    expect(weekStorageKey("user-a")).toBe("closet.week.v1.user-a");
    const store = memoryStorage();
    writeWeekState("user-a", sampleState("user-a", "Boston"), store);
    writeWeekState("user-b", sampleState("user-b", "Miami"), store);
    expect(readWeekState("user-a", store)?.homeCity).toBe("Boston");
    expect(readWeekState("user-b", store)?.homeCity).toBe("Miami");
    store.setItem(weekStorageKey("user-b"), JSON.stringify({ ...sampleState("user-a"), owner: "user-a" }));
    expect(readWeekState("user-b", store)).toBeNull();
  });

  it("corrupt JSON and owner mismatch are null", () => {
    const store = memoryStorage();
    store.setItem(weekStorageKey("user-a"), "{not json");
    expect(readWeekState("user-a", store)).toBeNull();
    store.setItem(weekStorageKey("user-a"), JSON.stringify({ v: 0, owner: "user-a", homeCity: "", plan: null }));
    expect(readWeekState("user-a", store)).toBeNull();
    store.setItem(weekStorageKey("user-a"), JSON.stringify({ v: 1, owner: "other", homeCity: "X", plan: null }));
    expect(readWeekState("user-a", store)).toBeNull();
  });

  it("clearOtherWeekPlans removes other owners' week keys only", () => {
    const closetV6 = ["closet", "v6"].join(".");
    const closetMeta = ["closet", "meta"].join("_");
    const images = ["closet", "images"].join("-");
    const garments = ["garments", "v2"].join("_");
    const tripA = ["closet.trip.v1.", "user-a"].join("");
    const wardrobe = ["closet.wardrobe.v1.", "user-a"].join("");
    const before = {
      [closetV6]: '{"keep":true}',
      [closetMeta]: "meta",
      [images]: "img",
      [garments]: "g",
      [tripA]: "trip",
      [wardrobe]: "mode",
      [weekStorageKey("user-a")]: JSON.stringify(sampleState("user-a")),
      [weekStorageKey("user-b")]: JSON.stringify(sampleState("user-b")),
      [weekStorageKey("local")]: JSON.stringify(sampleState("local")),
    };
    const store = memoryStorage(before);
    const snapshot = Object.fromEntries([...store.data.entries()]);
    clearOtherWeekPlans("user-b", store);
    expect(store.getItem(weekStorageKey("user-a"))).toBeNull();
    expect(store.getItem(weekStorageKey("local"))).toBeNull();
    expect(store.getItem(weekStorageKey("user-b"))).toBeTruthy();
    expect(store.getItem(closetV6)).toBe(snapshot[closetV6]);
    expect(store.getItem(closetMeta)).toBe(snapshot[closetMeta]);
    expect(store.getItem(images)).toBe(snapshot[images]);
    expect(store.getItem(garments)).toBe(snapshot[garments]);
    expect(store.getItem(tripA)).toBe(snapshot[tripA]);
    expect(store.getItem(wardrobe)).toBe(snapshot[wardrobe]);
  });

  it("week writes leave closet, trip and wardrobe keys unchanged", () => {
    const closetV6 = ["closet", "v6"].join(".");
    const closetMeta = ["closet", "meta"].join("_");
    const trip = "closet.trip.v1.local";
    const wardrobe = "closet.wardrobe.v1.local";
    const store = memoryStorage({
      [closetV6]: "ORIGINAL",
      [closetMeta]: "META",
      [trip]: "TRIP",
      [wardrobe]: "MODE",
    });
    writeWeekState("local", sampleState("local"), store);
    clearWeekState("local", store);
    expect(store.getItem(closetV6)).toBe("ORIGINAL");
    expect(store.getItem(closetMeta)).toBe("META");
    expect(store.getItem(trip)).toBe("TRIP");
    expect(store.getItem(wardrobe)).toBe("MODE");
  });

  it("applyReplacement clears other week keys", () => {
    const src = readFileSync(new URL("../cloud/sync.ts", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("async function applyReplacement"));
    const body = fn.slice(0, fn.indexOf("async function restoreOwnRef"));
    expect(body).toMatch(/clearOtherWeekPlans\(userId\)/);
    expect(src).toContain('from "../week/week-store.ts"');
  });
});
