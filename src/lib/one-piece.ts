/**
 * A dress, jumpsuit, or romper stands in for a top and a bottom.
 * Menswear and a missing wardrobe mode never read this as a complete outfit.
 */
import type { Garment } from "./types.ts";
import type { WardrobeMode } from "./wardrobe-mode.ts";
import { slotOf } from "./style.ts";
import { wearSlot } from "./stylist/jackets.ts";

const ONE_PIECE_WORD = /\b(jumpsuits?|rompers?|playsuits?)\b/;

export function womenswearOn(mode: string | null | undefined): mode is "womens" | "both" {
  return mode === "womens" || mode === "both";
}

export function isOnePiece(g: {
  category?: string;
  subtype?: string;
  name?: string;
  notes?: string;
}): boolean {
  if (g.category === "dress") return true;
  const blob = `${g.subtype ?? ""} ${g.name ?? ""} ${g.notes ?? ""}`.toLowerCase();
  if (ONE_PIECE_WORD.test(blob)) return true;
  return slotOf(g as Garment) === "dress";
}

/** A second one-piece, or a separate top or bottom beside the one-piece. A mid layer or outer may stay. */
export function onePieceConflicts(pieces: readonly Garment[]): boolean {
  const ones = pieces.filter((g) => isOnePiece(g));
  if (ones.length === 0) return false;
  if (ones.length > 1) return true;
  for (const g of pieces) {
    if (isOnePiece(g)) continue;
    const slot = slotOf(g);
    if (slot === "bottom") return true;
    if (slot === "top") {
      const worn = wearSlot(g);
      if (worn === "mid" || worn === "outer") continue;
      return true;
    }
  }
  return false;
}

/** Footwear plus exactly one one-piece, and no separate top or bottom. */
export function onePieceCore(pieces: readonly Garment[]): boolean {
  if (onePieceConflicts(pieces)) return false;
  if (pieces.filter((g) => isOnePiece(g)).length !== 1) return false;
  return pieces.some((g) => slotOf(g) === "footwear");
}

export function coreCountOk(pieces: readonly Garment[], mode?: string | null): boolean {
  if (pieces.length >= 3) return true;
  return womenswearOn(mode) && pieces.length >= 2 && onePieceCore(pieces);
}

export function coreSlotsOk(
  pieces: readonly Garment[],
  ps: { top?: unknown; bottom?: unknown; shoe?: unknown },
  mode?: string | null,
): boolean {
  if (womenswearOn(mode)) {
    if (onePieceConflicts(pieces)) return false;
    if (onePieceCore(pieces)) return true;
  }
  return Boolean(ps.top && ps.bottom && ps.shoe);
}

/** A look the screens draw. Menswear stays at three pieces. A one-piece look may be two. */
export function lookIsShown(pieces: readonly Garment[], mode?: WardrobeMode | null): boolean {
  if (pieces.length >= 3) return true;
  return womenswearOn(mode) && pieces.length >= 2 && onePieceCore(pieces);
}
