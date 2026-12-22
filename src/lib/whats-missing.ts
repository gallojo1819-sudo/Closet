/**
 * What's Missing: the Closet page's gap list. Pure and deterministic. Menswear
 * reads rackNotes. Womenswear reads womenswearGaps. Both merges the two lists.
 * Drops the idle-wear nudge and the even-rack note, and counts legal outfits a
 * hypothetical missing piece would complete with pieces already owned. A
 * one-piece counts as dress plus shoes, with an optional outer, only in womens
 * and both. No storage, no fetch, no model.
 *
 * The shell (titles, bodies, works-with) is cheap. Unlock counts walk the same
 * capped look grid as before and are filled after first paint on the Closet page.
 */
import { rackNotes, womenswearGaps, type RackNote } from "./gaps.ts";
import { readPool } from "./garment-read.ts";
import { isOnePiece } from "./one-piece.ts";
import { lookFitsOccasion } from "./occasion-gate.ts";
import { ruleFails } from "./stylist/legal.ts";
import { slotOf } from "./style.ts";
import type { Garment, Occasion } from "./types.ts";
import type { WardrobeMode } from "./wardrobe-mode.ts";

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

type GapSlot = "top" | "bottom" | "footwear" | "outerwear" | "dress";

function slotForTitle(title: string): GapSlot {
  const t = title.toLowerCase();
  if (/\b(dress(?:es)?|jumpsuits?|rompers?)\b/.test(t)) return "dress";
  if (/\b(blazers?|trench(?:es)?|jackets?|coats?)\b/.test(t)) return "outerwear";
  if (/\b(loafers?|flats?|heels?|sandals?|boots?)\b/.test(t)) return "footwear";
  if (/\b(chinos?|trousers?|skirts?|pants?)\b/.test(t)) return "bottom";
  return "top";
}

