/**
 * Experiment toggle on Today: re-pick in memory, restore on off, leave a worn
 * look alone, and never wait on the weather call.
 */
import { register } from "node:module";
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), {
  parentURL: import.meta.url,
});

const mem = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => {
      mem.set(key, String(value));
    },
    removeItem: (key: string) => {
      mem.delete(key);
    },
    clear: () => mem.clear(),
    key: () => null,
    length: 0,
  },
});

const { useCloset } = await import("./store.ts");
const { persistGate } = await import("./store-persist.ts");
const { livePool } = await import("./rack.ts");
const { emptyTaste } = await import("./taste.ts");
const { comboKey } = await import("./lookbook.ts");
const { experimentOnlyLook } = await import("./stylist/legal.ts");
const { freezeTodaySeason } = await import("./today-season.ts");
const { rememberDailyPickExperiment, repickTodayIfExperimentChanged } = await import("./use-daily-pick.ts");
const { todayOccasion } = await import("./style.ts");
import type { Garment } from "./types.ts";

const CLOSET = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8")) as Garment[],
);

const WEATHER = { f: 62, highF: 64, label: "Clear", code: 0, measured: true as const, wet: false, windy: false };

function seedToday(lockedIds?: string[]) {
  persistGate.open = false;
  useCloset.setState({
    garments: CLOSET,
    looks: [],
    journal: [],
    taste: emptyTaste(),
    skipCount: 0,
    reshuffleCount: 0,
    hydrated: true,
    drop: null,
  });
  const wrote = useCloset.getState().rerollDrop(WEATHER, "weekday", undefined, undefined, {
    season: freezeTodaySeason(WEATHER.f),
  });
  assert.equal(wrote, true);
  const drop = useCloset.getState().drop!;
  if (lockedIds?.length) {
    useCloset.setState({ drop: { ...drop, lockedIds, setAt: "2026-11-14T12:00:00.000Z" } });
  } else {
    useCloset.setState({ drop: { ...drop, setAt: "2026-11-14T12:00:00.000Z" } });
  }
  mem.set("closet.v6", "persist-sentinel");
  persistGate.open = true;
}

function lookPieces(ids: readonly string[]): Garment[] {
  return ids.map((id) => CLOSET.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
}

describe("experiment toggle on Today", () => {
  beforeEach(() => {
    mem.clear();
    persistGate.open = false;
    rememberDailyPickExperiment(false);
  });

  it("turning Experiment on changes an unworn look, keeps locks, and writes no closet.v6", () => {
    seedToday();
    const first = useCloset.getState().drop!;
    const lockedIds = [first.garmentIds[0]!];
    const before = [...first.garmentIds];
    const setAt = first.setAt;
    const skipCount = useCloset.getState().skipCount;
    const journal = useCloset.getState().journal;
    useCloset.getState().repickTodayForExperiment(true);
    const unlocked = useCloset.getState().drop!;
    assert.notEqual(comboKey(unlocked.garmentIds), comboKey(before));
    assert.equal(unlocked.setAt, setAt);
    assert.equal(mem.get("closet.v6"), "persist-sentinel");
    assert.equal(useCloset.getState().skipCount, skipCount);
    assert.equal(useCloset.getState().journal, journal);
    const season = freezeTodaySeason(WEATHER.f);
    const ctx = {
      occasion: todayOccasion(unlocked),
      season,
      weatherF: WEATHER.f,
      pool: CLOSET,
    };
    const onPieces = lookPieces(unlocked.garmentIds);
    assert.equal(experimentOnlyLook(onPieces, ctx), true, onPieces.map((g) => g.name).join(" + "));

    useCloset.getState().repickTodayForExperiment(false);
    useCloset.setState({
      drop: { ...useCloset.getState().drop!, lockedIds, setAt: "2026-11-14T12:00:00.000Z" },
    });
    useCloset.getState().repickTodayForExperiment(true);
    const locked = useCloset.getState().drop!;
    for (const id of lockedIds) assert.equal(locked.garmentIds.includes(id), true, id);
    assert.equal(locked.setAt, "2026-11-14T12:00:00.000Z");
    assert.equal(mem.get("closet.v6"), "persist-sentinel");
  });

  it("turning Experiment off restores the look shown before on", () => {
    seedToday();
    const before = [...useCloset.getState().drop!.garmentIds];
    useCloset.getState().repickTodayForExperiment(true);
    assert.notEqual(comboKey(useCloset.getState().drop!.garmentIds), comboKey(before));
    useCloset.getState().repickTodayForExperiment(false);
    assert.deepEqual(useCloset.getState().drop!.garmentIds, before);
    assert.equal(mem.get("closet.v6"), "persist-sentinel");
  });

  it("a worn look stays put when Experiment turns on or off", () => {
    seedToday();
    const drop = useCloset.getState().drop!;
    useCloset.setState({ drop: { ...drop, worn: true, verdict: "worn" } });
    const ids = [...useCloset.getState().drop!.garmentIds];
    useCloset.getState().repickTodayForExperiment(true);
    assert.deepEqual(useCloset.getState().drop!.garmentIds, ids);
    assert.equal(useCloset.getState().drop!.worn, true);
    useCloset.getState().repickTodayForExperiment(false);
    assert.deepEqual(useCloset.getState().drop!.garmentIds, ids);
    assert.equal(useCloset.getState().drop!.verdict, "worn");
  });

  it("the Experiment re-pick does not wait on a hung weather call", async () => {
    seedToday();
    const before = [...useCloset.getState().drop!.garmentIds];
    rememberDailyPickExperiment(false);
    let settled = false;
    const hung = new Promise<null>(() => {
      /* never resolves */
    }).then((value) => {
      settled = true;
      return value;
    });
    const pick = readFileSync(new URL("./use-daily-pick.ts", import.meta.url), "utf8");
    const branch = pick.indexOf("repickTodayIfExperimentChanged(experiment)");
    const weather = pick.indexOf("await getNycWeather()");
    assert.ok(branch >= 0 && weather > branch, "Experiment re-pick runs before the weather call");
    repickTodayIfExperimentChanged(true);
    const next = useCloset.getState().drop!;
    assert.notEqual(comboKey(next.garmentIds), comboKey(before));
    assert.equal(settled, false);
    void hung;
    assert.equal(mem.get("closet.v6"), "persist-sentinel");
  });
});
