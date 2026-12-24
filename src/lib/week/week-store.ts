/**
 * Week plan persistence. One localStorage key per owner. Never writes the
 * closet persist blob, closet meta, or image store.
 */
import { tripOwner } from "../trip/trip-store.ts";
import type { WeekPlan } from "./week-plan.ts";

export const WEEK_KEY_PREFIX = "closet.week.v1.";

export type WeekStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  length?: number;
};

export type StoredWeek = {
  v: 1;
  owner: string;
  homeCity: string;
  plan: WeekPlan | null;
};

const CITY_MAX = 80;

export function weekOwner(userId: string | null | undefined): string {
  return tripOwner(userId);
}

export function weekStorageKey(owner: string): string {
  return `${WEEK_KEY_PREFIX}${owner}`;
}

function defaultStorage(): WeekStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isWeatherSnap(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const w = raw as { f?: unknown; label?: unknown; code?: unknown };
  return typeof w.f === "number" && typeof w.label === "string" && typeof w.code === "number";
}

function isWeekDay(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const d = raw as {
    index?: unknown;
    date?: unknown;
    occasion?: unknown;
    note?: unknown;
    weather?: unknown;
    weatherSource?: unknown;
    ids?: unknown;
    relaxed?: unknown;
    salt?: unknown;
    locked?: unknown;
    fromOccasion?: unknown;
    swappedKeys?: unknown;
  };
  if (typeof d.index !== "number" || typeof d.date !== "string") return false;
  if (typeof d.occasion !== "string" || typeof d.note !== "string") return false;
  if (!isWeatherSnap(d.weather)) return false;
  if (d.weatherSource !== "forecast" && d.weatherSource !== "manual" && d.weatherSource !== "seasonal") {
    return false;
  }
  if (!Array.isArray(d.ids) || !Array.isArray(d.relaxed) || !Array.isArray(d.swappedKeys)) return false;
  if (typeof d.salt !== "number" || typeof d.locked !== "boolean" || typeof d.fromOccasion !== "boolean") {
    return false;
  }
  return true;
}

function isWeekPlan(raw: unknown): raw is WeekPlan {
  if (!raw || typeof raw !== "object") return false;
  const p = raw as Partial<WeekPlan>;
  if (p.v !== 1) return false;
  if (typeof p.startDate !== "string") return false;
  if (p.length !== 5 && p.length !== 7) return false;
  if (typeof p.city !== "string" || typeof p.place !== "string") return false;
  if (!Array.isArray(p.days) || p.days.length !== p.length) return false;
  if (typeof p.roll !== "number") return false;
  if (p.wardrobe !== "mens" && p.wardrobe !== "womens" && p.wardrobe !== "both") return false;
  return p.days.every(isWeekDay);
}

function clipCity(raw: string): string {
  return raw.trim().slice(0, CITY_MAX);
}

function isStoredWeek(raw: unknown, owner: string): raw is StoredWeek {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as Partial<StoredWeek>;
  if (s.v !== 1) return false;
  if (typeof s.owner !== "string" || s.owner !== owner) return false;
  if (typeof s.homeCity !== "string") return false;
  if (s.plan !== null && !isWeekPlan(s.plan)) return false;
  return true;
}

export function readWeekState(owner: string, storage?: WeekStorage | null): StoredWeek | null {
  const store = storage ?? defaultStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(weekStorageKey(owner));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isStoredWeek(parsed, owner)) return null;
    return {
      v: 1,
      owner,
      homeCity: clipCity(parsed.homeCity),
      plan: parsed.plan,
    };
  } catch {
    return null;
  }
}

export function writeWeekState(owner: string, state: StoredWeek, storage?: WeekStorage | null): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  try {
    const payload: StoredWeek = {
      v: 1,
      owner,
      homeCity: clipCity(state.homeCity),
      plan: state.plan,
    };
    store.setItem(weekStorageKey(owner), JSON.stringify(payload));
  } catch {
    /* private mode */
  }
}

export function clearWeekState(owner: string, storage?: WeekStorage | null): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  try {
    store.removeItem(weekStorageKey(owner));
  } catch {
    /* private mode */
  }
}

function listKeys(store: WeekStorage): string[] {
  const keys: string[] = [];
  const n = typeof store.length === "number" ? store.length : 0;
  if (typeof store.key === "function" && n > 0) {
    for (let i = 0; i < n; i += 1) {
      const k = store.key(i);
      if (k) keys.push(k);
    }
    return keys;
  }
  const rec = store as WeekStorage & { keys?: () => string[] };
  if (typeof rec.keys === "function") return rec.keys();
  return keys;
}

/** Drop every closet.week.v1.* key that is not this user's. */
export function clearOtherWeekPlans(userId: string, storage?: WeekStorage | null): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  const keep = weekStorageKey(weekOwner(userId));
  try {
    const keys = listKeys(store);
    for (const key of keys) {
      if (key.startsWith(WEEK_KEY_PREFIX) && key !== keep) store.removeItem(key);
    }
  } catch {
    /* private mode */
  }
}
