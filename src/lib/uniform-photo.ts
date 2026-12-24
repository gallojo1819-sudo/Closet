/**
 * Display-time catalog render. One paper, one crop, one scale per type.
 *
 * Stored photos are not rewritten. Closet tiles, Lookbook cards, Today, and
 * the piece detail run this when they paint, so a camera-roll upload needs no
 * crop or outline step.
 *
 * Background is only what sits outside the piece: the frame, and a flat
 * white, off-white, tan, or grey box that surrounds the piece. A cream or
 * white garment is the piece, so it stays. A near-white rectangle around a
 * cream or tinted light garment is ground, and is cleared. A white garment
 * is not.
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

export const OUT_W = 560;
export const OUT_H = 700;

/** Display frames stop at 3x. A 4x screen still gets a 3x bitmap. */
export const DPR_CAP = 3;

/**
 * Largest input long edge. The display path passes the frame's long edge, so a
 * tile peels at about the size it paints. Nothing is enlarged, and nothing is
 * encoded until the frame is done.
 */
export const INPUT_MAX_EDGE = 1600;

export function fittedInputSize(
  srcW: number,
  srcH: number,
  frameLong = INPUT_MAX_EDGE,
): { width: number; height: number } {
  const long = Math.max(srcW, srcH, 1);
  const budget = Math.min(INPUT_MAX_EDGE, Math.max(2, frameLong));
  const fit = Math.min(1, budget / long);
  return {
    width: Math.max(2, Math.round(srcW * fit)),
    height: Math.max(2, Math.round(srcH * fit)),
  };
}

/**
 * CSS box times device pixel ratio, capped at {@link DPR_CAP}, and never
 * larger than the source bitmap. A 480px thumb is not stretched to 560.
 */
export function displayFrameSize(
  cssW: number,
  cssH: number,
  dpr: number,
  srcW: number,
  srcH: number,
): { width: number; height: number } {
  const ratio = Math.min(DPR_CAP, Math.max(1, dpr > 0 && Number.isFinite(dpr) ? dpr : 1));
  let width = Math.max(2, Math.round(Math.max(cssW, 1) * ratio));
  let height = Math.max(2, Math.round(Math.max(cssH, 1) * ratio));
  if (srcW >= 2 && srcH >= 2) {
    const scale = Math.min(1, srcW / width, srcH / height);
    width = Math.max(2, Math.round(width * scale));
    height = Math.max(2, Math.round(height * scale));
  }
  return { width, height };
}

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

function channelSpread(c: RGB): number {
  return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
}

function meanLum(c: RGB): number {
  return (c.r + c.g + c.b) / 3;
}

function nearWhitePixel(r: number, g: number, b: number): boolean {
  return (r + g + b) / 3 >= 245 && Math.max(r, g, b) - Math.min(r, g, b) <= 14;
}

/** Four straight sides of the opaque box, each mostly near-white. */
function sidesMostlyWhite(data: Uint8ClampedArray, w: number, box: InkBox, band: number): boolean {
  const side = (xs: number, xe: number, ys: number, ye: number) => {
    let n = 0;
    let hit = 0;
    for (let y = ys; y <= ye; y++) {
      for (let x = xs; x <= xe; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3]! < 16) continue;
        n++;
        if (nearWhitePixel(data[i]!, data[i + 1]!, data[i + 2]!)) hit++;
      }
    }
    return n >= 8 && hit >= n * 0.7;
  };
  const top = side(box.minX, box.maxX, box.minY, Math.min(box.maxY, box.minY + band - 1));
  const bottom = side(box.minX, box.maxX, Math.max(box.minY, box.maxY - band + 1), box.maxY);
  const left = side(box.minX, Math.min(box.maxX, box.minX + band - 1), box.minY, box.maxY);
  const right = side(Math.max(box.minX, box.maxX - band + 1), box.maxX, box.minY, box.maxY);
  return top && bottom && left && right;
}

/**
 * A near-white rectangle around a garment that is cream (about 236 or less)
 * or tinted. The garment is a different light tone from the box. A white
 * garment is the same tone, so this returns false and the box is kept.
 */
