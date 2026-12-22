import { BUY_CHECK_ID_PREFIX } from "./candidate.ts";
import type { Garment } from "../types.ts";

/** Display-only copy so LookCollage can paint the check photo. Not stored. */
export function paintCandidate(piece: Garment): Garment {
  if (!piece.id.startsWith(BUY_CHECK_ID_PREFIX)) return piece;
  if (!piece.imageSrc) return piece;
  return { ...piece, cutoutSrc: piece.imageSrc, imageSource: "segmented" };
}
