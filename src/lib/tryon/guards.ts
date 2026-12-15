/** Pixel checks shared with the try-on result. No network. */

const PAPER_R = 244;
const PAPER_G = 239;
const PAPER_B = 230;

export function legsOnlyFromPixels(data: Uint8ClampedArray): boolean {
  let person = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const paper = Math.abs(r - PAPER_R) < 28 && Math.abs(g - PAPER_G) < 28 && Math.abs(b - PAPER_B) < 28;
    const white = r > 232 && g > 232 && b > 228;
    if (!paper && !white) person += 1;
  }
  return n > 0 && person / n < 0.03;
}

export function inventedWhiteFromPixels(data: Uint8ClampedArray): boolean {
  let white = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const paper = Math.abs(r - PAPER_R) < 28 && Math.abs(g - PAPER_G) < 28 && Math.abs(b - PAPER_B) < 28;
    if (paper) continue;
    if (r > 220 && g > 220 && b > 210) white += 1;
  }
  return n > 0 && white / n > 0.22;
}

const FACE_BINS = 8;
/** Below this, the result's face crop does not match the reference. */
export const FACE_MATCH_MIN = 0.55;

export function luminanceHist(data: Uint8ClampedArray, bins = FACE_BINS): number[] {
  const hist = new Array<number>(bins).fill(0);
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    const bin = Math.min(bins - 1, Math.floor(y / (256 / bins)));
    hist[bin] = (hist[bin] ?? 0) + 1;
    n += 1;
  }
  if (n < 1) return hist;
  for (let i = 0; i < bins; i++) hist[i] = (hist[i] ?? 0) / n;
  return hist;
}

export function histIntersection(a: number[], b: number[]): number {
  let inter = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) inter += Math.min(a[i] ?? 0, b[i] ?? 0);
  return inter;
}

export function histogramsDrift(ref: Uint8ClampedArray, result: Uint8ClampedArray): boolean {
  if (ref.length < 4 || result.length < 4) return false;
  const score = histIntersection(luminanceHist(ref), luminanceHist(result));
  return score < FACE_MATCH_MIN;
}

export function tryOnGuardFailure(flags: {
  legs: boolean;
  extras: boolean;
  face: boolean;
}): string | null {
  if (flags.legs) return "On you cropped to the legs — keeping the kit.";
  if (flags.extras) return "On you invented a garment that isn\u2019t in the closet — keeping the kit.";
  if (flags.face) return "On you changed the face — keeping the kit.";
  return null;
}

async function faceSample(dataUrl: string): Promise<Uint8ClampedArray | null> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("image"));
    el.src = dataUrl;
  });
  const w = 48;
  const h = 60;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const y1 = Math.max(1, Math.round(h * 0.28));
  const x0 = Math.round(w * 0.25);
  const x1 = Math.round(w * 0.75);
  return ctx.getImageData(x0, 0, Math.max(1, x1 - x0), y1).data;
}

/** A downscaled face crop of the result does not match the reference. Unknown images pass. */
export async function faceDrifted(refUrl: string, resultUrl: string): Promise<boolean> {
  if (typeof document === "undefined") return false;
  try {
    const ref = await faceSample(refUrl);
    const out = await faceSample(resultUrl);
    if (!ref || !out) return false;
    return histogramsDrift(ref, out);
  } catch {
    return false;
  }
}
