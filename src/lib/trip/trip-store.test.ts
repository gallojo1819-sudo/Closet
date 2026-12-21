import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clearOtherTripPlans,
  clearTripPlan,
  readTripPlan,
  setTripChecked,
  tripStorageKey,
  writeTripPlan,
  type TripStorage,
} from "./trip-store.ts";
import type { TripPlan } from "./trip-plan.ts";

function memoryStorage(init?: Record<string, string>): TripStorage & { data: Map<string, string> } {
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

function samplePlan(checked: string[] = []): TripPlan {
  return {
    v: 1,
    input: { city: "Lisbon", startDate: "2026-12-21", days: 2, mix: "casual" },
    place: "Lisbon, Portugal",
    days: [
      {
        index: 0,
        date: "2026-12-21",
        occasion: "casual",
        weather: { f: 58, label: "Rain", code: 61, highF: 58 },
        weatherSource: "forecast",
        ids: ["g_a", "g_b", "g_c"],
        relaxed: [],
        salt: 1,
      },
      {
        index: 1,
        date: "2026-12-22",
        occasion: "casual",
        weather: { f: 60, label: "Clear", code: 0, highF: 60 },
        weatherSource: "forecast",
        ids: ["g_d", "g_b", "g_c"],
        relaxed: [],
        salt: 2,
      },
    ],
    checked,
  };
}

describe("trip store isolation", () => {
  it("saves per owner and ignores a stamp that does not match", () => {
    const store = memoryStorage();
    writeTripPlan("user-a", samplePlan(), store);
    writeTripPlan("user-b", samplePlan(["g_a"]), store);
    assert.equal(readTripPlan("user-a", store)?.checked.length, 0);
    assert.deepEqual(readTripPlan("user-b", store)?.checked, ["g_a"]);
    store.setItem(tripStorageKey("user-b"), JSON.stringify({ owner: "user-a", plan: samplePlan() }));
    assert.equal(readTripPlan("user-b", store), null);
  });

  it("clearOtherTripPlans drops every trip key that is not the new user", () => {
    const store = memoryStorage({
      "closet.v6": '{"keep":true}',
      [tripStorageKey("user-a")]: JSON.stringify({ owner: "user-a", plan: samplePlan() }),
      [tripStorageKey("user-b")]: JSON.stringify({ owner: "user-b", plan: samplePlan() }),
      [tripStorageKey("local")]: JSON.stringify({ owner: "local", plan: samplePlan() }),
    });
    clearOtherTripPlans("user-b", store);
    assert.equal(store.getItem(tripStorageKey("user-a")), null);
    assert.equal(store.getItem(tripStorageKey("local")), null);
    assert.ok(store.getItem(tripStorageKey("user-b")));
    assert.equal(store.getItem("closet.v6"), '{"keep":true}');
  });

  it("corrupt or old-shape JSON is no plan", () => {
    const store = memoryStorage();
    store.setItem(tripStorageKey("user-a"), "{not json");
    assert.equal(readTripPlan("user-a", store), null);
    store.setItem(tripStorageKey("user-a"), JSON.stringify({ v: 0, days: [] }));
    assert.equal(readTripPlan("user-a", store), null);
  });

  it("check-off persists and does not change the days", () => {
    const store = memoryStorage();
    const plan = samplePlan();
    writeTripPlan("user-a", plan, store);
    const next = setTripChecked("user-a", ["g_b"], store);
    assert.deepEqual(next?.checked, ["g_b"]);
    assert.deepEqual(next?.days.map((d) => d.ids), plan.days.map((d) => d.ids));
    assert.deepEqual(readTripPlan("user-a", store)?.checked, ["g_b"]);
  });

  it("trip writes leave closet.v6 untouched", () => {
    const store = memoryStorage({ "closet.v6": "ORIGINAL" });
    writeTripPlan("local", samplePlan(), store);
    setTripChecked("local", ["g_a"], store);
    clearTripPlan("local", store);
    clearOtherTripPlans("user-b", store);
    assert.equal(store.getItem("closet.v6"), "ORIGINAL");
  });

  it("applyReplacement clears other trip keys", () => {
    const src = readFileSync(new URL("../cloud/sync.ts", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("async function applyReplacement"));
    const body = fn.slice(0, fn.indexOf("async function restoreOwnRef"));
    assert.match(body, /clearOtherTripPlans\(userId\)/);
  });
});
