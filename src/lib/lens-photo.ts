/**
 * Client shrink for a Lens upload. Starts at a 1024 px long edge JPEG and steps
 * quality, then size, down until the payload is under 500 KB.
 */
import { LENS_MAX_BYTES, dataUrlBytes } from "./lens-search.ts";

export async function shrinkLensJpeg(src: string, edge: number, quality: number): Promise<string> {
  if (typeof document === "undefined") return src;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("resize"));
      el.src = src;
    });
    const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", quality);
  } catch {
    return src;
  }
}

/** Prefer a clean cut-out on paper; otherwise the original photo. */
export function lensPhotoSource(cutout: string | null, original: string, cutoutOk: boolean): string {
  if (cutoutOk && cutout) return cutout;
  return original;
}

export async function fitLensPhoto(src: string): Promise<string> {
  let current = src;
  let edge = 1024;
  let quality = 0.85;
  current = await shrinkLensJpeg(current, edge, quality);
  for (let i = 0; i < 8 && dataUrlBytes(current) > LENS_MAX_BYTES; i++) {
    if (quality > 0.5) quality = Math.max(0.5, quality - 0.15);
    else edge = Math.max(480, Math.round(edge * 0.75));
    current = await shrinkLensJpeg(current, edge, quality);
  }
  return current;
}