function whiteRectangleAroundLightPiece(
  data: Uint8ClampedArray,
  w: number,
  box: InkBox,
  band: number,
  boxColor: RGB,
  fg: RGB,
): boolean {
  if (!nearWhitePixel(boxColor.r, boxColor.g, boxColor.b)) return false;
  const fgLum = meanLum(fg);
  const fgSpread = channelSpread(fg);
  if (fgLum >= 242 && fgSpread <= 10) return false;
  const tinted = fgSpread >= 8;
  const creamOrBelow = fgLum <= 236;
  if (!tinted && !creamOrBelow) return false;
  if (dist(fg.r, fg.g, fg.b, boxColor) < 8) return false;
  return sidesMostlyWhite(data, w, box, band);
}

/**
 * A flat box that the frame flood could not reach (a white or grey rectangle
 * inside a cream margin). The box is the band around the piece. When that
 * band is the piece itself — a cream knit, a white sneaker — there is no
 * separate garment color and nothing is cleared. A near-white rectangle
 * around a cream or tinted light garment is the exception: the box is ground.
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
  if (bandCount < 16 || neutralCount < bandCount * 0.5 || cr.length < 12) return false;
  const boxColor = medianRGB(nr, ng, nb);
  // The middle of the piece, not a dark stitch. A cream knit and a white
  // sneaker are the same color in the middle as on the rim, so they are not a box.
  // A cream shirt is itself neutral, so it never fills `gr`. The white rectangle
  // around it is still ground when the four sides are white and the shirt is not.
  const fg = medianRGB(cr, cg, cb);
  const lightBox = whiteRectangleAroundLightPiece(data, w, box, band, boxColor, fg);
  if (!lightBox && gr.length < 12) return false;
  const close = dist(fg.r, fg.g, fg.b, boxColor) < 26;
  if (close && !lightBox) return false;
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

/**
 * After the peel, the 1–2px ring still holds ground colour from the JPEG.
 * Blend that ring toward the garment's own edge colour. Soft alpha is fine:
 * the frame paints paper behind it. A pixel that is already the garment stays.
 */
function decontaminateEdges(data: Uint8ClampedArray, w: number, h: number): void {
  const n = w * h;
  const distToClear = new Uint8Array(n);
  distToClear.fill(255);
  const queue: number[] = [];
  for (let p = 0; p < n; p++) {
    if (data[p * 4 + 3]! < 16) {
      distToClear[p] = 0;
      queue.push(p);
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const p = queue[qi]!;
    const d = distToClear[p]!;
    if (d >= 2) continue;
    const x = p % w;
    const y = (p / w) | 0;
    const step = (nx: number, ny: number) => {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
      const np = ny * w + nx;
      if (distToClear[np]! <= d + 1) return;
      distToClear[np] = d + 1;
      queue.push(np);
    };
    step(x - 1, y);
    step(x + 1, y);
    step(x, y - 1);
    step(x, y + 1);
  }
  const reach = 5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = distToClear[y * w + x]!;
      if (d < 1 || d > 2) continue;
      const i = (y * w + x) * 4;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      if (!isBoxNeutral(r, g, b)) continue;
      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];
      const y0 = Math.max(0, y - reach);
      const y1 = Math.min(h - 1, y + reach);
      const x0 = Math.max(0, x - reach);
      const x1 = Math.min(w - 1, x + reach);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          if (distToClear[yy * w + xx]! < 3) continue;
          const j = (yy * w + xx) * 4;
          if (data[j + 3]! < 16) continue;
          rs.push(data[j]!);
          gs.push(data[j + 1]!);
          bs.push(data[j + 2]!);
        }
      }
      if (rs.length < 4) continue;
      const ink = medianRGB(rs, gs, bs);
      if (dist(r, g, b, ink) < 10) continue;
      const mix = d === 1 ? 0.85 : 0.6;
      data[i] = Math.round(r + (ink.r - r) * mix);
      data[i + 1] = Math.round(g + (ink.g - g) * mix);
      data[i + 2] = Math.round(b + (ink.b - b) * mix);
      data[i + 3] = d === 1 ? 170 : 220;
    }
  }
}

/**
 * Share of the 1–2px edge that is still a light neutral ground colour.
 * Zero when the piece has no edge.
 */
