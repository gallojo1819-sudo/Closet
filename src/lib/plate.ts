import type { CutoutCheck, ImageSource } from "./types.ts";
import { PLATE_FAIL_MESSAGE } from "./scan.ts";
import { cutoutCheckOf, type SingleGarmentCheck } from "./single-garment.ts";

export const REPRINT_CAPTION = PLATE_FAIL_MESSAGE;

type CoverFields = {
  imageSrc?: string;
  cutoutSrc?: string;
  imageSource?: ImageSource | string;
  reprint?: boolean;
  plated?: boolean;
  category?: string;
  archived?: boolean;
  demo?: boolean;
  id?: string;
  notes?: string;
};

const PLATE_SOURCES = new Set(["official", "cutout", "segmented"]);

/** Short hash of a cover or original. A different file name is not a plate. */
const blobHashes = new Map<string, string>();
const unreadableBlobs = new Set<string>();
let blobRev = 0;
const blobListeners = new Set<() => void>();

function bumpBlobRev(): void {
  blobRev += 1;
  for (const fn of blobListeners) fn();
}

export function subscribeCoverBytes(fn: () => void): () => void {
  blobListeners.add(fn);
  return () => {
    blobListeners.delete(fn);
  };
}

export function coverByteRev(): number {
  return blobRev;
}

/** The hash stored for this photo. Empty until that photo itself is hashed. */
export function coverHashOf(src: string | undefined): string {
  return blobHashes.get(src?.trim() ?? "") ?? "";
}

export function resetBlobHashes(): void {
  blobHashes.clear();
  unreadableBlobs.clear();
  bumpBlobRev();
}

/** SHA-1, first 8 hex chars. Same width as `c-<sha>.jpg`. */
export async function shortBlobHash(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 8);
}

export function noteBlobHash(src: string, hash: string): void {
  const key = src.trim();
  if (!key || !hash || blobHashes.get(key) === hash) return;
  blobHashes.set(key, hash);
  unreadableBlobs.delete(key);
  bumpBlobRev();
}

export async function noteBlob(src: string, blob: Blob): Promise<string> {
  const hash = await shortBlobHash(await blob.arrayBuffer());
  noteBlobHash(src, hash);
  return hash;
}

export function markBlobUnreadable(src: string): void {
  const key = src.trim();
  if (!key || unreadableBlobs.has(key)) return;
  unreadableBlobs.add(key);
  bumpBlobRev();
}

/** True when both files were hashed and the bytes match. A different name is not enough. */
export function coverBytesMatch(g: CoverFields): boolean {
  const image = g.imageSrc?.trim() ?? "";
  const cutout = g.cutoutSrc?.trim() ?? "";
  if (!image || !cutout || image === cutout) return false;
  const a = blobHashes.get(cutout);
  const b = blobHashes.get(image);
  return Boolean(a && b && a === b);
}

/** False only while a distinct cover and original still need a hash. */
export function coverBytesKnown(g: CoverFields): boolean {
  const image = g.imageSrc?.trim() ?? "";
  const cutout = g.cutoutSrc?.trim() ?? "";
  if (!image || !cutout || image === cutout) return true;
  if (unreadableBlobs.has(image) || unreadableBlobs.has(cutout)) return true;
  return blobHashes.has(image) && blobHashes.has(cutout);
}

/**
 * The cover is still the phone photo.
 * Equal srcs, or a photo that never became a plate (camera matte writes :o and :c).
 */
export function coverIsOriginal(g: CoverFields): boolean {
  const image = g.imageSrc?.trim() ?? "";
  const cutout = g.cutoutSrc?.trim() ?? "";
  if (!image || !cutout) return false;
  if (image === cutout) return true;
  if (PLATE_SOURCES.has(g.imageSource ?? "")) return false;
  return g.imageSource === "photo";
}

/** Automatic pass. reprint false is the explicit "use my photo" choice. */
export function coverStillPhoto(g: CoverFields): boolean {
  if (g.reprint === false) return false;
  return coverIsOriginal(g);
}

export function notesSayHeld(notes?: string): boolean {
  return /\b(held|camera)\b/i.test(notes ?? "");
}

/** Outerwear shot on a phone that has never had a real plate saved. */
function cameraCover(g: CoverFields): boolean {
  return g.category === "outerwear" && notesSayHeld(g.notes) && g.plated !== true;
}

