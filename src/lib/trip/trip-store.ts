/**
 * Trip plan persistence. One localStorage key per owner. Never writes closet.v6,
 * closet_meta, or closet-images.
 */
import type { TripPlan } from "./trip-plan.ts";

export const TRIP_KEY_PREFIX = "closet.trip.v1.";

export type TripStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  length?: number;
};

type StoredTrip = {
  owner: string;
  plan: TripPlan;
};

export function tripOwner(userId: string | null | undefined): string {
  const id = (userId ?? "").trim();
  return id || "local";
}

export function tripStorageKey(owner: string): string {
  return `${TRIP_KEY_PREFIX}${owner}`;
}

function defaultStorage(): TripStorage | null {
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

function isTripPlan(raw: unknown): raw is TripPlan {
  if (!raw || typeof raw !== "object") return false;
  const p = raw as Partial<TripPlan>;
  if (p.v !== 1) return false;
  if (!p.input || typeof p.input !== "object") return false;
  if (typeof p.place !== "string") return false;
  if (!Array.isArray(p.days) || !Array.isArray(p.checked)) return false;
  for (const day of p.days) {
    if (!day || typeof day !== "object") return false;
    if (typeof day.index !== "number" || typeof day.date !== "string") return false;
    if (!isWeatherSnap(day.weather)) return false;
    if (!Array.isArray(day.ids) || !Array.isArray(day.relaxed)) return false;
  }
  return true;
}

export function readTripPlan(
  owner: string,
  storage?: TripStorage | null,
): TripPlan | null {
  const store = storage ?? defaultStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(tripStorageKey(owner));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTrip> | TripPlan;
    if (!parsed || typeof parsed !== "object") return null;
    if ("plan" in parsed && parsed.plan) {
      if (typeof parsed.owner === "string" && parsed.owner !== owner) return null;
      return isTripPlan(parsed.plan) ? parsed.plan : null;
    }
    return isTripPlan(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeTripPlan(
  owner: string,
  plan: TripPlan,
  storage?: TripStorage | null,
): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  try {
    const payload: StoredTrip = { owner, plan };
    store.setItem(tripStorageKey(owner), JSON.stringify(payload));
  } catch {
    /* private mode */
  }
}

export function clearTripPlan(owner: string, storage?: TripStorage | null): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  try {
    store.removeItem(tripStorageKey(owner));
  } catch {
    /* private mode */
  }
}

export function setTripChecked(
  owner: string,
  checked: string[],
  storage?: TripStorage | null,
): TripPlan | null {
  const plan = readTripPlan(owner, storage);
  if (!plan) return null;
  const next = { ...plan, checked: [...checked] };
  writeTripPlan(owner, next, storage);
  return next;
}

function listKeys(store: TripStorage): string[] {
  const keys: string[] = [];
  const n = typeof store.length === "number" ? store.length : 0;
  if (typeof store.key === "function" && n > 0) {
    for (let i = 0; i < n; i += 1) {
      const k = store.key(i);
      if (k) keys.push(k);
    }
    return keys;
  }
  const rec = store as TripStorage & { keys?: () => string[] };
  if (typeof rec.keys === "function") return rec.keys();
  return keys;
}

/** Drop every closet.trip.v1.* key that is not this user's. */
export function clearOtherTripPlans(userId: string, storage?: TripStorage | null): void {
  const store = storage ?? defaultStorage();
  if (!store) return;
  const keep = tripStorageKey(tripOwner(userId));
  try {
    const keys = listKeys(store);
    for (const key of keys) {
      if (key.startsWith(TRIP_KEY_PREFIX) && key !== keep) store.removeItem(key);
    }
  } catch {
    /* private mode */
  }
}
