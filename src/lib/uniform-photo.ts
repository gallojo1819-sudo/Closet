/**
 * Display-time catalog render. One paper, one crop, one scale per type.
 *
 * Stored photos are not rewritten. Closet tiles, Lookbook cards, Today, and
 * the piece detail run this when they paint, so a camera-roll upload needs no
 * crop or outline step.
 *
 * Background is only what sits outside the piece: the frame, and a flat
 * white, off-white, tan, or grey box that surrounds the piece. A cream or
 * white garment is the piece, so it stays.
 */

import type { Category } from "./types.ts";

/** App paper #F4EFE6. */
export const PAPER = { r: 244, g: 239, b: 230 } as const;

export type UniformScale = "top" | "bottom" | "shoe" | "other";

/** How a category fills the 4:5 tile. Tops and jackets share one size. */
export function uniformScale(category: Category): UniformScale {
  switch (category) {
    case "top":
    case "outerwear":
    case "dress":
      return "top";
    case "bottom":
      return "bottom";
    case "footwear":
      return "shoe";
    case "accessory":
    case "other":
      return "other";
    default: {
      const never: never = category;
      return never;
    }
  }
}

/**
 * Empty margin on each side of the 4:5 canvas, as a fraction of that side.
 * Tops, jackets, and bottoms share a padding so a row of one type matches.
 * Shoes use less, so a landscape shoe fills the width and is still fully inside the frame.
 */
export const SCALE_PAD: Record<UniformScale, number> = {
  top: 0.08,
  bottom: 0.08,
  shoe: 0.045,
  other: 0.1,
};

const OUT_W = 560;
const OUT_H = 700;

type RGB = { r: number; g: number; b: number };

function dist(r: number, g: number, b: number, c: RGB): number {
  return Math.max(Math.abs(r - c.r), Math.abs(g - c.g), Math.abs(b - c.b));
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

function medianRGB(rs: number[], gs: number[], bs: number[]): RGB {
  return { r: median(rs), g: median(gs), b: median(bs) };
}

/**
 * A flat catalog ground: white, off-white, light grey, or a warm tan box.
 * A pink, khaki, olive, or brown piece fails at least one leg.
 */
export function isBoxNeutral(r: number, g: number, b: number): boolean {
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  const spread = hi - lo;
  const lum = (r + g + b) / 3;
  if (spread <= 18 && lum >= 150 && lum <= 255) return true;
  if (
    lum >= 180 &&
    lum <= 250 &&
    r >= g - 4 &&
    g >= b + 6 &&
    r - g <= 28 &&
    r - b <= 50 &&
    b >= 150 &&
    spread <= 46
  ) {
    return true;
  }
  return false;
}

function opaqueCount(data: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! >= 16) n++;
  }
  return n;
}

export type InkBox = { minX: number; minY: number; maxX: number; maxY: number };

export function opaqueBounds(data: Uint8ClampedArray, w: number, h: number): InkBox | null {
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! < 16) continue;
      n++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (n < 8 || maxX < minX || maxY < minY) return null;
  return { minX, minY, maxX, maxY };
}

function borderSample(data: Uint8ClampedArray, w: number, h: number): { bg: RGB; mad: number } {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const edge = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= edge && y >= edge && x < w - edge && y < h - edge) continue;
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) continue;
      rs.push(data[i]!);
      gs.push(data[i + 1]!);
      bs.push(data[i + 2]!);
    }
  }
  const bg = medianRGB(rs, gs, bs);
  const ds = rs.map((r, i) => dist(r, gs[i]!, bs[i]!, bg));
  const med = median(ds);
  const mad = median(ds.map((d) => Math.abs(d - med)));
  return { bg, mad };
}

/**
 * The piece, not the box around it. Neutral grounds (the white rectangle, the
 * paper) are skipped when a real garment color is in the frame.
 */
