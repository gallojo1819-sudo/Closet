/**
 * In-memory chapter cache for one Lookbook session. A hit is the dressed week,
 * the idea rows, and the book the page already built, so a return visit does
 * not post another engine job. Nothing is written to IndexedDB or the closet.
 */
import type { Way } from "./detectors.ts";
import type { Look } from "./types.ts";

export type BookSnap = {
  week: Look[];
  ways: Way[];
  shown: Way[];
  /** Piece ids of the chapter, in book order. Scores are not stored. */
  book: string[][];
  unpairable: string[];
};

const MAX = 12;
const entries = new Map<string, BookSnap>();

/** `filterKey` plus the Re-dress salt. The page already builds `filterKey`. */
export function bookCacheKey(filterKey: string, rowSalt: number): string {
  return `${filterKey}:${rowSalt}`;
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
  for (const key of [...entries.keys()]) {
    if (key.startsWith(prefix)) entries.delete(key);
  }
}

export function clearAllBooks(): void {
  entries.clear();
}

/** Test hook. The page never reads this. */
export function bookCacheSize(): number {
  return entries.size;
}
