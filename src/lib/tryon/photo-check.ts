/**
 * Free, on-device checks for the try-on photo. No model call.
 * A pose reader can be registered for an in-browser pose model; none is bundled.
 * Without one, framing uses the person against the wall: head near the top,
 * feet near the bottom, and a standing shape rather than a face filling the frame.
 */

export const MIN_LONG_EDGE = 1200;
export const STORE_LONG_EDGE = 1536;
export const STORE_WIDTH = 1152;
export const STORE_HEIGHT = 1536;
export const STORE_QUALITY = 0.9;
export const CROP_MARGIN = 0.05;

export const TRYON_FIX = {
  portrait: "Turn the phone upright. A try-on photo is portrait.",
  resolution: "Retake it — the long edge needs to be at least 1200 px.",
  dark: "The photo is too dark. Face a window or turn on a light.",
  blown: "The photo is blown out. Step out of the glare and retake it.",
  contrast: "The photo is flat. Stand in even light against a plain wall.",
  blur: "The photo is blurry. Hold still and tap to focus.",
  feet: "Step back so your feet are in frame.",
  head: "Step back so your head is in frame.",
  body: "Step back so your whole body is in frame.",
} as const;

const DARK_MEAN = 45;
const BLOWN_MEAN = 230;
const MIN_STDEV = 12;
/** Variance of the Laplacian on a 96 px preview. A hard edge clears this; a smooth frame does not. */
const BLUR_MIN = 8;
const PERSON_DIST = 40;
const HEAD_MAX_TOP = 0.2;
const FEET_MIN_BOTTOM = 0.85;
const MIN_TALL = 1.45;

export type Rgba = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
};

export type Box = { x: number; y: number; w: number; h: number };

export type PhotoCheck = { ok: true } | { ok: false; fix: string };

export type TryOnPose = {
  head: boolean;
  shoulders: boolean;
  hips: boolean;
  knees: boolean;
  ankles: boolean;
};

export type PreparedTryOnPhoto = {
  ok: true;
  width: number;
  height: number;
  data: Uint8ClampedArray;
  quality: number;
};

type PoseReader = (image: Rgba) => TryOnPose | null;

let poseReader: PoseReader | null = null;

/** Register a local pose model. Null clears it. The geometry check still runs. */
export function setTryOnPoseReader(reader: PoseReader | null) {
  poseReader = reader;
}

export function readTryOnPose(image: Rgba): TryOnPose | null {
  if (!poseReader) return null;
  try {
    return poseReader(image);
  } catch {
    return null;
  }
}

export function checkTryOnPhoto(image: Rgba): PhotoCheck {
  if (image.width < 1 || image.height < 1) return { ok: false, fix: TRYON_FIX.body };
  if (image.height <= image.width) return { ok: false, fix: TRYON_FIX.portrait };
  if (Math.max(image.width, image.height) < MIN_LONG_EDGE) {
    return { ok: false, fix: TRYON_FIX.resolution };
  }
  const small = downsample(image, 96);
  const stats = lumaStats(small);
  if (stats.mean < DARK_MEAN) return { ok: false, fix: TRYON_FIX.dark };
  if (stats.mean > BLOWN_MEAN) return { ok: false, fix: TRYON_FIX.blown };
  if (stats.stdev < MIN_STDEV) return { ok: false, fix: TRYON_FIX.contrast };
  if (varianceOfLaplacian(small) < BLUR_MIN) return { ok: false, fix: TRYON_FIX.blur };
  const box = personBox(image);
  const framing = framingFix(box, image.height);
  if (framing) return { ok: false, fix: framing };
  const pose = readTryOnPose(image);
  if (pose) {
    if (!pose.head) return { ok: false, fix: TRYON_FIX.head };
    if (!pose.shoulders || !pose.hips) return { ok: false, fix: TRYON_FIX.body };
    if (!pose.knees || !pose.ankles) return { ok: false, fix: TRYON_FIX.feet };
  }
  return { ok: true };
}

export function prepareTryOnPhoto(image: Rgba): { ok: false; fix: string } | PreparedTryOnPhoto {
  const check = checkTryOnPhoto(image);
  if (!check.ok) return check;
  const box = personBox(image);
  if (!box) return { ok: false, fix: TRYON_FIX.body };
  const crop = expandBox(box, image.width, image.height, CROP_MARGIN);
  const data = fitOnFrame(image, crop, STORE_WIDTH, STORE_HEIGHT);
  return {
    ok: true,
    width: STORE_WIDTH,
    height: STORE_HEIGHT,
    data,
    quality: STORE_QUALITY,
  };
}