function categoryFor(slot: GapSlot): Garment["category"] {
  switch (slot) {
    case "top":
      return "top";
    case "bottom":
      return "bottom";
    case "footwear":
      return "footwear";
    case "outerwear":
      return "outerwear";
    case "dress":
      return "dress";
    default: {
      const neverSlot: never = slot;
      return neverSlot;
    }
  }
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
    category: categoryFor(slot),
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

function takeSlot(
  pieces: Garment[],
  slot: "top" | "bottom" | "footwear" | "outerwear",
  cap: number,
  wardrobe?: "womens" | "both",
): Garment[] {
  const hits: Garment[] = [];
  for (const g of pieces) {
    if (slot === "top" && wardrobe && isOnePiece(g)) continue;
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

function takeOnes(pieces: Garment[], cap: number): Garment[] {
  const hits = pieces.filter((g) => isOnePiece(g));
  hits.sort(byId);
  return hits.slice(0, cap);
}

function lookKey(pieces: Garment[]): string {
  return pieces
    .map((g) => g.id)
    .sort()
    .join("|");
}

function fillsSlot(look: Garment[], hyp: Garment, slot: GapSlot): boolean {
  if (!look.some((g) => g.id === hyp.id)) return false;
  if (slot === "dress") return isOnePiece(hyp);
  const s = slotOf(hyp);
  if (slot === "top") return s === "top" || s === "dress";
  if (slot === "outerwear") return s === "outerwear";
  return s === slot;
}

function unlockLineOf(n: number): string | null {
  if (n <= 0) return null;
  if (n === 1) return "Could finish 1 outfit with pieces you own.";
  return `Could finish ${n} outfits with pieces you own.`;
}

type CountJob = {
  hyp: Garment;
  slot: GapSlot;
  wardrobe?: "womens" | "both";
  occasion: Occasion;
  pool: Garment[];
  tops: Garment[];
  bottoms: Garment[];
  shoes: Garment[];
  outers: Garment[];
  ones: Garment[];
  ti: number;
  bi: number;
  si: number;
  oi: number;
  oni: number;
  onePhase: boolean;
  seen: Set<string>;
  n: number;
  done: boolean;
};

function womensMode(mode?: WardrobeMode | null): "womens" | "both" | undefined {
  return mode === "womens" || mode === "both" ? mode : undefined;
}

function startCount(title: string, owned: Garment[], wardrobe?: "womens" | "both"): CountJob {
  const hyp = hypotheticalPiece(title);
  const slot = slotForTitle(title);
  const ones = !wardrobe
    ? []
    : slot === "dress"
      ? [hyp]
      : slot === "footwear" || slot === "outerwear"
        ? takeOnes(owned, SLOT_CAP)
        : [];
  return {
    hyp,
    slot,
    wardrobe,
    occasion: occasionForTitle(title),
    pool: [...owned, hyp],
    tops: slot === "top" ? [hyp] : slot === "dress" ? [] : takeSlot(owned, "top", SLOT_CAP, wardrobe),
    bottoms: slot === "bottom" ? [hyp] : slot === "dress" ? [] : takeSlot(owned, "bottom", SLOT_CAP, wardrobe),
    shoes: slot === "footwear" ? [hyp] : takeSlot(owned, "footwear", SLOT_CAP, wardrobe),
    outers: slot === "outerwear" ? [hyp] : takeSlot(owned, "outerwear", OUTER_CAP, wardrobe),
    ones,
    ti: 0,
    bi: 0,
    si: 0,
    oi: -1,
    oni: 0,
    onePhase: false,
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
  if (job.wardrobe) {
    const gate = { wideWeekdayTops: true as const, wardrobe: job.wardrobe };
    if (!lookFitsOccasion(view, job.occasion, job.pool, undefined, gate)) return;
    if (ruleFails(look, { occasion: job.occasion, pool: job.pool, wardrobe: job.wardrobe }).length === 0) job.n += 1;
    return;
  }
  if (!lookFitsOccasion(view, job.occasion, job.pool, undefined, { wideWeekdayTops: true })) return;
  if (ruleFails(look, { occasion: job.occasion, pool: job.pool }).length === 0) job.n += 1;
}

function finishCore(job: CountJob): void {
  if (job.ones.length > 0 && job.shoes.length > 0) {
    job.onePhase = true;
    job.oni = 0;
    job.si = 0;
    job.oi = -1;
    return;
  }
  job.done = true;
}

function advanceLook(job: CountJob): void {
  if (job.done) return;
  if (job.onePhase) {
    advanceOne(job);
    return;
  }
  if (job.ti >= job.tops.length || job.bottoms.length === 0 || job.shoes.length === 0) {
    finishCore(job);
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

function advanceOne(job: CountJob): void {
  if (job.oni >= job.ones.length || job.shoes.length === 0) {
    job.done = true;
    return;
  }
  const one = job.ones[job.oni]!;
  const shoe = job.shoes[job.si]!;
  if (job.oi < 0) {
    consider(job, [one, shoe]);
    job.oi = 0;
    if (job.outers.length === 0) stepOne(job);
    return;
  }
  consider(job, [one, shoe, job.outers[job.oi]!]);
  job.oi += 1;
  if (job.oi >= job.outers.length) stepOne(job);
}

function stepOne(job: CountJob): void {
  job.oi = -1;
  job.si += 1;
  if (job.si < job.shoes.length) return;
  job.si = 0;
  job.oni += 1;
  if (job.oni >= job.ones.length) job.done = true;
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
  if (job.ti >= job.tops.length) finishCore(job);
}

function summaryOf(count: number): string {
  return count === 1 ? "1 gap" : `${count} gaps`;
}

function gapNotes(garments: Garment[], wardrobe?: WardrobeMode): RackNote[] {
  if (wardrobe === "womens") return womenswearGaps(garments);
  if (wardrobe === "both") {
    const seen = new Set<string>();
    const out: RackNote[] = [];
    for (const note of [...rackNotes(garments), ...womenswearGaps(garments)]) {
      if (SKIP_TITLES.has(note.title) || seen.has(note.title)) continue;
      seen.add(note.title);
      out.push(note);
    }
    return out;
  }
  return rackNotes(garments).filter((n) => !SKIP_TITLES.has(n.title));
}

function shellItems(garments: Garment[], wardrobe?: WardrobeMode): { owned: Garment[]; items: MissingItem[] } | null {
  if (realPieceCount(garments) < WHATS_MISSING_MIN_PIECES) return null;
  const notes = gapNotes(garments, wardrobe);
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
export function whatsMissingShell(garments: Garment[], opts?: { today?: string; wardrobe?: WardrobeMode }): WhatsMissingView {
  const built = shellItems(garments, opts?.wardrobe);
  if (!built) return HIDDEN;
  return viewOf(built.items);
}

export type UnlockFill = {
  owned: Garment[];
  items: MissingItem[];
  index: number;
  job: CountJob | null;
  wardrobe?: "womens" | "both";
};

/** Start filling unlock counts for a shell view. */
export function beginUnlockFill(shell: WhatsMissingView, garments: Garment[], wardrobe?: WardrobeMode): UnlockFill | null {
  if (!shell.show) return null;
  const owned = realPieces(garments);
  const mode = womensMode(wardrobe);
  const items = shell.items.map((item) => ({ ...item, worksWith: [...item.worksWith] }));
  return {
    owned,
    items,
    index: 0,
    job: items[0] ? startCount(items[0].title, owned, mode) : null,
    wardrobe: mode,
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
    if (!fill.job) fill.job = startCount(fill.items[fill.index]!.title, fill.owned, fill.wardrobe);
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

function fillUnlocks(shell: WhatsMissingView, garments: Garment[], wardrobe?: WardrobeMode): WhatsMissingView {
  const fill = beginUnlockFill(shell, garments, wardrobe);
  if (!fill) return shell;
  while (fill.index < fill.items.length) {
    if (!fill.job) fill.job = startCount(fill.items[fill.index]!.title, fill.owned, fill.wardrobe);
    while (!fill.job.done) advanceLook(fill.job);
    applyCount(fill);
    fill.index += 1;
    fill.job = null;
  }
  return viewOf(fill.items);
}

/**
 * Closet-page gap view. Hidden under 6 real pieces and when no real gap remains.
 * Absent or "mens" reads rackNotes. "womens" reads womenswearGaps. "both" merges
 * them and keeps the cap of 4. `opts.today` stays unused: sitting notes are dropped.
 */
export function whatsMissing(garments: Garment[], opts?: { today?: string; wardrobe?: WardrobeMode }): WhatsMissingView {
  return fillUnlocks(whatsMissingShell(garments, opts), garments, opts?.wardrobe);
}
