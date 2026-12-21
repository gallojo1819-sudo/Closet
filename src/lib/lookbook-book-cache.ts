/**
 * In-memory chapter cache for one Lookbook session. A hit is the dressed week,
 * the idea rows, and the book the page already built, so a return visit does
 * not post another engine job. Nothing is written to IndexedDB or the closet.
 */
import type { Way } from "./detectors.ts";
import { ENGINE_VERSION } from "./engine-store.ts";
import type { Look } from "./types.ts";

export type BookSnap = {
  week: Look[];
  ways: Way[];
  shown: Way[];
  /** Piece ids of the chapter, in book order. */
  book: string[][];
  /** bookSupply ids from the ideaRows job, before the chapter pick. */
  supply?: string[][];
  /** bookSupply ids kept before the Experiment fill. */
  baseSupply?: string[][];
  unpairable: string[];
};

const MAX = 12;
const entries = new Map<string, BookSnap>();

/**
 * Engine version, the page's `filterKey`, and the Re-dress salt.
 * A new engine or a new reading cannot reuse a chapter dressed by the old one.
 * `rowSalt` is one number for the whole page, so one Re-dress also misses the
 * other families' keys. Those chapters dress again. They are not stale.
 */
export function bookCacheKey(filterKey: string, rowSalt: number): string {
  return `${ENGINE_VERSION}:${filterKey}:${rowSalt}`;
}

export function getBook(key: string): BookSnap | null {
  const hit = entries.get(key);
  if (!hit) return null;
  entries.delete(key);
  entries.set(key, hit);
  return hit;
}

/** The stored chapter, without moving it in the LRU. Render reads this. */
export function readBook(key: string): BookSnap | null {
  return entries.get(key) ?? null;
}

export function putBook(key: string, snap: BookSnap): void {
  if (entries.has(key)) entries.delete(key);
  entries.set(key, snap);
  while (entries.size > MAX) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
}

/** Drops every chapter of one family. Other families stay. */
export function clearFamily(family: string): void {
  const prefix = `${family}:`;
  const versioned = `:${family}:`;
  for (const key of [...entries.keys()]) {
    if (key.startsWith(prefix) || key.includes(versioned)) entries.delete(key);
  }
}

export function clearAllBooks(): void {
  entries.clear();
}

/** Test hook. The page never reads this. */
export function bookCacheSize(): number {
  return entries.size;
}