function garmentColor(data: Uint8ClampedArray, w: number, h: number, bg: RGB): RGB {
  const step = w * h > 280_000 ? 2 : 1;
  const gr: number[] = [];
  const gg: number[] = [];
  const gb: number[] = [];
  const or: number[] = [];
  const og: number[] = [];
  const ob: number[] = [];
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) continue;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      if (dist(r, g, b, bg) <= 10) continue;
      or.push(r);
      og.push(g);
      ob.push(b);
      if (!isBoxNeutral(r, g, b)) {
        gr.push(r);
        gg.push(g);
        gb.push(b);
      }
    }
  }
  // The piece is the color that fills the frame. Darker ribs on a cream knit
  // are not that color, so a navy shirt has to be most of the frame before it
  // wins over the surrounding ground.
  if (gr.length >= 24 && gr.length >= or.length * 0.72) return medianRGB(gr, gg, gb);
  if (or.length >= 12) return medianRGB(or, og, ob);
  const cx = (w / 2) | 0;
  const cy = (h / 2) | 0;
  const i = (cy * w + cx) * 4;
  return { r: data[i] ?? 40, g: data[i + 1] ?? 40, b: data[i + 2] ?? 40 };
}

/**
 * Neutral pixels held between the piece on both sides: a stripe, a button, a
 * collar gap. The ground beside the piece is open on one side and is not bridged.
 */
function bridgeMask(data: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const garment = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) continue;
      if (!isBoxNeutral(data[i]!, data[i + 1]!, data[i + 2]!)) garment[y * w + x] = 1;
    }
  }
  const reach = Math.max(6, Math.min(14, Math.round(Math.min(w, h) * 0.06)));
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let left = false;
      let right = false;
      let up = false;
      let down = false;
      for (let d = 1; d <= reach; d++) {
        if (x - d >= 0 && garment[y * w + (x - d)]) left = true;
        if (x + d < w && garment[y * w + (x + d)]) right = true;
        if (y - d >= 0 && garment[(y - d) * w + x]) up = true;
        if (y + d < h && garment[(y + d) * w + x]) down = true;
      }
      if ((left && right) || (up && down)) mask[y * w + x] = 1;
    }
  }
  return mask;
}

function floodClear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  accept: (r: number, g: number, b: number, x: number, y: number) => boolean,
  seedAt: (x: number, y: number) => boolean,
): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (seen[p]) return;
    seen[p] = 1;
    const i = p * 4;
    if (data[i + 3]! < 16) return;
    if (!accept(data[i]!, data[i + 1]!, data[i + 2]!, x, y)) return;
    stack.push(p);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (seedAt(x, y)) push(x, y);
    }
  }
  while (stack.length) {
    const p = stack.pop()!;
    data[p * 4 + 3] = 0;
    const x = p % w;
    const y = (p / w) | 0;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
}

/** If a peel would erase the piece, put the pixels back. */
function restoring(data: Uint8ClampedArray, w: number, h: number, run: () => void): boolean {
  const backup = data.slice();
  const before = opaqueCount(data);
  run();
  const after = opaqueCount(data);
  const floor = Math.max(30, Math.floor(w * h * 0.003));
  if (after < floor || after < before * 0.012) {
    data.set(backup);
    return false;
  }
  return after < before;
}

/**
 * Clear the ground that touches the frame. A wide tolerance reaches a white
 * rectangle that shares an edge with the paper. A cream piece sits close to
 * that paper, so the tolerance shrinks and an erased piece is restored.
 */
function peelOuter(data: Uint8ClampedArray, w: number, h: number, bridge: Uint8Array): void {
  const { bg, mad } = borderSample(data, w, h);
  const fg = garmentColor(data, w, h, bg);
  const sep = dist(fg.r, fg.g, fg.b, bg);
  let tol: number;
  let tight: number;
  if (sep < 18) {
    tol = 4;
    tight = 2;
  } else if (sep < 36) {
    tol = Math.max(8, Math.round(sep * 0.45));
    tight = 6;
  } else {
    tol = Math.min(48, Math.max(22, Math.round(sep * 0.55)));
    tight = 12;
  }
  if (mad > 16) {
    tol = Math.min(tol, 8);
    tight = Math.min(tight, 3);
  }
  const guard = sep < 36 ? 8 : 5;
  const edge = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  restoring(data, w, h, () => {
    floodClear(
      data,
      w,
      h,
      (r, g, b, x, y) => {
        if (bridge[y * w + x]) return false;
        const db = dist(r, g, b, bg);
        if (db <= tight) return true;
        if (!isBoxNeutral(r, g, b)) return false;
        const df = dist(r, g, b, fg);
        return db <= tol && db + guard < df;
      },
      (x, y) => x < edge || y < edge || x >= w - edge || y >= h - edge,
    );
  });
}

