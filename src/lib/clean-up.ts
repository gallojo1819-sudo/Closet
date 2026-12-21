/**
 * Opt-in product shot. The local cutout stays the cover until the person taps Use this.
 * Group upload uses the same flag and the same run: setCleanUpWanted, or queueCleanUp per piece.
 * The render is stored at imageKey(id, "r"). :o and :c are never written here.
 */
import { imageKey } from "./images.ts";
import { coverRejected } from "./scan.ts";

/** Shown before the call. No provider name. */
export const CLEAN_UP_COST = "about 5¢";

export const CLEAN_UP_TOGGLE = "Clean up photos (uses AI)";

export const CLEAN_UP_BUTTON = "Clean it up";

export const USE_RENDER = "Use this";

/** Restores the cut-out cover. The raw photo stays the comparison on the left. */
export const USE_ORIGINAL = "Use the cut-out";

export const CLEAN_UP_HIDDEN = "That cleanup didn't keep this piece. The photo is unchanged.";

/** Appended to the product prompt for an opt-in clean-up. */
export const CLEANUP_FIDELITY =
  "Keep the exact colour, pattern, knit, logos and text. Do not add or remove details. Neatly folded or flat-laid as a product image. Keep exact stitching, trim, print, texture and proportions; plain neutral studio background #F4EFE6.";

/** 1K low. An edit otherwise comes back at medium, which costs more than 5¢. */
export function cleanupEditFields(): { resolution: "1k"; quality: "low" } {
  return { resolution: "1k", quality: "low" };
}

export type CoverChoice = "photo" | "render";

export function coverChoiceOf(g: { coverChoice?: string | null }): CoverChoice {
  return g.coverChoice === "render" ? "render" : "photo";
}

/** The picture the grid should paint. Absent choice keeps the cut-out. */
export function shownCoverKey(g: { id: string; cutoutSrc?: string; coverChoice?: string | null }): string {
  if (coverChoiceOf(g) === "render") return imageKey(g.id, "r");
  return g.cutoutSrc ?? "";
}

/** The only garment write Use this is allowed to make. */
export function renderChoicePatch(): { coverChoice: "render" } {
  return { coverChoice: "render" };
}

/** The only garment write Use original is allowed to make. */
export function photoChoicePatch(): { coverChoice: "photo" } {
  return { coverChoice: "photo" };
}

let wanted = false;

/** Add-screen toggle, default off. Group review sets the same flag. */
export function setCleanUpWanted(on: boolean): void {
  wanted = on;
}

export function cleanUpWanted(): boolean {
  return wanted;
}

/** How many image edits an upload may start. Off is zero. */
export function printsOnUpload(optIn: boolean): 0 | 1 {
  return optIn ? 1 : 0;
}

export type CleanUpRun = {
  printCalls: number;
  offered: boolean;
  writtenKey: string | null;
  error?: string;
};

export type CleanUpDeps = {
  id: string;
  original: string;
  print: (image: string) => Promise<{ ok: true; image: string } | { ok: false; error?: string }>;
  /** judgeHeldPlate, as the checker string coverRejected already understands. */
  judge: (image: string) => Promise<string>;
  /** Single-garment check. False hides the render. Must not write the garment. */
  guard: (image: string) => Promise<boolean>;
  /** Writes the render bytes. The key is always imageKey(id, "r"). */
  saveRender: (key: string, dataUrl: string) => Promise<void>;
};

/**
 * One image edit. The judge runs before the render is kept. A failed judge or a failed
 * single-garment check saves nothing. The cover choice is not touched.
 */
export async function runCleanUp(deps: CleanUpDeps): Promise<CleanUpRun> {
  const renderKey = imageKey(deps.id, "r");
  if (!deps.original) return { printCalls: 0, offered: false, writtenKey: null };
  const printed = await deps.print(deps.original);
  if (!printed.ok || !("image" in printed) || !printed.image) {
    return { printCalls: 1, offered: false, writtenKey: null, error: printed.ok ? undefined : printed.error };
  }
  const verdict = await deps.judge(printed.image);
  if (coverRejected(verdict)) return { printCalls: 1, offered: false, writtenKey: null };
  const single = await deps.guard(printed.image);
  if (!single) return { printCalls: 1, offered: false, writtenKey: null };
  await deps.saveRender(renderKey, printed.image);
  return { printCalls: 1, offered: true, writtenKey: renderKey };
}

export const CLEAN_UP_READY = "closet-clean-up";

export function noteCleanUp(id: string, offered: boolean): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CLEAN_UP_READY, { detail: { id, offered } }));
}
