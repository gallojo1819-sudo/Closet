import { padBox, type CropBox } from "./scan.ts";

export const GROUP_PAD = 0.04;

export type Rgb = { r: number; g: number; b: number };

export type PixelRect = { x0: number; y0: number; x1: number; y1: number };

export type PixelCrop = { data: Uint8ClampedArray; width: number; height: number };

/** Pixel bounds of a fractional box. Inclusive start, exclusive end. */
export function boxPixelRect(box: CropBox, width: number, height: number): PixelRect {
  const x0 = Math.min(width, Math.max(0, Math.floor(box.x * width)));
  const y0 = Math.min(height, Math.max(0, Math.floor(box.y * height)));
  const x1 = Math.min(width, Math.max(x0, Math.ceil((box.x + box.w) * width)));
  const y1 = Math.min(height, Math.max(y0, Math.ceil((box.y + box.h) * height)));
  return { x0, y0, x1, y1 };
}

function rectsOverlap(a: PixelRect, b: PixelRect): boolean {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
}

function insideAny(x: number, y: number, rects: PixelRect[]): boolean {
  for (const r of rects) {
    if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return true;
  }
  return false;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

/** Colour of the surface the pieces sit on: pixels that are not inside a garment box. */
export function sampleBedspread(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  boxes: CropBox[],
): Rgb {
  const rects = boxes.map((box) => boxPixelRect(box, width, height));
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const stride = Math.max(1, Math.floor(Math.max(width, height) / 80));
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      if (insideAny(x, y, rects)) continue;
      const i = (y * width + x) * 4;
      rs.push(data[i]!);
      gs.push(data[i + 1]!);
      bs.push(data[i + 2]!);
    }
  }
  if (!rs.length) return { r: 210, g: 196, b: 170 };
  return { r: median(rs), g: median(gs), b: median(bs) };
}

function paintRect(data: Uint8ClampedArray, width: number, rect: PixelRect, colour: Rgb) {
  for (let y = rect.y0; y < rect.y1; y++) {
    for (let x = rect.x0; x < rect.x1; x++) {
      const i = (y * width + x) * 4;
      data[i] = colour.r;
      data[i + 1] = colour.g;
      data[i + 2] = colour.b;
      data[i + 3] = 255;
    }
  }
}

export function cropRect(src: Uint8ClampedArray, width: number, height: number, box: CropBox): PixelCrop {
  const rect = boxPixelRect(box, width, height);
  const cw = Math.max(1, rect.x1 - rect.x0);
  const ch = Math.max(1, rect.y1 - rect.y0);
  const data = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const from = ((rect.y0 + y) * width + (rect.x0 + x)) * 4;
      const to = (y * cw + x) * 4;
      data[to] = src[from]!;
      data[to + 1] = src[from + 1]!;
      data[to + 2] = src[from + 2]!;
      data[to + 3] = src[from + 3]!;
    }
  }
  return { data, width: cw, height: ch };
}

/**
 * Crop `boxes[mine]` with padding. Where another box meets that crop, paint it
 * the bedspread colour first, so the matte does not keep a neighbour's sleeve.
 */
export function maskedCrop(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  mine: number,
  boxes: CropBox[],
  pad = GROUP_PAD,
): PixelCrop {
  const mineBox = boxes[mine];
  if (!mineBox) return { data: new Uint8ClampedArray(4), width: 1, height: 1 };
  const padded = padBox(mineBox, pad);
  const cropPixels = boxPixelRect(padded, width, height);
  const colour = sampleBedspread(src, width, height, boxes);
  const painted = src.slice();
  for (let i = 0; i < boxes.length; i++) {
    if (i === mine) continue;
    const other = boxes[i];
    if (!other) continue;
    const otherPixels = boxPixelRect(other, width, height);
    if (!rectsOverlap(cropPixels, otherPixels)) continue;
    paintRect(painted, width, otherPixels, colour);
  }
  return cropRect(painted, width, height, padded);
}
