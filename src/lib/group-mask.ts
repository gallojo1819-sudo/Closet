import type { CropBox } from "./scan.ts";

export const GROUP_PAD = 0.04;

/** Paint is skipped when the other garments cover more than this of the piece. */
export const GROUP_OVERLAP_SKIP = 0.25;

/** A patterned sheet feathers the painted edge by this many pixels. */
export const GROUP_FEATHER_PX = 3;

export type Rgb = { r: number; g: number; b: number };

export type BedspreadSample = { colour: Rgb; patterned: boolean };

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

function insideAny(x: number, y: number, rects: PixelRect[]): boolean {
  for (const r of rects) {
    if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return true;
  }
  return false;
}

function pointIn(u: number, v: number, box: CropBox): boolean {
  return u >= box.x && u < box.x + box.w && v >= box.y && v < box.y + box.h;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

/**
 * How much of `mine` sits inside any other box, 0 to 1.
 * A coarse grid, so stacked boxes are not counted twice.
 */
export function mineOverlapFraction(mine: CropBox, others: CropBox[]): number {
  const n = 24;
  let hit = 0;
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const u = mine.x + ((ix + 0.5) / n) * mine.w;
      const v = mine.y + ((iy + 0.5) / n) * mine.h;
      if (others.some((box) => pointIn(u, v, box))) hit += 1;
    }
  }
  return hit / (n * n);
}

/** The model's overlap flag, or a heavy stack, means the matte works alone. */
export function paintNeighbours(mine: CropBox, others: CropBox[], overlapsFlag: boolean): boolean {
  if (overlapsFlag) return false;
  return mineOverlapFraction(mine, others) <= GROUP_OVERLAP_SKIP;
}

/** Colour of the surface the pieces sit on, from pixels that are not inside a garment box. */
export function readBedspread(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  boxes: CropBox[],
): BedspreadSample {
  const rects = boxes.map((box) => boxPixelRect(box, width, height));
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const lums: number[] = [];
  const stride = Math.max(1, Math.floor(Math.max(width, height) / 40));
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      if (insideAny(x, y, rects)) continue;
      const i = (y * width + x) * 4;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      rs.push(r);
      gs.push(g);
      bs.push(b);
      lums.push(0.3 * r + 0.59 * g + 0.11 * b);
    }
  }
  if (!rs.length) return { colour: { r: 210, g: 196, b: 170 }, patterned: false };
  const mid = median(lums);
  const mad = median(lums.map((lum) => Math.abs(lum - mid)));
  return {
    colour: { r: median(rs), g: median(gs), b: median(bs) },
    patterned: mad > 12,
  };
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

function blend(orig: number, colour: number, t: number): number {
  return Math.round(orig * (1 - t) + colour * t);
}

/**
 * Paint other garments only where they fall outside this piece's own box.
 * The buffer is already the padded crop, not the whole frame.
 */
export function maskOnCrop(opts: {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  frameW: number;
  frameH: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  mine: CropBox;
  others: CropBox[];
  overlaps: boolean;
  bedspread: BedspreadSample;
}): Uint8ClampedArray {
  const out = opts.data.slice();
  if (!paintNeighbours(opts.mine, opts.others, opts.overlaps)) return out;
  const paint = new Uint8Array(opts.width * opts.height);
  const { colour } = opts.bedspread;
  for (let y = 0; y < opts.height; y++) {
    for (let x = 0; x < opts.width; x++) {
      const u = (opts.sx + (x + 0.5) * (opts.sw / opts.width)) / opts.frameW;
      const v = (opts.sy + (y + 0.5) * (opts.sh / opts.height)) / opts.frameH;
      if (pointIn(u, v, opts.mine)) continue;
      if (!opts.others.some((box) => pointIn(u, v, box))) continue;
      paint[y * opts.width + x] = 1;
    }
  }
  const feather = opts.bedspread.patterned ? GROUP_FEATHER_PX : 0;
  for (let y = 0; y < opts.height; y++) {
    for (let x = 0; x < opts.width; x++) {
      const p = y * opts.width + x;
      if (!paint[p]) continue;
      let t = 1;
      if (feather > 0) {
        let dist = feather;
        for (let dy = -feather; dy <= feather; dy++) {
          for (let dx = -feather; dx <= feather; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            const outside =
              nx < 0 || ny < 0 || nx >= opts.width || ny >= opts.height || !paint[ny * opts.width + nx];
            if (!outside) continue;
            dist = Math.min(dist, Math.max(Math.abs(dx), Math.abs(dy)));
          }
        }
        t = dist / feather;
      }
      const i = p * 4;
      out[i] = blend(out[i]!, colour.r, t);
      out[i + 1] = blend(out[i + 1]!, colour.g, t);
      out[i + 2] = blend(out[i + 2]!, colour.b, t);
      out[i + 3] = 255;
    }
  }
  return out;
}