export function varianceOfLaplacian(image: Rgba): number {
  const { data, width, height } = image;
  if (width < 3 || height < 3) return 0;
  const n = (width - 2) * (height - 2);
  let sum = 0;
  let sumSq = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const c = luma(data, (y * width + x) * 4);
      const up = luma(data, ((y - 1) * width + x) * 4);
      const down = luma(data, ((y + 1) * width + x) * 4);
      const left = luma(data, (y * width + (x - 1)) * 4);
      const right = luma(data, (y * width + (x + 1)) * 4);
      const lap = up + down + left + right - 4 * c;
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

export function personBox(image: Rgba): Box | null {
  const bg = cornerColor(image);
  let minX = image.width;
  let minY = image.height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  const { data, width, height } = image;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (dist(data[i]!, data[i + 1]!, data[i + 2]!, bg) < PERSON_DIST) continue;
      count += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count < width * height * 0.02 || maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

export function expandBox(box: Box, width: number, height: number, margin: number): Box {
  const mx = width * margin;
  const my = height * margin;
  const x0 = Math.max(0, box.x - mx);
  const y0 = Math.max(0, box.y - my);
  const x1 = Math.min(width, box.x + box.w + mx);
  const y1 = Math.min(height, box.y + box.h + my);
  const x = Math.floor(x0);
  const y = Math.floor(y0);
  return {
    x,
    y,
    w: Math.max(1, Math.ceil(x1) - x),
    h: Math.max(1, Math.ceil(y1) - y),
  };
}

function framingFix(box: Box | null, height: number): string | null {
  if (!box) return TRYON_FIX.body;
  const top = box.y / height;
  const bottom = (box.y + box.h) / height;
  const tall = box.h / Math.max(box.w, 1);
  if (top > HEAD_MAX_TOP) return TRYON_FIX.head;
  if (bottom < FEET_MIN_BOTTOM || tall < MIN_TALL) return TRYON_FIX.feet;
  return null;
}

function fitOnFrame(image: Rgba, crop: Box, outW: number, outH: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const bg = cornerColor(image);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = bg[0];
    out[i + 1] = bg[1];
    out[i + 2] = bg[2];
    out[i + 3] = 255;
  }
  const scale = Math.min(outW / crop.w, outH / crop.h);
  const dw = Math.max(1, Math.round(crop.w * scale));
  const dh = Math.max(1, Math.round(crop.h * scale));
  const ox = Math.floor((outW - dw) / 2);
  const oy = Math.floor((outH - dh) / 2);
  for (let y = 0; y < dh; y++) {
    const sy = crop.y + Math.min(crop.h - 1, Math.floor((y * crop.h) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = crop.x + Math.min(crop.w - 1, Math.floor((x * crop.w) / dw));
      const si = (sy * image.width + sx) * 4;
      const di = ((oy + y) * outW + (ox + x)) * 4;
      out[di] = image.data[si]!;
      out[di + 1] = image.data[si + 1]!;
      out[di + 2] = image.data[si + 2]!;
      out[di + 3] = 255;
    }
  }
  return out;
}

function lumaStats(image: Rgba): { mean: number; stdev: number } {
  const n = image.width * image.height;
  if (n < 1) return { mean: 0, stdev: 0 };
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    const y = luma(image.data, i);
    sum += y;
    sumSq += y * y;
  }
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  return { mean, stdev: Math.sqrt(variance) };
}

function downsample(image: Rgba, maxEdge: number): Rgba {
  const long = Math.max(image.width, image.height);
  if (long <= maxEdge) return image;
  const scale = maxEdge / long;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor((y * image.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor((x * image.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * image.width) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * image.width + xx) * 4;
          r += image.data[i]!;
          g += image.data[i + 1]!;
          b += image.data[i + 2]!;
          n += 1;
        }
      }
      const o = (y * width + x) * 4;
      data[o] = r / n;
      data[o + 1] = g / n;
      data[o + 2] = b / n;
      data[o + 3] = 255;
    }
  }
  return { data, width, height };
}

function cornerColor(image: Rgba): [number, number, number] {
  const span = Math.max(4, Math.min(12, Math.floor(Math.min(image.width, image.height) / 20)));
  const spots: [number, number][] = [
    [0, 0],
    [image.width - span, 0],
    [0, image.height - span],
    [image.width - span, image.height - span],
  ];
  const samples: [number, number, number][] = [];
  for (const [x0, y0] of spots) {
    for (let y = y0; y < y0 + span; y++) {
      for (let x = x0; x < x0 + span; x++) {
        const i = (y * image.width + x) * 4;
        samples.push([image.data[i]!, image.data[i + 1]!, image.data[i + 2]!]);
      }
    }
  }
  samples.sort((a, b) => lumaOf(a[0], a[1], a[2]) - lumaOf(b[0], b[1], b[2]));
  return samples[Math.floor(samples.length / 2)] ?? [210, 206, 196];
}

function luma(data: Uint8ClampedArray, i: number): number {
  return lumaOf(data[i]!, data[i + 1]!, data[i + 2]!);
}

function lumaOf(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function dist(r: number, g: number, b: number, bg: [number, number, number]): number {
  const dr = r - bg[0];
  const dg = g - bg[1];
  const db = b - bg[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}
