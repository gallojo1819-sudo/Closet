/**
 * What's Missing: the Closet page's gap list. Pure and deterministic. Reads rackNotes,
 * drops the idle-wear nudge and the even-rack note, and counts legal outfits a
 * hypothetical missing piece would complete with pieces already owned. No storage,
 * no fetch, no model. The rule check is called with occasion and pool only.
 */
import { rackNotes, type RackNote } from "./gaps.ts";
import { ruleFails } from "./stylist/legal.ts";
import { slotOf } from "./style.ts";
import type { Garment, Occasion } from "./types.ts";

export const WHATS_MISSING_MIN_PIECES = 6;
export const WHATS_MISSING_MAX_ITEMS = 4;

const SLOT_CAP = 40;
const OUTER_CAP = 6;
const SKIP_TITLES = new Set(["The rack is even", "Wear what’s sitting"]);
const TITLE_COLORS = ["white", "brown", "burgundy", "khaki"] as const;

export type MissingItem = {
  title: string;
  body: string;
  worksWith: string[];
  unlocks: number;
  unlockLine: string | null;
};

export type WhatsMissingView = { show: boolean; items: MissingItem[]; summary: string };

const HIDDEN: WhatsMissingView = { show: false, items: [], summary: "" };

export function realPieceCount(garments: Garment[]): number {
  let n = 0;
  for (const g of garments) {
    if (!g.archived && !g.demo) n += 1;
  }
  return n;
}

function realPieces(garments: Garment[]): Garment[] {
  return garments.filter((g) => !g.archived && !g.demo);
}

function worksWithOf(note: RackNote, ownedNames: Set<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of note.finishes) {
    for (const part of entry.split(" + ")) {
      const name = part.trim();
      if (!name || seen.has(name) || !ownedNames.has(name)) continue;
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

function colorFromTitle(title: string): string[] {
  const lower = title.toLowerCase();
  for (const c of TITLE_COLORS) {
    if (lower.includes(c)) return [c];
  }
  return [];
}

function slotForTitle(title: string): "top" | "bottom" | "footwear" {
  const t = title.toLowerCase();
  if (t.includes("loafer")) return "footwear";
  if (t.includes("chino")) return "bottom";
  return "top";
}

function occasionForTitle(title: string): Occasion {
  return /linen/i.test(title) ? "weekend" : "weekday";
}

/** In-memory stand-in for a missing type. Never stored. Defaults follow gaps.test.ts piece(). */
function hypotheticalPiece(title: string): Garment {
  const linen = /linen/i.test(title);
  const loafer = /loafer/i.test(title);
  const slot = slotForTitle(title);
  return {
    id: `whats-missing:${title}`,
    name: title,
    category: slot,
    subtype: title,
    colors: colorFromTitle(title),
    material: linen ? "linen" : loafer ? "leather" : "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: linen ? 1 : 3,
    seasons: [],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T12:00:00.000Z",
  };
}

function byId(a: Garment, b: Garment): number {
  return a.id.localeCompare(b.id);
}

function takeSlot(pieces: Garment[], slot: "top" | "bottom" | "footwear" | "outerwear", cap: number): Garment[] {
  const hits: Garment[] = [];
  for (const g of pieces) {
    const s = slotOf(g);
    if (slot === "top") {
      if (s === "top" || s === "dress") hits.push(g);
    } else if (s === slot) {
      hits.push(g);
    }
  }
  hits.sort(byId);
  return hits.slice(0, cap);
}

function lookKey(pieces: Garment[]): string {
  return pieces
    .map((g) => g.id)
    .sort()
    .join("|");
}

function fillsSlot(look: Garment[], hyp: Garment, slot: "top" | "bottom" | "footwear"): boolean {
  if (!look.some((g) => g.id === hyp.id)) return false;
  const s = slotOf(hyp);
  if (slot === "top") return s === "top" || s === "dress";
  return s === slot;
}

function unlockLineOf(n: number): string | null {
  if (n <= 0) return null;
  if (n === 1) return "Could finish 1 outfit with pieces you own.";
  return `Could finish ${n} outfits with pieces you own.`;
}

function countUnlocks(title: string, owned: Garment[]): number {
  const hyp = hypotheticalPiece(title);
  const slot = slotForTitle(title);
  const occasion = occasionForTitle(title);
  const pool = [...owned, hyp];
  const tops = slot === "top" ? [hyp] : takeSlot(owned, "top", SLOT_CAP);
  const bottoms = slot === "bottom" ? [hyp] : takeSlot(owned, "bottom", SLOT_CAP);
  const shoes = slot === "footwear" ? [hyp] : takeSlot(owned, "footwear", SLOT_CAP);
  const outers = takeSlot(owned, "outerwear", OUTER_CAP);
  const seen = new Set<string>();
  let n = 0;

  const consider = (look: Garment[]) => {
    if (!fillsSlot(look, hyp, slot)) return;
    const key = lookKey(look);
    if (seen.has(key)) return;
    seen.add(key);
    if (ruleFails(look, { occasion, pool }).length === 0) n += 1;
  };

  for (const top of tops) {
    for (const bottom of bottoms) {
      for (const shoe of shoes) {
        consider([top, bottom, shoe]);
        for (const outer of outers) consider([top, bottom, shoe, outer]);
      }
    }
  }
  return n;
}

function summaryOf(count: number): string {
  return count === 1 ? "1 gap" : `${count} gaps`;
}

/**
 * Closet-page gap view. Hidden under 6 real pieces and when no real gap remains.
 * `opts.today` is accepted so idle logic can stay clock-free later; unused today
 * because sitting notes are dropped and rackNotes is left unchanged.
 */
export function whatsMissing(garments: Garment[], opts?: { today?: string }): WhatsMissingView {
  void opts;
  if (realPieceCount(garments) < WHATS_MISSING_MIN_PIECES) return HIDDEN;

  const notes = rackNotes(garments).filter((n) => !SKIP_TITLES.has(n.title));
  if (!notes.length) return HIDDEN;

  const owned = realPieces(garments);
  const ownedNames = new Set(owned.map((g) => g.name));
  const items: MissingItem[] = [];
  for (const note of notes) {
    if (items.length >= WHATS_MISSING_MAX_ITEMS) break;
    const unlocks = countUnlocks(note.title, owned);
    items.push({
      title: note.title,
      body: note.body,
      worksWith: worksWithOf(note, ownedNames),
      unlocks,
      unlockLine: unlockLineOf(unlocks),
    });
  }

  return { show: true, items, summary: summaryOf(items.length) };
}