export function groundFringeShare(data: Uint8ClampedArray, w: number, h: number): number {
  const n = w * h;
  const distToClear = new Uint8Array(n);
  distToClear.fill(255);
  const queue: number[] = [];
  for (let p = 0; p < n; p++) {
    if (data[p * 4 + 3]! < 16) {
      distToClear[p] = 0;
      queue.push(p);
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const p = queue[qi]!;
    const d = distToClear[p]!;
    if (d >= 2) continue;
    const x = p % w;
    const y = (p / w) | 0;
    const step = (nx: number, ny: number) => {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
      const np = ny * w + nx;
      if (distToClear[np]! <= d + 1) return;
      distToClear[np] = d + 1;
      queue.push(np);
    };
    step(x - 1, y);
    step(x + 1, y);
    step(x, y - 1);
    step(x, y + 1);
  }
  let fringe = 0;
  let ground = 0;
  for (let p = 0; p < n; p++) {
    const d = distToClear[p]!;
    if (d < 1 || d > 2) continue;
    const i = p * 4;
    if (data[i + 3]! < 16) continue;
    fringe++;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (isBoxNeutral(r, g, b) && (r + g + b) / 3 >= 170) ground++;
  }
  return fringe === 0 ? 0 : ground / fringe;
}

/** Copy with the outside ground, including an inner catalog box, cleared to alpha 0. */
export function peelPiece(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  opts?: { decontaminate?: boolean },
): Uint8ClampedArray {
  const data = src.slice();
  const bridge = bridgeMask(data, w, h);
  peelOuter(data, w, h, bridge);
  for (let pass = 0; pass < 3; pass++) {
    if (!peelInner(data, w, h, bridge)) break;
  }
  nibbleFringe(data, w, h, bridge);
  if (opts?.decontaminate !== false) decontaminateEdges(data, w, h);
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

type Sample = { r: number; g: number; b: number; a: number };

function texel(data: Uint8ClampedArray, w: number, h: number, x: number, y: number): Sample {
  if (x < 0 || y < 0 || x >= w || y >= h) return { r: 0, g: 0, b: 0, a: 0 };
  const i = (y * w + x) * 4;
  const a = data[i + 3]! / 255;
  if (a < 16 / 255) return { r: 0, g: 0, b: 0, a: 0 };
  return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]!, a };
}

/** Upscale and 1:1. Transparent texels drop out so the edge does not darken. */
function sampleBilinear(data: Uint8ClampedArray, w: number, h: number, x: number, y: number): Sample | null {
  if (x < -0.5 || y < -0.5 || x > w - 0.5 || y > h - 0.5) return null;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const s00 = texel(data, w, h, x0, y0);
  const s10 = texel(data, w, h, x0 + 1, y0);
  const s01 = texel(data, w, h, x0, y0 + 1);
  const s11 = texel(data, w, h, x0 + 1, y0 + 1);
  const w00 = s00.a * (1 - tx) * (1 - ty);
  const w10 = s10.a * tx * (1 - ty);
  const w01 = s01.a * (1 - tx) * ty;
  const w11 = s11.a * tx * ty;
  const a = w00 + w10 + w01 + w11;
  if (a < 0.35) return null;
  return {
    r: (s00.r * w00 + s10.r * w10 + s01.r * w01 + s11.r * w11) / a,
    g: (s00.g * w00 + s10.g * w10 + s01.g * w01 + s11.g * w11) / a,
    b: (s00.b * w00 + s10.b * w10 + s01.b * w01 + s11.b * w11) / a,
    a,
  };
}

/** Downscale. Each output pixel averages the source rectangle it covers. */
function sampleArea(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  rw: number,
  rh: number,
): Sample | null {
  const x0 = Math.max(0, Math.floor(cx - rw / 2));
  const x1 = Math.min(w - 1, Math.ceil(cx + rw / 2));
  const y0 = Math.max(0, Math.floor(cy - rh / 2));
  const y1 = Math.min(h - 1, Math.ceil(cy + rh / 2));
  if (x1 < x0 || y1 < y0) return null;
  const span = Math.max(x1 - x0, y1 - y0, 1);
  const step = span > 8 ? Math.ceil(span / 8) : 1;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  let n = 0;
  for (let y = y0; y <= y1; y += step) {
    for (let x = x0; x <= x1; x += step) {
      const s = texel(data, w, h, x, y);
      n++;
      r += s.r * s.a;
      g += s.g * s.a;
      b += s.b * s.a;
      a += s.a;
    }
  }
  if (n === 0 || a / n < 0.35) return null;
  return { r: r / a, g: g / a, b: b / a, a: a / n };
}