/**
 * A plate the grid, Lookbook, and On you may paint.
 * Official and segmented catalog rows may store the same URL for image and cutout.
 * A phone photo, an empty cover, a refused plate, a held shot still pointing at
 * itself, or a `c-<sha>.jpg` whose bytes match the original is not.
 */
export function hasCleanCover(g: CoverFields): boolean {
  const cutout = g.cutoutSrc?.trim() ?? "";
  const image = g.imageSrc?.trim() ?? "";
  if (!cutout) return false;
  if (g.reprint === true) return false;
  const source = g.imageSource ?? "";
  if (source === "photo") return false;
  if (!PLATE_SOURCES.has(source)) return false;
  if (image && cutout === image) {
    if (notesSayHeld(g.notes)) return false;
    return source === "official" || source === "segmented";
  }
  if (coverBytesMatch(g)) return false;
  if (cameraCover(g)) return false;
  return true;
}

/** The stored plate key when one already exists. Never the phone photo. */
export function keptPlateKey(g: CoverFields): string {
  if (cameraCover(g)) return "";
  if (coverBytesMatch(g)) return "";
  if (hasCleanCover(g)) return g.cutoutSrc?.trim() ?? "";
  const cutout = g.cutoutSrc?.trim() ?? "";
  const image = g.imageSrc?.trim() ?? "";
  if (!cutout || cutout === image || g.imageSource === "photo") return "";
  if (!PLATE_SOURCES.has(g.imageSource ?? "")) return "";
  return cutout;
}

/** Grid paper tile. A refused plate, or outerwear that still has no clean cover. */
export function needsReprintTile(g: CoverFields): boolean {
  if (hasCleanCover(g)) return false;
  if (g.reprint === true) return true;
  return g.category === "outerwear";
}

/**
 * All active, non-demo pieces that lack a clean cover or still fail the
 * studio gate (reprint, photo cover, missing cut-out). Paid redraw is not
 * part of this list.
 */
export function piecesNeedingStudio<T extends CoverFields>(garments: T[]): T[] {
  return garments.filter((g) => {
    if (g.archived || g.demo) return false;
    if (hasCleanCover(g) && g.reprint !== true) return false;
    const cutout = g.cutoutSrc?.trim() ?? "";
    const image = g.imageSrc?.trim() ?? "";
    const missing = !cutout;
    const held = notesSayHeld(g.notes);
    const photo = g.imageSource === "photo";
    const same = Boolean(image) && cutout === image;
    return missing || held || photo || same || coverBytesMatch(g) || g.reprint === true || !hasCleanCover(g);
  });
}

/**
 * One signed-in pass. Outerwear with no clean plate, when the cover is missing,
 * the notes say held or camera, imageSource is photo, the cutout URL is the original,
 * or the cover file is the same bytes as the original.
 */
export function jacketsNeedingPlate<T extends CoverFields>(garments: T[]): T[] {
  return piecesNeedingStudio(garments).filter((g) => g.category === "outerwear");
}

/** One pass. Outerwear only. A plate (official, cutout, segmented) is not included. */
export function rawOuterwearCovers<T extends CoverFields>(garments: T[]): T[] {
  return garments.filter(
    (g) => !g.archived && g.category === "outerwear" && coverStillPhoto(g),
  );
}

export type PlatePatch = {
  cutoutSrc: string;
  imageSource: ImageSource;
  matteQuality: "clean" | "busy";
  reprint: boolean;
  /** Set only when a real plate is saved. A refusal leaves this unset. */
  plated?: boolean;
  /** The single-garment verdict the stamp rests on. */
  cutoutCheck: CutoutCheck;
};

/** A stored cut-out apart from the phone photo: official, cutout or segmented, not refused. */
export function hasCutout(g: CoverFields): boolean {
  const cutout = g.cutoutSrc?.trim() ?? "";
  if (!cutout || g.reprint === true) return false;
  if (!PLATE_SOURCES.has(g.imageSource ?? "")) return false;
  return !coverIsOriginal(g);
}

/**
 * A cut-out the single-garment check has not passed: never checked (every cut-out made
 * before Oct 16 2026), or checked and the verdict was no or unclear.
 */
