/**
 * Tailor check photo prep. Same types and HEIC handling as Check my fit, with a
 * longer long edge so hems, cuffs and shoulder seams stay readable. The free
 * on-device check runs before any server call. The photo is not stored.
 */
import { CHECK_FRAMES_MAX_BYTES } from "../ai-budget.ts";
import { isHeicFile } from "../camera.ts";
import { jpegDataUrl } from "../images.ts";
import {
  dataUrlBytes,
  CHECK_HEIC_TEXT,
  CHECK_OVERSIZE_TEXT,
  CHECK_READ_TEXT,
  CHECK_TYPE_TEXT,
} from "../outfit-check-copy.ts";
import { checkTryOnPhoto, type Rgba } from "../tryon/photo-check.ts";
import { TAILOR_PHOTO_NOTE } from "./copy.ts";

export const TAILOR_PHOTO_EDGE = 1536;
export const TAILOR_PHOTO_QUALITY = 0.85;

export type TailorFileResult = { ok: true; image: string } | { ok: false; error: string };
export type TailorPrecheck = { ok: true } | { ok: false; error: string };

const ALLOWED = /image\/(jpeg|jpg|pjpeg|png|webp)/i;
const ALLOWED_NAME = /\.(jpe?g|png|webp)$/i;

function allowedFile(file: { type: string; name: string }): boolean {
  if (isHeicFile(file)) return false;
  if (ALLOWED.test(file.type)) return true;
  return ALLOWED_NAME.test(file.name);
}

async function resized(file: Blob): Promise<TailorFileResult> {
  let image: string;
  try {
    image = await jpegDataUrl(file, TAILOR_PHOTO_EDGE, TAILOR_PHOTO_QUALITY);
  } catch {
    return { ok: false, error: CHECK_READ_TEXT };
  }
  if (dataUrlBytes(image) > CHECK_FRAMES_MAX_BYTES) return { ok: false, error: CHECK_OVERSIZE_TEXT };
  return { ok: true, image };
}

/**
 * JPEG, PNG or WebP, long edge 1536, quality 0.85. HEIC is converted when the browser can
 * decode it, and refused with a plain line when it cannot. Anything still over 2.4 MB is refused.
 */
export async function prepareTailorPhoto(file: File): Promise<TailorFileResult> {
  if (isHeicFile(file)) {
    const image = await resized(file);
    if (!image.ok) return { ok: false, error: CHECK_HEIC_TEXT };
    return image;
  }
  if (!allowedFile(file)) return { ok: false, error: CHECK_TYPE_TEXT };
  return resized(file);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("image"));
    el.src = url;
  });
}

/** Decode a data URL to pixels. Does not crop or store. */
export async function decodeTailorPhoto(image: string): Promise<Rgba> {
  const img = await loadImage(image);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return { data, width: canvas.width, height: canvas.height };
}

/**
 * Free on-device check. A photo that fails spends nothing. Does not call prepareTryOnPhoto.
 */
export async function precheckTailorPhoto(image: string): Promise<TailorPrecheck> {
  let pixels: Rgba;
  try {
    pixels = await decodeTailorPhoto(image);
  } catch {
    return { ok: false, error: `${CHECK_READ_TEXT} ${TAILOR_PHOTO_NOTE}` };
  }
  const check = checkTryOnPhoto(pixels);
  if (!check.ok) return { ok: false, error: `${check.fix} ${TAILOR_PHOTO_NOTE}` };
  return { ok: true };
}