function compositeOnPaper(sample: Sample): { r: number; g: number; b: number } {
  const a = sample.a;
  return {
    r: sample.r * a + PAPER.r * (1 - a),
    g: sample.g * a + PAPER.g * (1 - a),
    b: sample.b * a + PAPER.b * (1 - a),
  };
}

const LIGHT_PIECE_LUM = 190;

/** Drop specks and one-pixel jags so the hairline follows the garment, not JPEG dust. */
function solidGarment(
  raw: Uint8Array,
  w: number,
  h: number,
  kept: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  kept.fill(0);
  const row = solidRow;
  const top = Math.max(1, y0);
  const bot = Math.min(h - 2, y1);
  const left = Math.max(1, x0);
  const right = Math.min(w - 2, x1);
  for (let y = top; y <= bot; y++) {
    const up = (y - 1) * w;
    const mid = y * w;
    const dn = (y + 1) * w;
    const xa = Math.max(0, left - 1);
    const xb = Math.min(w - 1, right + 1);
    for (let x = xa; x <= xb; x++) row[x] = raw[up + x]! + raw[mid + x]! + raw[dn + x]!;
    for (let x = left; x <= right; x++) {
      const p = mid + x;
      if (!raw[p]) continue;
      if (row[x - 1]! + row[x]! + row[x + 1]! >= 6) kept[p] = 1;
    }
  }
}

function boxSum(src: Uint8Array, w: number, h: number, radius: number): Uint16Array {
  const vert = new Uint16Array(src.length);
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let y = 0; y <= radius && y < h; y++) n += src[y * w + x]!;
    vert[x] = n;
    for (let y = 1; y < h; y++) {
      const add = y + radius;
      const drop = y - radius - 1;
      if (add < h) n += src[add * w + x]!;
      if (drop >= 0) n -= src[drop * w + x]!;
      vert[y * w + x] = n;
    }
  }
  const out = new Uint16Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let n = 0;
    for (let x = 0; x <= radius && x < w; x++) n += vert[row + x]!;
    out[row] = n;
    for (let x = 1; x < w; x++) {
      const add = x + radius;
      const drop = x - radius - 1;
      if (add < w) n += vert[row + add]!;
      if (drop >= 0) n -= vert[row + drop]!;
      out[row + x] = n;
    }
  }
  return out;
}

/**
 * Highlights on a cream or white piece are close to the paper and would
 * otherwise get a line through the cloth. Fill those holes so the hairline
 * sits only on the outside edge.
 */
function fillGarmentHoles(
  mask: Uint8Array,
  w: number,
  h: number,
  filled: Uint8Array,
  outside: Uint8Array,
  stack: Int32Array,
): void {
  const n = w * h;
  outside.fill(0);
  let sp = 0;
  const seed = (p: number) => {
    if (outside[p] || mask[p]) return;
    outside[p] = 1;
    stack[sp++] = p;
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + (w - 1));
  }
  while (sp) {
    const start = stack[--sp]!;
    const y = (start / w) | 0;
    const row = y * w;
    let left = start;
    while (left > row && !mask[left - 1] && !outside[left - 1]) {
      left--;
      outside[left] = 1;
    }
    let right = start;
    while (right + 1 < row + w && !mask[right + 1] && !outside[right + 1]) {
      right++;
      outside[right] = 1;
    }
    if (y > 0) {
      const up = row - w;
      for (let x = left; x <= right; x++) seed(up + (x - row));
    }
    if (y + 1 < h) {
      const dn = row + w;
      for (let x = left; x <= right; x++) seed(dn + (x - row));
    }
  }
  for (let p = 0; p < n; p++) filled[p] = mask[p] || !outside[p] ? 1 : 0;
}

/**
 * A near-white edge is ragged after the peel. Keep the solid core and grow it
 * back so the hairline is one smooth contour, not the noise.
 */
