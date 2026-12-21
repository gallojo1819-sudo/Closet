/**
 * Per-account wardrobe preference on this device. "mens" | "womens" | "both".
 * Missing, invalid, or unreadable storage is "mens", which is today's outfits.
 * Never closet.v6, closet_meta, or closet-images. Not synced.
 */
import { useSyncExternalStore } from "react";
import { getAccount, useAccount } from "./cloud/account.ts";
import { readLocalOwner } from "./cloud/device-owner.ts";

export type WardrobeMode = "mens" | "womens" | "both";

export const WARDROBE_MODES = ["mens", "womens", "both"] as const;

export const WARDROBE_KEY_PREFIX = "closet.wardrobe.v1.";

export function isWardrobeMode(v: unknown): v is WardrobeMode {
  return v === "mens" || v === "womens" || v === "both";
}

/** Same owner rule as trip plans: a trimmed user id, or "local". */
export function wardrobeOwner(userId: string | null | undefined): string {
  const id = (userId ?? "").trim();
  return id || "local";
}

export function wardrobeStorageKey(owner: string): string {
  return `${WARDROBE_KEY_PREFIX}${owner}`;
}

export type WardrobeStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  length?: number;
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function defaultStorage(): WardrobeStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRaw(owner: string, storage?: WardrobeStorage | null): string | null {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return null;
  try {
    return store.getItem(wardrobeStorageKey(owner));
  } catch {
    return null;
  }
}

/** Stored value only when it is one of the three. Anything else is "mens". */
export function readWardrobeMode(owner: string, storage?: WardrobeStorage | null): WardrobeMode {
  const raw = readRaw(owner, storage);
  return isWardrobeMode(raw) ? raw : "mens";
}

/** True when this owner has a saved choice. A skip leaves this false and reads "mens". */
export function hasWardrobeChoice(owner: string, storage?: WardrobeStorage | null): boolean {
  return isWardrobeMode(readRaw(owner, storage));
}

/** Writes only this owner's key. "mens" is stored so a chosen Men's is known. */
export function writeWardrobeMode(owner: string, mode: WardrobeMode, storage?: WardrobeStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (store) {
    try {
      store.setItem(wardrobeStorageKey(owner), mode);
    } catch {
      /* private mode: the hook still notifies */
    }
  }
  emit();
}

function listKeys(store: WardrobeStorage): string[] {
  const keys: string[] = [];
  const n = typeof store.length === "number" ? store.length : 0;
  if (typeof store.key === "function" && n > 0) {
    for (let i = 0; i < n; i += 1) {
      const k = store.key(i);
      if (k) keys.push(k);
    }
    return keys;
  }
  const rec = store as WardrobeStorage & { keys?: () => string[] };
  if (typeof rec.keys === "function") return rec.keys();
  return keys;
}

/** Drop every closet.wardrobe.v1.* key that is not this user's. */
export function clearOtherWardrobeModes(userId: string, storage?: WardrobeStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  const keep = wardrobeStorageKey(wardrobeOwner(userId));
  try {
    const keys = listKeys(store);
    for (const key of keys) {
      if (key.startsWith(WARDROBE_KEY_PREFIX) && key !== keep) store.removeItem(key);
    }
  } catch {
    /* private mode */
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The owner's saved mode. Server snapshot is "mens". */
export function useWardrobeMode(owner: string): WardrobeMode {
  return useSyncExternalStore(
    subscribe,
    () => readWardrobeMode(owner),
    () => "mens",
  );
}

/**
 * Signed-in id, else the device owner stamp, else "local".
 * Today, Lookbook, pack and the piece editor share this.
 */
export function useCurrentWardrobeMode(): WardrobeMode {
  const account = useAccount();
  const owner = wardrobeOwner(account.user?.id ?? readLocalOwner());
  return useWardrobeMode(owner);
}

/**
 * Same owner as the hook: the signed-in account, else the device stamp, else "local".
 * Worker jobs carry the mode themselves.
 */
export function readCurrentWardrobeMode(): WardrobeMode {
  const signedIn = getAccount().user?.id;
  return readWardrobeMode(wardrobeOwner(signedIn ?? readLocalOwner()));
}

/** Non-secret field on a tag request. "mens" leaves the prompt unchanged. */
export function wardrobeField(): { wardrobe: WardrobeMode } {
  return { wardrobe: readCurrentWardrobeMode() };
}
