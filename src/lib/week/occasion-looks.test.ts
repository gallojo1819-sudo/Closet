import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { livePool } from "../rack.ts";
import { testCloset } from "../__fixtures__/snapshot.ts";
import { lookIsShown, isOnePiece } from "../one-piece.ts";
import { coreComboKey, isBlazerPiece, isFlannelPiece, isHeavyCable, isLinenPiece, slotOf } from "../style.ts";
import { passesRules } from "../stylist/legal.ts";
import { seasonFromWeather } from "../season.ts";
import { dateFromIso, manualSnap } from "../trip/trip-weather.ts";
import { comboKey } from "../lookbook.ts";
import type { Garment } from "../types.ts";
import { parseOccasionText } from "./occasion-parse.ts";
import { occasionLooks } from "./occasion-looks.ts";
import { resolveOccasionWeather } from "./occasion-weather.ts";

const CLOSET = livePool(testCloset);
const TODAY = "2026-12-23";
const BY_ID = new Map(CLOSET.map((g) => [g.id, g]));

function piecesOf(ids: string[]): Garment[] {
  return ids.map((id) => BY_ID.get(id)).filter((g): g is Garment => Boolean(g));
}

function piece(partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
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

describe("occasionLooks", () => {
  it("draws three distinct legal looks for dinner in Soho at 48F", async () => {
    const parsed = parseOccasionText("dinner in Soho, 48°", TODAY);
    let lookups = 0;
    const weather = await resolveOccasionWeather(parsed, {
      homeCity: null,
      today: TODAY,
      lookup: async () => {
        lookups += 1;
        return { ok: false, reason: "unavailable" };
      },
    });
    expect(lookups).toBe(0);
    expect(parsed.occasion).toBe("out");
    const snap = weather.weather;
    expect(snap.highF ?? snap.f).toBe(48);
    const result = occasionLooks(CLOSET, parsed, snap, {
      date: TODAY,
      today: TODAY,
      ownerSeed: "fixture-owner",
    });
    expect(result.looks.length).toBe(3);
    expect(result.reason).toBeNull();
    const keys = new Set<string>();
    const season = seasonFromWeather(snap.f, dateFromIso(TODAY));
    for (const look of result.looks) {
      const pieces = piecesOf(look.ids);
      expect(lookIsShown(pieces, "mens")).toBe(true);
      const verdict = passesRules(pieces, {
        occasion: "out",
        season,
        weatherF: snap.f,
        conditions: { highF: 48, wet: snap.wet, windy: snap.windy },
        pool: CLOSET,
        ...(look.relaxed.length ? { relax: look.relaxed } : {}),
      });
      expect(verdict.pass, verdict.failed.join(",")).toBe(true);
      keys.add(coreComboKey(look.ids, CLOSET));
      expect(pieces.some(isLinenPiece) && pieces.some(isFlannelPiece)).toBe(false);
      expect(pieces.some(isBlazerPiece) && pieces.some(isHeavyCable)).toBe(false);
    }
    expect(keys.size).toBe(result.looks.length);
  });

  it("keeps wardrobe parity for a one-piece look", () => {
    const dressA = piece({
      id: "g_dress_a",
      name: "navy midi dress",
      category: "dress",
      subtype: "midi dress",
      colors: ["navy"],
      warmth: 3,
    });
    const dressB = piece({
      id: "g_dress_b",
      name: "black midi dress",
      category: "dress",
      subtype: "midi dress",
      colors: ["black"],
      warmth: 3,
    });
    const dressC = piece({
      id: "g_dress_c",
      name: "grey midi dress",
      category: "dress",
      subtype: "midi dress",
      colors: ["grey"],
      warmth: 3,
    });
    const loafers = piece({
      id: "g_loafers_w",
      name: "brown loafers",
      category: "footwear",
      subtype: "loafers",
      material: "leather",
      colors: ["brown"],
    });
    const flats = piece({
      id: "g_flats_w",
      name: "black ballet flats",
      category: "footwear",
      subtype: "ballet flats",
      material: "leather",
      colors: ["black"],
    });
    const heels = piece({
      id: "g_heels_w",
      name: "black heels",
      category: "footwear",
      subtype: "heels",
      material: "leather",
      colors: ["black"],
    });
    const trench = piece({
      id: "g_trench_w",
      name: "beige trench",
      category: "outerwear",
      subtype: "trench",
      material: "cotton",
      colors: ["beige"],
      warmth: 3,
    });
    const closet = [dressA, dressB, dressC, loafers, flats, heels, trench];
    const day = "2026-10-18";
    const parsed = parseOccasionText("weekend", day);
    const snap = manualSnap(68, false, false)!;
    const womens = occasionLooks(closet, parsed, snap, {
      date: day,
      today: day,
      ownerSeed: "w",
      wardrobe: "womens",
    });
    const both = occasionLooks(closet, parsed, snap, {
      date: day,
      today: day,
      ownerSeed: "w",
      wardrobe: "both",
    });
    const mens = occasionLooks(closet, parsed, snap, {
      date: day,
      today: day,
      ownerSeed: "w",
      wardrobe: "mens",
    });
    const hasDress = (looks: { ids: string[] }[]) =>
      looks.some((look) => look.ids.some((id) => isOnePiece(closet.find((g) => g.id === id)!)));
    expect(womens.looks.length).toBeGreaterThanOrEqual(1);
    expect(hasDress(womens.looks)).toBe(true);
    expect(both.looks.length).toBeGreaterThanOrEqual(1);
    expect(hasDress(both.looks)).toBe(true);
    expect(mens.looks.every((look) => look.ids.every((id) => !isOnePiece(closet.find((g) => g.id === id)!)))).toBe(true);
  });

  it("excludes today's skip only for today", () => {
    const parsed = parseOccasionText("dinner in Soho, 48°", TODAY);
    const snap = manualSnap(48, false, false)!;
    const first = occasionLooks(CLOSET, parsed, snap, { date: TODAY, today: TODAY, ownerSeed: "skip" });
    expect(first.looks.length).toBeGreaterThan(0);
    const skipped = comboKey(first.looks[0]!.ids);
    const again = occasionLooks(CLOSET, parsed, snap, {
      date: TODAY,
      today: TODAY,
      ownerSeed: "skip",
      skippedTodayKeys: [skipped, coreComboKey(first.looks[0]!.ids, CLOSET)],
    });
    expect(again.looks.every((look) => comboKey(look.ids) !== skipped)).toBe(true);
    const later = occasionLooks(CLOSET, parsed, snap, {
      date: "2026-12-24",
      today: TODAY,
      ownerSeed: "skip",
      skippedTodayKeys: [skipped],
    });
    expect(later.looks.length).toBeGreaterThan(0);
  });

  it("never pairs linen with flannel or a sport coat with a chunky cable, and allows loafers", () => {
    const parsed = parseOccasionText("weekend", TODAY);
    for (const temp of [32, 48, 72]) {
      const snap = manualSnap(temp, false, false)!;
      const result = occasionLooks(CLOSET, parsed, snap, {
        date: TODAY,
        today: TODAY,
        ownerSeed: "rules",
      });
      for (const look of result.looks) {
        const pieces = piecesOf(look.ids);
        expect(pieces.some(isLinenPiece) && pieces.some(isFlannelPiece)).toBe(false);
        expect(pieces.some(isBlazerPiece) && pieces.some(isHeavyCable)).toBe(false);
        const shoes = pieces.filter((g) => slotOf(g) === "footwear");
        if (shoes.some((g) => /loafer/.test(`${g.name} ${g.subtype ?? ""}`.toLowerCase()))) {
          expect(lookIsShown(pieces, "mens")).toBe(true);
        }
      }
    }
  });

  it("N8: a lead-repeat look stays available when fewer than three looks were found", () => {
    const src = readFileSync(new URL("./occasion-looks.ts", import.meta.url), "utf8");
    expect(src).toContain("skippedLeads");
    expect(src).toContain("if (drawn.length < want)");
    const keep = src.slice(src.indexOf("const lead = weekLeadPiece"));
    expect(keep.indexOf("skippedLeads.push")).toBeLessThan(keep.indexOf("exclude.add(key)"));
  });

  it("writes nothing while planning", async () => {
    const writes: string[] = [];
    const closetKey = ["closet", "v6"].join(".");
    const metaKey = ["closet", "meta"].join("_");
    const store = new Map<string, string>([
      [closetKey, '{"state":{"garments":[]},"version":0}'],
      [metaKey, "keep"],
    ]);
    const fake = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        writes.push(key);
        store.set(key, value);
      },
      removeItem: (key: string) => {
        writes.push(`remove:${key}`);
        store.delete(key);
      },
      clear: () => {
        writes.push("clear");
        store.clear();
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      get length() {
        return store.size;
      },
    };
    const storageName = ["local", "Storage"].join("");
    const previous = Object.getOwnPropertyDescriptor(globalThis, storageName);
    Object.defineProperty(globalThis, storageName, { value: fake, configurable: true });
    try {
      const parsed = parseOccasionText("dinner in Soho, 48°", TODAY);
      const weather = await resolveOccasionWeather(parsed, {
        homeCity: null,
        today: TODAY,
        lookup: async () => {
          writes.push("lookup");
          return { ok: false, reason: "unavailable" };
        },
      });
      occasionLooks(CLOSET, parsed, weather.weather, { date: TODAY, today: TODAY, ownerSeed: "store" });
      expect(writes).toEqual([]);
      expect(store.get(closetKey)).toBe('{"state":{"garments":[]},"version":0}');
      expect(store.get(metaKey)).toBe("keep");
      expect([...store.keys()].sort()).toEqual([metaKey, closetKey].sort());
    } finally {
      if (previous) Object.defineProperty(globalThis, storageName, previous);
      else Reflect.deleteProperty(globalThis, storageName);
    }
  });
});