function smoothOutline(mask: Uint8Array, w: number, h: number): Uint8Array {
  const core = new Uint8Array(mask.length);
  const counts = boxSum(mask, w, h, 2);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const p = y * w + x;
      if (counts[p]! >= 18) core[p] = 1;
    }
  }
  const grown = core.slice();
  const near = boxSum(core, w, h, 2);
  for (let p = 0; p < grown.length; p++) {
    if (!core[p] && near[p]) grown[p] = 1;
  }
  return grown;
}

/**
 * Grid, detail, collage, and framed thumbs. Every piece gets a short contact
 * shadow so it separates from the paper. A light piece also keeps a 1px
 * hairline; a near-white piece uses the same edge, drawn lighter. The paper
 * colour itself is unchanged.
 */
let sepRaw = new Uint8Array(0);
let sepKept = new Uint8Array(0);
let sepFilled = new Uint8Array(0);
let sepOutside = new Uint8Array(0);
let sepStack = new Int32Array(0);
let solidRow = new Uint8Array(0);
const PAPER_R = PAPER.r;
const PAPER_G = PAPER.g;
const PAPER_B = PAPER.b;
const PAPER32 = ((255 << 24) | (PAPER.b << 16) | (PAPER.g << 8) | PAPER.r) >>> 0;

function ensureSepScratch(nPix: number, w: number): void {
  if (sepRaw.length === nPix && solidRow.length === w) return;
  sepRaw = new Uint8Array(nPix);
  sepKept = new Uint8Array(nPix);
  sepFilled = new Uint8Array(nPix);
  sepOutside = new Uint8Array(nPix);
  sepStack = new Int32Array(nPix);
  solidRow = new Uint8Array(w);
}