export function cutoutNeedsRecheck(g: CoverFields & { cutoutCheck?: CutoutCheck }): boolean {
  if (!hasCutout(g)) return false;
  return g.cutoutCheck?.one !== "yes";
}

/** Short line for the detail sheet. Empty when the cut-out passed or there is none. */
export function cutoutCheckCaption(g: CoverFields & { cutoutCheck?: CutoutCheck }): string {
  if (!cutoutNeedsRecheck(g)) return "";
  if (g.cutoutCheck?.one === "no") return "This cut-out showed more than this piece.";
  return "This cut-out was never checked for a single piece.";
}

/**
 * The only place a cover is stamped clean. "yes" is clean; "no" and "unclear" are busy and
 * reprint, so no path stamps a cut-out clean without the check having looked at it.
 */
export function matteFromCheck(check: SingleGarmentCheck): {
  matteQuality: "clean" | "busy";
  reprint: boolean;
  cutoutCheck: CutoutCheck;
} {
  const cutoutCheck = cutoutCheckOf(check);
  if (check.one === "yes") return { matteQuality: "clean", reprint: false, cutoutCheck };
  return { matteQuality: "busy", reprint: true, cutoutCheck };
}

function sameFileBytes(a: string, b: string): boolean {
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) return false;
  if (left === right) return true;
  const ha = blobHashes.get(left);
  const hb = blobHashes.get(right);
  return Boolean(ha && hb && ha === hb);
}

/**
 * Which picture would become the cover, before the single-garment check looks at it.
 * `image` is the picture to check (a data URL for a fresh plate, else the stored key);
 * `key` is what cutoutSrc would hold. Null: nothing to keep, the plate is refused.
 */
export function plateCandidate(
  garmentImageSrc: string,
  written: { reprint: boolean; cutoutSrc: string },
  plateKey: string,
  previousCutout = "",
): { image: string; key: string } | null {
  if (!written.reprint && written.cutoutSrc.startsWith("data:")) {
    return { image: written.cutoutSrc, key: plateKey };
  }
  const prev = previousCutout.trim();
  const prevIsPhoto =
    !prev || prev === garmentImageSrc || prev.startsWith("data:") || sameFileBytes(prev, garmentImageSrc);
  if (!prevIsPhoto) return { image: prev, key: prev };
  const fromWritten = written.cutoutSrc.trim();
  if (
    !written.reprint &&
    fromWritten &&
    fromWritten !== garmentImageSrc &&
    !fromWritten.startsWith("data:") &&
    !sameFileBytes(fromWritten, garmentImageSrc)
  ) {
    return { image: fromWritten, key: fromWritten };
  }
  return null;
}

/**
 * imageSrc is not in the patch. A clean plate is stored at plateKey.
 * A refusal does not point cutoutSrc at the phone photo.
 * A previous c- file that matches the original is not kept.
 * A previous plate whose bytes differ is left in place.
 * The candidate is stamped clean only when the single-garment check said yes about it;
 * on no or unclear the patch is busy and reprint, never clean, whichever branch found it.
 */
export function plateResultPatch(
  garmentImageSrc: string,
  written: { reprint: boolean; cutoutSrc: string },
  plateKey: string,
  previousCutout: string,
  check: SingleGarmentCheck,
): PlatePatch {
  const stamp = matteFromCheck(check);
  const refused: PlatePatch = {
    cutoutSrc: "",
    imageSource: "cutout",
    matteQuality: "busy",
    reprint: true,
    cutoutCheck: stamp.cutoutCheck,
  };
  const candidate = plateCandidate(garmentImageSrc, written, plateKey, previousCutout);
  if (!candidate) return refused;
  if (stamp.matteQuality !== "clean") return refused;
  return {
    cutoutSrc: candidate.key,
    imageSource: "cutout",
    matteQuality: stamp.matteQuality,
    reprint: stamp.reprint,
    plated: true,
    cutoutCheck: stamp.cutoutCheck,
  };
}

/** At most `concurrency` workers. Does not start until the caller awaits it. */
export async function runPlatePass<T>(
  items: T[],
  worker: (item: T) => Promise<void>,
  concurrency = 2,
): Promise<void> {
  if (!items.length) return;
  let cursor = 0;
  const n = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (;;) {
        const i = cursor++;
        if (i >= items.length) return;
        await worker(items[i]!);
      }
    }),
  );
}

