/**
 * What's Missing: the Closet page's gap list. Pure and deterministic. Reads rackNotes,
 * drops the idle-wear nudge and the even-rack note, and counts legal outfits a
 * hypothetical missing piece would complete with pieces already owned. No storage,
 * no fetch, no model. The rule check is called with occasion and pool only.
 *
 * The shell (titles, bodies, works-with) is cheap. Unlock counts walk the same
 * capped look grid as before and are filled after first paint on the Closet page.
 */
import { rackNotes, type RackNote } from "./gaps.ts";
import { readPool } from "./garment-read.ts";
import { lookFitsOccasion } from "./occasion-gate.ts";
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

type CountJob = {
  hyp: Garment;
  slot: "top" | "bottom" | "footwear";
  occasion: Occasion;
  pool: Garment[];
  tops: Garment[];
  bottoms: Garment[];
  shoes: Garment[];
  outers: Garment[];
  ti: number;
  bi: number;
  si: number;
  oi: number;
  seen: Set<string>;
  n: number;
  done: boolean;
};

function startCount(title: string, owned: Garment[]): CountJob {
  const hyp = hypotheticalPiece(title);
  const slot = slotForTitle(title);
  return {
    hyp,
    slot,
    occasion: occasionForTitle(title),
    pool: [...owned, hyp],
    tops: slot === "top" ? [hyp] : takeSlot(owned, "top", SLOT_CAP),
    bottoms: slot === "bottom" ? [hyp] : takeSlot(owned, "bottom", SLOT_CAP),
    shoes: slot === "footwear" ? [hyp] : takeSlot(owned, "footwear", SLOT_CAP),
    outers: takeSlot(owned, "outerwear", OUTER_CAP),
    ti: 0,
    bi: 0,
    si: 0,
    oi: -1,
    seen: new Set<string>(),
    n: 0,
    done: false,
  };
}

function consider(job: CountJob, look: Garment[]): void {
  if (!fillsSlot(look, job.hyp, job.slot)) return;
  const key = lookKey(look);
  if (job.seen.has(key)) return;
  job.seen.add(key);
  const view = readPool(look);
  if (!lookFitsOccasion(view, job.occasion, job.pool, undefined, { wideWeekdayTops: true })) return;
  if (ruleFails(look, { occasion: job.occasion, pool: job.pool }).length === 0) job.n += 1;
}

function advanceLook(job: CountJob): void {
  if (job.done) return;
  if (job.ti >= job.tops.length || job.bottoms.length === 0 || job.shoes.length === 0) {
    job.done = true;
    return;
  }
  const top = job.tops[job.ti]!;
  const bottom = job.bottoms[job.bi]!;
  const shoe = job.shoes[job.si]!;
  if (job.oi < 0) {
    consider(job, [top, bottom, shoe]);
    job.oi = 0;
    if (job.outers.length === 0) stepCursor(job);
    return;
  }
  consider(job, [top, bottom, shoe, job.outers[job.oi]!]);
  job.oi += 1;
  if (job.oi >= job.outers.length) stepCursor(job);
}

function stepCursor(job: CountJob): void {
  job.oi = -1;
  job.si += 1;
  if (job.si < job.shoes.length) return;
  job.si = 0;
  job.bi += 1;
  if (job.bi < job.bottoms.length) return;
  job.bi = 0;
  job.ti += 1;
  if (job.ti >= job.tops.length) job.done = true;
}

function summaryOf(count: number): string {
  return count === 1 ? "1 gap" : `${count} gaps`;
}

function shellItems(garments: Garment[]): { owned: Garment[]; items: MissingItem[] } | null {
  if (realPieceCount(garments) < WHATS_MISSING_MIN_PIECES) return null;
  const notes = rackNotes(garments).filter((n) => !SKIP_TITLES.has(n.title));
  if (!notes.length) return null;
  const owned = realPieces(garments);
  const ownedNames = new Set(owned.map((g) => g.name));
  const items: MissingItem[] = [];
  for (const note of notes) {
    if (items.length >= WHATS_MISSING_MAX_ITEMS) break;
    items.push({
      title: note.title,
      body: note.body,
      worksWith: worksWithOf(note, ownedNames),
      unlocks: 0,
      unlockLine: null,
    });
  }
  return { owned, items };
}

function viewOf(items: MissingItem[]): WhatsMissingView {
  return { show: true, items, summary: summaryOf(items.length) };
}

/**
 * Cheap Closet-page view: same titles, bodies, works-with, order and hidden
 * states as `whatsMissing`, with unlocks left at 0 so first paint stays light.
 */
export function whatsMissingShell(garments: Garment[], opts?: { today?: string; wardrobe?: "mens" | "womens" | "both" }): WhatsMissingView {
  void opts;
  const built = shellItems(garments);
  if (!built) return HIDDEN;
  return viewOf(built.items);
}

export type UnlockFill = {
  owned: Garment[];
  items: MissingItem[];
  index: number;
  job: CountJob | null;
};

/** Start filling unlock counts for a shell view. */
export function beginUnlockFill(shell: WhatsMissingView, garments: Garment[]): UnlockFill | null {
  if (!shell.show) return null;
  const owned = realPieces(garments);
  const items = shell.items.map((item) => ({ ...item, worksWith: [...item.worksWith] }));
  return {
    owned,
    items,
    index: 0,
    job: items[0] ? startCount(items[0].title, owned) : null,
  };
}

function applyCount(fill: UnlockFill): void {
  const item = fill.items[fill.index];
  if (!item || !fill.job) return;
  item.unlocks = fill.job.n;
  item.unlockLine = unlockLineOf(fill.job.n);
}

/**
 * Advance an unlock fill by about `budgetMs` of work. Returns the finished view
 * when every item has a count; otherwise null.
 */
export function stepUnlockFill(fill: UnlockFill, budgetMs = 8): WhatsMissingView | null {
  const started = performance.now();
  while (fill.index < fill.items.length) {
    if (!fill.job) fill.job = startCount(fill.items[fill.index]!.title, fill.owned);
    while (!fill.job.done) {
      advanceLook(fill.job);
      if (performance.now() - started >= budgetMs) return null;
    }
    applyCount(fill);
    fill.index += 1;
    fill.job = null;
  }
  return viewOf(fill.items);
}

function fillUnlocks(shell: WhatsMissingView, garments: Garment[]): WhatsMissingView {
  const fill = beginUnlockFill(shell, garments);
  if (!fill) return shell;
  while (fill.index < fill.items.length) {
    if (!fill.job) fill.job = startCount(fill.items[fill.index]!.title, fill.owned);
    while (!fill.job.done) advanceLook(fill.job);
    applyCount(fill);
    fill.index += 1;
    fill.job = null;
  }
  return viewOf(fill.items);
}

/**
 * Closet-page gap view. Hidden under 6 real pieces and when no real gap remains.
 * `opts.today` is accepted so idle logic can stay clock-free later; unused today
 * because sitting notes are dropped and rackNotes is left unchanged.
 */
export function whatsMissing(garments: Garment[], opts?: { today?: string; wardrobe?: "mens" | "womens" | "both" }): WhatsMissingView {
  return fillUnlocks(whatsMissingShell(garments, opts), garments);
}