/**
 * A flat box that the frame flood could not reach (a white or grey rectangle
 * inside a cream margin). The box is the band around the piece. When that
 * band is the piece itself — a cream knit, a white sneaker — there is no
 * separate garment color and nothing is cleared.
 */
function peelInner(data: Uint8ClampedArray, w: number, h: number, bridge: Uint8Array): boolean {
  const box = opaqueBounds(data, w, h);
  if (!box) return false;
  const bw = box.maxX - box.minX + 1;
  const bh = box.maxY - box.minY + 1;
  if (bw < 8 || bh < 8) return false;
  const band = Math.max(2, Math.min(12, Math.round(Math.min(bw, bh) * 0.08)));
  const nr: number[] = [];
  const ng: number[] = [];
  const nb: number[] = [];
  const gr: number[] = [];
  const gg: number[] = [];
  const gb: number[] = [];
  const cr: number[] = [];
  const cg: number[] = [];
  const cb: number[] = [];
  const cx0 = box.minX + bw * 0.27;
  const cx1 = box.maxX - bw * 0.27;
  const cy0 = box.minY + bh * 0.27;
  const cy1 = box.maxY - bh * 0.27;
  let bandCount = 0;
  let neutralCount = 0;
  for (let y = box.minY; y <= box.maxY; y++) {
    for (let x = box.minX; x <= box.maxX; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3]! < 16) continue;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const neutral = isBoxNeutral(r, g, b);
      const onBand =
        x < box.minX + band ||
        x > box.maxX - band ||
        y < box.minY + band ||
        y > box.maxY - band;
      if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1) {
        cr.push(r);
        cg.push(g);
        cb.push(b);
      }
      if (!neutral) {
        gr.push(r);
        gg.push(g);
        gb.push(b);
      }
      if (!onBand) continue;
      bandCount++;
      if (!neutral) continue;
      neutralCount++;
      nr.push(r);
      ng.push(g);
      nb.push(b);
    }
  }
  if (bandCount < 16 || neutralCount < bandCount * 0.5 || gr.length < 12 || cr.length < 12) return false;
  const boxColor = medianRGB(nr, ng, nb);
  // The middle of the piece, not a dark stitch. A cream knit and a white
  // sneaker are the same color in the middle as on the rim, so they are not a box.
  const fg = medianRGB(cr, cg, cb);
  if (dist(fg.r, fg.g, fg.b, boxColor) < 26) return false;
  const boxTol = 18;
  return restoring(data, w, h, () => {
    floodClear(
      data,
      w,
      h,
      (r, g, b, x, y) => {
        if (bridge[y * w + x]) return false;
        const db = dist(r, g, b, boxColor);
        const df = dist(r, g, b, fg);
        return db <= boxTol && db + 6 < df;
      },
      (x, y) => {
        if (x < box.minX || y < box.minY || x > box.maxX || y > box.maxY) return false;
        const i = (y * w + x) * 4;
        if (data[i + 3]! < 16) return false;
        const onBand =
          x < box.minX + band ||
          y < box.minY + band ||
          x > box.maxX - band ||
          y > box.maxY - band;
        if (!onBand) return false;
        return isBoxNeutral(data[i]!, data[i + 1]!, data[i + 2]!);
      },
    );
  });
}

/**
 * The flood stops on the pixel that touches the piece, which leaves a one-pixel
 * ground fringe. Drop that fringe. A stripe held on both sides by the piece stays.
 * A cream or white piece is not the ground color, so it is not nibbled.
 */