export function paintSeparation(pixels: Uint8ClampedArray, outW: number, outH: number): void {
  const nPix = outW * outH;
  ensureSepScratch(nPix, outW);
  const raw = sepRaw;
  raw.fill(0);
  let lumSum = 0;
  let n = 0;
  let minX = outW;
  let minY = outH;
  let maxX = 0;
  let maxY = 0;
  if (pixels.byteOffset % 4 === 0 && pixels.byteOffset + nPix * 4 <= pixels.buffer.byteLength) {
    const packed = new Uint32Array(pixels.buffer, pixels.byteOffset, nPix);
    for (let y = 0, i = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++, i++) {
        const v = packed[i]!;
        if (v === PAPER32) continue;
        const r = v & 255;
        const g = (v >> 8) & 255;
        const b = (v >> 16) & 255;
        const dr = r - PAPER_R;
        const dg = g - PAPER_G;
        const db = b - PAPER_B;
        if (dr <= 8 && dr >= -8 && dg <= 8 && dg >= -8 && db <= 8 && db >= -8) continue;
        raw[i] = 1;
        lumSum += (r + g + b) / 3;
        n++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  } else {
    for (let y = 0, i = 0, o = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++, i++, o += 4) {
        const r = pixels[o]!;
        const g = pixels[o + 1]!;
        const b = pixels[o + 2]!;
        if (r === PAPER_R && g === PAPER_G && b === PAPER_B) continue;
        const dr = r - PAPER_R;
        const dg = g - PAPER_G;
        const db = b - PAPER_B;
        if (dr <= 8 && dr >= -8 && dg <= 8 && dg >= -8 && db <= 8 && db >= -8) continue;
        raw[i] = 1;
        lumSum += (r + g + b) / 3;
        n++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (n < 8) return;
  const light = lumSum / n >= LIGHT_PIECE_LUM;
  let spreadSum = 0;
  if (light) {
    for (let i = 0, o = 0; i < nPix; i++, o += 4) {
      if (!raw[i]) continue;
      const r = pixels[o]!;
      const g = pixels[o + 1]!;
      const b = pixels[o + 2]!;
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      spreadSum += mx - mn;
    }
  }
  // A near-white cloth is only a few points from the paper, so the line stays faint.
  const nearWhite = light && lumSum / n >= 228 && spreadSum / n < 16;
  const hairMix = light ? (nearWhite ? 0.06 : 0.1) : 0;
  const shadowStrength = nearWhite ? 0.06 : 0.1;
  // Light pieces need a cleaned mask so the hairline follows cloth, not JPEG dust.
  // A dark piece draws only the contact shadow, so the raw mask is enough.
  let piece: Uint8Array = raw;
  if (light) {
    solidGarment(raw, outW, outH, sepKept, minX, minY, maxX, maxY);
    fillGarmentHoles(sepKept, outW, outH, sepFilled, sepOutside, sepStack);
    piece = nearWhite ? smoothOutline(sepFilled, outW, outH) : sepFilled;
  }
  const x0 = Math.max(0, minX - 3);
  const y0 = Math.max(0, minY - 1);
  const x1 = Math.min(outW - 1, maxX + 3);
  const y1 = Math.min(outH - 1, maxY + 4);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = y * outW + x;
      if (piece[p]) continue;
      const o = p * 4;
      if (hairMix > 0) {
        let hair = false;
        if (x > 0 && piece[p - 1]) hair = true;
        else if (x + 1 < outW && piece[p + 1]) hair = true;
        else if (y > 0 && piece[p - outW]) hair = true;
        else if (y + 1 < outH && piece[p + outW]) hair = true;
        if (hair) {
          pixels[o] = Math.round(pixels[o]! * (1 - hairMix) + 23 * hairMix);
          pixels[o + 1] = Math.round(pixels[o + 1]! * (1 - hairMix) + 20 * hairMix);
          pixels[o + 2] = Math.round(pixels[o + 2]! * (1 - hairMix) + 15 * hairMix);
        }
      }
      let k = 0;
      const above = y > 0 ? piece[p - outW] : 0;
      if (above) k = 1;
      else {
        if (y > 0 && ((x > 0 && piece[p - outW - 1]) || (x + 1 < outW && piece[p - outW + 1]))) k = 0.65;
        else if (y > 1 && piece[p - outW - outW]) k = 0.65;
        else if (
          (y > 0 && ((x > 1 && piece[p - outW - 2]) || (x + 2 < outW && piece[p - outW + 2]))) ||
          (y > 1 && ((x > 0 && piece[p - outW - outW - 1]) || (x + 1 < outW && piece[p - outW - outW + 1]))) ||
          (y > 2 && piece[p - outW - outW - outW])
        ) {
          k = 0.35;
        }
      }
      if (k > 0) {
        const mix = shadowStrength * k;
        pixels[o] = Math.round(pixels[o]! * (1 - mix));
        pixels[o + 1] = Math.round(pixels[o + 1]! * (1 - mix));
        pixels[o + 2] = Math.round(pixels[o + 2]! * (1 - mix));
      }
    }
  }
}

export type UniformFrame = {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
};

export type UniformRenderOpts = { separate?: boolean };

/**
 * Crop to the piece and place it on paper. The scale is the type's padding:
 * the whole piece stays inside the frame (a shoe is not cropped to look bigger).
 * Downscales area-average. Everything else is bilinear. `separate` draws a
 * contact shadow on every piece, and a hairline on a light piece.
 */
export function renderUniform(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  scale: UniformScale,
  outW = OUT_W,
  outH = OUT_H,
  opts?: UniformRenderOpts,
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
  const down = fit < 0.999;
  const rw = down ? 1 / fit : 1;
  const rh = rw;
  for (let y = 0; y < outH; y++) {
    const sy = box.minY + ((y + 0.5 - y0) / fit - 0.5);
    if (sy < box.minY - 0.5 || sy > box.maxY + 0.5) continue;
    for (let x = 0; x < outW; x++) {
      const sx = box.minX + ((x + 0.5 - x0) / fit - 0.5);
      if (sx < box.minX - 0.5 || sx > box.maxX + 0.5) continue;
      const sample = down ? sampleArea(peeled, w, h, sx, sy, rw, rh) : sampleBilinear(peeled, w, h, sx, sy);
      if (!sample) continue;
      const color = compositeOnPaper(sample);
      const di = (y * outW + x) * 4;
      pixels[di] = Math.round(color.r);
      pixels[di + 1] = Math.round(color.g);
      pixels[di + 2] = Math.round(color.b);
      pixels[di + 3] = 255;
    }
  }
  if (opts?.separate) paintSeparation(pixels, outW, outH);
  return { pixels, width: outW, height: outH };
}