function nibbleFringe(data: Uint8ClampedArray, w: number, h: number, bridge: Uint8Array): void {
  for (let pass = 0; pass < 3; pass++) {
    const clear: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3]! < 16 || bridge[y * w + x]) continue;
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        if (!isBoxNeutral(r, g, b)) continue;
        let cleared = 0;
        let left = false;
        let right = false;
        let up = false;
        let down = false;
        const crs: number[] = [];
        const cgs: number[] = [];
        const cbs: number[] = [];
        const look = (nx: number, ny: number, side: "l" | "r" | "u" | "d") => {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
            cleared++;
            return;
          }
          const j = (ny * w + nx) * 4;
          if (data[j + 3]! < 16) {
            cleared++;
            crs.push(data[j]!);
            cgs.push(data[j + 1]!);
            cbs.push(data[j + 2]!);
            return;
          }
          if (!isBoxNeutral(data[j]!, data[j + 1]!, data[j + 2]!)) {
            if (side === "l") left = true;
            else if (side === "r") right = true;
            else if (side === "u") up = true;
            else down = true;
          }
        };
        look(x - 1, y, "l");
        look(x + 1, y, "r");
        look(x, y - 1, "u");
        look(x, y + 1, "d");
        if (cleared === 0) continue;
        if ((left && right) || (up && down)) continue;
        const ground = medianRGB(crs, cgs, cbs);
        if (dist(r, g, b, ground) > 12) continue;
        clear.push(i);
      }
    }
    if (!clear.length) break;
    for (const i of clear) data[i + 3] = 0;
  }
}

/** Copy with the outside ground, including an inner catalog box, cleared to alpha 0. */
export function peelPiece(src: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const data = src.slice();
  const bridge = bridgeMask(data, w, h);
  peelOuter(data, w, h, bridge);
  for (let pass = 0; pass < 3; pass++) {
    if (!peelInner(data, w, h, bridge)) break;
  }
  nibbleFringe(data, w, h, bridge);
  return data;
}

function paintPaper(out: Uint8ClampedArray): void {
  for (let i = 0; i < out.length; i += 4) {
    out[i] = PAPER.r;
    out[i + 1] = PAPER.g;
    out[i + 2] = PAPER.b;
    out[i + 3] = 255;
  }
}

export type UniformFrame = {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
};

/**
 * Crop to the piece and place it on paper. The scale is the type's padding:
 * the whole piece stays inside the frame (a shoe is not cropped to look bigger).
 */
export function renderUniform(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  scale: UniformScale,
  outW = OUT_W,
  outH = OUT_H,
): UniformFrame {
  const peeled = peelPiece(src, w, h);
  const box = opaqueBounds(peeled, w, h);
  const pixels = new Uint8ClampedArray(outW * outH * 4);
  paintPaper(pixels);
  if (!box || outW < 2 || outH < 2) return { pixels, width: outW, height: outH };
  const sw = box.maxX - box.minX + 1;
  const sh = box.maxY - box.minY + 1;
  const pad = SCALE_PAD[scale];
  const innerW = outW * (1 - pad * 2);
  const innerH = outH * (1 - pad * 2);
  const fit = Math.min(innerW / sw, innerH / sh);
  const dw = sw * fit;
  const dh = sh * fit;
  const x0 = (outW - dw) / 2;
  const y0 = (outH - dh) / 2;
  for (let y = 0; y < outH; y++) {
    const sy = box.minY + ((y + 0.5 - y0) / fit - 0.5);
    if (sy < box.minY || sy > box.maxY) continue;
    const iy = Math.max(0, Math.min(h - 1, Math.round(sy)));
    for (let x = 0; x < outW; x++) {
      const sx = box.minX + ((x + 0.5 - x0) / fit - 0.5);
      if (sx < box.minX || sx > box.maxX) continue;
      const ix = Math.max(0, Math.min(w - 1, Math.round(sx)));
      const si = (iy * w + ix) * 4;
      if (peeled[si + 3]! < 16) continue;
      const di = (y * outW + x) * 4;
      pixels[di] = peeled[si]!;
      pixels[di + 1] = peeled[si + 1]!;
      pixels[di + 2] = peeled[si + 2]!;
      pixels[di + 3] = 255;
    }
  }
  return { pixels, width: outW, height: outH };
}
