/**
 * Client-side catalog matte.
 * Always returns a 4:5 paper canvas. Never edge-to-edge bedroom crops.
 * Floods only background connected to the frame so khaki-on-cream stays.
 */

import { assessCutout, qualityAfterGate } from "./cutout-quality.ts";
import { segmentPhoto } from "./segment.ts";

const PAPER = { r: 244, g: 239, b: 230 };
const BORDER = 10;
const OUTLIER_TOL = 34;
export const OUT_W = 1024;
export const OUT_H = 1280;
const PAD = 0.1;

export type MatteQuality = "clean" | "ok" | "busy";

/** What the upload actually is. Decides the cover path, not just the matte. */
export type IngestKind = "page" | "phone" | "studio";

export type MatteResult = {
  cutoutSrc: string;
  quality: MatteQuality;
  reason: string;
  kind: IngestKind;
};

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

function dist(r: number, g: number, b: number, cr: number, cg: number, cb: number) {
  return Math.max(Math.abs(r - cr), Math.abs(g - cg), Math.abs(b - cb));
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that photo"));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

export async function readAsImageSrc(file: File): Promise<string> {
  return fileToDataUrl(file);
}

function drawFit(
  img: HTMLImageElement,
  max = 1100,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(2, Math.round(img.naturalWidth * scale));
  const h = Math.max(2, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas, ctx };
}

function sampleBlock(
  data: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 4;
      rs.push(data[i]!);
      gs.push(data[i + 1]!);
      bs.push(data[i + 2]!);
    }
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

function sampleBorder(data: Uint8ClampedArray, w: number, h: number) {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const ds: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= BORDER && y >= BORDER && x < w - BORDER && y < h - BORDER) continue;
      const i = (y * w + x) * 4;
      rs.push(data[i]!);
      gs.push(data[i + 1]!);
      bs.push(data[i + 2]!);
    }
  }
  const bg = { r: median(rs), g: median(gs), b: median(bs) };
  let outliers = 0;
  for (let i = 0; i < rs.length; i++) {
    const d = dist(rs[i]!, gs[i]!, bs[i]!, bg.r, bg.g, bg.b);
    ds.push(d);
    if (d > OUTLIER_TOL) outliers++;
  }
  const frac = rs.length ? outliers / rs.length : 1;
  const med = median(ds);
  const mad = median(ds.map((d) => Math.abs(d - med)));
  return { bg, frac, mad, floodTol: Math.max(28, med + 2.4 * mad + 12) };
}

/** A studio/product shot: border is uniform, near-white and near-achromatic.
 *  A cream wall or wood floor fails at least one leg and gets the flood. */
export function borderIsCleanStudio(
  bg: { r: number; g: number; b: number },
  frac: number,
  mad: number,
  page = false,
): boolean {
  return looksStudio(bg, frac, mad) && !page;
}

function looksStudio(
  bg: { r: number; g: number; b: number },
  frac: number,
  mad: number,
): boolean {
  const lo = Math.min(bg.r, bg.g, bg.b);
  const spread =
    Math.max(bg.r, bg.g, bg.b) - lo;
  return frac <= 0.06 && mad <= 6 && lo >= 200 && spread <= 10;
}

/** Shopping-page screenshots also have a white border, but the top/bottom
 *  bands carry nav text, prices, "Add to bag", SKU/ID blocks. Dark ink there
 *  is page chrome. A single garment on white trips this too — that is not,
 *  by itself, a reason to reject the file. */
export function looksPage(data: Uint8ClampedArray, w: number, h: number): boolean {
  const band = Math.max(8, Math.round(h * 0.09));
  let dark = 0;
  let n = 0;
  for (const [y0, y1] of [
    [0, band],
    [h - band, h],
  ] as const) {
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4;
        n++;
        if (data[i]! < 90 && data[i + 1]! < 90 && data[i + 2]! < 90) dark++;
      }
    }
  }
  return n > 0 && dark / n > 0.004;
}

export const NO_GARMENT_REASON = "No garment in the frame.";

type InkComp = {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

const NEAR_WHITE_MIN = 236;
const NEAR_WHITE_SPREAD = 16;

function isNearWhite(r: number, g: number, b: number): boolean {
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  return lo >= NEAR_WHITE_MIN && hi - lo <= NEAR_WHITE_SPREAD;
}

function nearWhitePixel(r: number, g: number, b: number, a: number): boolean {
  if (a < 24) return true;
  return isNearWhite(r, g, b);
}

/** Connected non-white blobs. A logo line is small; a product tile is not. */
function inkComponents(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): { comps: InkComp[]; samples: number } {
  const step = w * h > 350_000 ? 3 : w * h > 140_000 ? 2 : 1;
  const gw = Math.ceil(w / step);
  const gh = Math.ceil(h / step);
  const mask = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    const y = Math.min(h - 1, gy * step);
    for (let gx = 0; gx < gw; gx++) {
      const x = Math.min(w - 1, gx * step);
      const i = (y * w + x) * 4;
      if (!nearWhitePixel(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!)) {
        mask[gy * gw + gx] = 1;
      }
    }
  }
  const seen = new Uint8Array(mask.length);
  const comps: InkComp[] = [];
  const stack: number[] = [];
  const push = (n: number) => {
    if (!mask[n] || seen[n]) return;
    seen[n] = 1;
    stack.push(n);
  };
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let area = 0;
    let minX = gw;
    let minY = gh;
    let maxX = 0;
    let maxY = 0;
    push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % gw;
      const y = (p / gw) | 0;
      area++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (x > 0) push(p - 1);
      if (x + 1 < gw) push(p + 1);
      if (y > 0) push(p - gw);
      if (y + 1 < gh) push(p + gw);
    }
    comps.push({
      area,
      minX: minX * step,
      minY: minY * step,
      maxX: Math.min(w - 1, maxX * step + step - 1),
      maxY: Math.min(h - 1, maxY * step + step - 1),
    });
  }
  return { comps, samples: Math.max(1, gw * gh) };
}

function productTile(box: InkComp, w: number, h: number, samples: number): boolean {
  const bw = box.maxX - box.minX + 1;
  const bh = box.maxY - box.minY + 1;
  return box.area / samples >= 0.02 && bw >= w * 0.12 && bh >= h * 0.08;
}

/**
 * A full shopping-page screenshot: page chrome, a tall frame (or three tiles),
 * and more than one product-sized blob on a white ground.
 * One garment on white is a product even when `looksPage` is true.
 */
export function frameRead(data: Uint8ClampedArray, w: number, h: number): "product" | "page" {
  if (w < 8 || h < 8) return "product";
  if (!looksPage(data, w, h)) return "product";
  const { comps, samples } = inkComponents(data, w, h);
  let white = 0;
  const step = w * h > 350_000 ? 3 : w * h > 140_000 ? 2 : 1;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (nearWhitePixel(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!)) white++;
    }
  }
  const whiteFrac = white / samples;
  const tiles = comps.filter((c) => productTile(c, w, h, samples));
  const tall = h / w >= 1.45;
  if (whiteFrac >= 0.35 && ((tall && tiles.length >= 2) || tiles.length >= 3)) return "page";
  return "product";
}

/** Bbox of the largest non-white object. Null when the frame is blank. */
export function largestInkBounds(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const { comps } = inkComponents(data, w, h);
  let best: InkComp | null = null;
  for (const c of comps) {
    if (!best || c.area > best.area) best = c;
  }
  if (!best || best.area < 4) return null;
  return { minX: best.minX, minY: best.minY, maxX: best.maxX, maxY: best.maxY };
}

export type MattePlan = {
  kind: IngestKind;
  /** ink: largest garment. content: every non-background pixel. flood: phone matte. frame: whole page. */
  crop: "ink" | "content" | "flood" | "frame";
};

/** What to do with a decoded frame. A page screenshot is the only reject. */
export function planMatte(input: {
  read: "product" | "page";
  chrome: boolean;
  studio: boolean;
  whiteGround: boolean;
}): MattePlan {
  if (input.read === "page") return { kind: "page", crop: "frame" };
  if (input.studio) return { kind: "studio", crop: input.chrome ? "ink" : "content" };
  if (input.chrome && input.whiteGround) return { kind: "phone", crop: "ink" };
  return { kind: "phone", crop: "flood" };
}

/** Same cut as `nearWhitePixel`. Off-white (200–235) is not a studio ground. */
export function groundIsWhite(bg: { r: number; g: number; b: number }): boolean {
  return isNearWhite(bg.r, bg.g, bg.b);
}

/** The plan `matteToPaper` uses, without decoding an image element. */
export function planForPixels(data: Uint8ClampedArray, w: number, h: number): MattePlan {
  const { bg, frac, mad } = sampleBorder(data, w, h);
  const chrome = looksPage(data, w, h);
  const read = frameRead(data, w, h);
  const studio = borderIsCleanStudio(bg, frac, mad, read === "page");
  return planMatte({
    read,
    chrome,
    studio,
    whiteGround: groundIsWhite(bg),
  });
}

/** Bbox of everything that is not the (uniform, clean) background. Used to
 *  fill official shots to ~80% of the page instead of a postage stamp. */
function contentBounds(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bg: { r: number; g: number; b: number },
  tol: number,
  floor = 30,
) {
  const t = Math.max(floor, tol);
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (dist(data[i]!, data[i + 1]!, data[i + 2]!, bg.r, bg.g, bg.b) <= t) continue;
      count++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count < w * h * 0.02 || maxX <= minX || maxY <= minY) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Largest dark blob, unless that blob is only a logo (under 4% of the frame).
 * Then cut everything that steps off the ground, including a near-white garment.
 * The usual content floor of 30 treats a 244 tee on white as paper.
 */
export function chooseInkCrop(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bg: { r: number; g: number; b: number },
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const ink = largestInkBounds(data, w, h);
  const frame = Math.max(1, w * h);
  const cover = ink ? ((ink.maxX - ink.minX + 1) * (ink.maxY - ink.minY + 1)) / frame : 0;
  if (ink && cover >= 0.04) return ink;
  return contentBounds(data, w, h, bg, 8, 8) ?? ink;
}

function sampleForeground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bg: { r: number; g: number; b: number },
) {
  const regions = [
    [0.38, 0.38, 0.62, 0.62],
    [0.28, 0.22, 0.72, 0.45],
    [0.28, 0.5, 0.72, 0.78],
    [0.2, 0.3, 0.45, 0.7],
    [0.55, 0.3, 0.8, 0.7],
  ] as const;
  let best = { r: 40, g: 40, b: 40 };
  let bestD = -1;
  for (const [a, b, c, d] of regions) {
    const fg = sampleBlock(
      data,
      w,
      Math.floor(w * a),
      Math.floor(h * b),
      Math.floor(w * c),
      Math.floor(h * d),
    );
    const dd = dist(fg.r, fg.g, fg.b, bg.r, bg.g, bg.b);
    if (dd > bestD) {
      bestD = dd;
      best = fg;
    }
  }
  return { fg: best, sep: bestD };
}

function floodBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bg: { r: number; g: number; b: number },
  fg: { r: number; g: number; b: number },
  floodTol: number,
  sep: number,
) {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const p = y * w + x;
    if (seen[p]) return;
    seen[p] = 1;
    stack.push(p);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  const close = sep < 22;
  while (stack.length) {
    const p = stack.pop()!;
    const i = p * 4;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const db = dist(r, g, b, bg.r, bg.g, bg.b);
    const df = dist(r, g, b, fg.r, fg.g, fg.b);
    const isBg = close ? db <= 16 : db < df - 4 && db <= floodTol;
    if (!isBg) continue;
    data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
    const x = p % w;
    const y = (p / w) | 0;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }
}

/** Apply a U-2-Netp mask. Alpha under 24 is treated as gone when the piece is trimmed. */
export function applySegmentMask(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  mask: Uint8Array,
): void {
  const n = Math.min(w * h, mask.length);
  for (let p = 0; p < n; p++) {
    if (mask[p]! >= 128) continue;
    const i = p * 4;
    data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
  }
}

function opaqueBounds(data: Uint8ClampedArray, w: number, h: number) {
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3]!;
      if (a < 24) continue;
      count++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count < w * h * 0.015 || maxX <= minX || maxY <= minY) return null;
  return { minX, minY, maxX, maxY, count };
}

function compositePaper(
  src: HTMLCanvasElement,
  box: { minX: number; minY: number; maxX: number; maxY: number } | null,
): string {
  const out = document.createElement("canvas");
  out.width = OUT_W;
  out.height = OUT_H;
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = `rgb(${PAPER.r}, ${PAPER.g}, ${PAPER.b})`;
  ctx.fillRect(0, 0, OUT_W, OUT_H);

  const innerW = OUT_W * (1 - PAD * 2);
  const innerH = OUT_H * (1 - PAD * 2);
  let sx = 0;
  let sy = 0;
  let sw = src.width;
  let sh = src.height;
  if (box) {
    sx = box.minX;
    sy = box.minY;
    sw = box.maxX - box.minX + 1;
    sh = box.maxY - box.minY + 1;
  }
  const scale = Math.min(innerW / sw, innerH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (OUT_W - dw) / 2;
  const dy = (OUT_H - dh) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
  return out.toDataURL("image/jpeg", 0.85);
}

/** True only when the frame border is already a clean studio ground. A room, hand, or floor is false. */
export async function imageBorderIsCleanStudio(src: string): Promise<boolean> {
  try {
    const img = await loadImage(src);
    const { canvas, ctx } = drawFit(img);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { bg, frac, mad } = sampleBorder(image.data, canvas.width, canvas.height);
    const page = looksPage(image.data, canvas.width, canvas.height);
    return borderIsCleanStudio(bg, frac, mad, page);
  } catch {
    return false;
  }
}

export async function matteToPaper(imageSrc: string): Promise<MatteResult> {
  const img = await loadImage(imageSrc);
  const { canvas, ctx } = drawFit(img);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { bg, frac, mad, floodTol } = sampleBorder(image.data, canvas.width, canvas.height);

  const chrome = looksPage(image.data, canvas.width, canvas.height);
  const plan = planForPixels(image.data, canvas.width, canvas.height);
  if (plan.kind === "page") {
    return {
      cutoutSrc: compositePaper(canvas, null),
      quality: "busy",
      kind: "page",
      reason: "Shopping page — crop to one piece.",
    };
  }
  if (plan.crop === "ink" || plan.crop === "content") {
    const box =
      plan.crop === "ink"
        ? chooseInkCrop(image.data, canvas.width, canvas.height, bg)
        : contentBounds(image.data, canvas.width, canvas.height, bg, floodTol);
    if (plan.crop === "ink" && !box) {
      return {
        cutoutSrc: compositePaper(canvas, null),
        quality: "busy",
        kind: "phone",
        reason: NO_GARMENT_REASON,
      };
    }
    const cutoutSrc = compositePaper(canvas, box);
    const proposed: MatteQuality = plan.kind === "studio" ? "clean" : "ok";
    const quality = qualityAfterGate(proposed, assessComposite(cutoutSrc, canvas, box));
    return {
      cutoutSrc,
      quality,
      kind: plan.kind,
      reason: chrome
        ? "Cut the garment out of the product photo."
        : "Already a catalog shot — centered on paper, pixels untouched.",
    };
  }

  const segmented = await trySegment(image.data, canvas.width, canvas.height);
  if (segmented) {
    applySegmentMask(image.data, canvas.width, canvas.height, segmented);
    ctx.putImageData(image, 0, 0);
    const box = opaqueBounds(image.data, canvas.width, canvas.height);
    const cutoutSrc = compositePaper(canvas, box);
    const quality = qualityAfterGate("clean", assessComposite(cutoutSrc, canvas, box));
    return {
      cutoutSrc,
      quality,
      reason: "Kept your real pixels — same fabric, same color — on paper.",
      kind: "phone",
    };
  }

  const { fg, sep } = sampleForeground(image.data, canvas.width, canvas.height, bg);

  floodBackground(image.data, canvas.width, canvas.height, bg, fg, floodTol, sep);
  ctx.putImageData(image, 0, 0);

  const box = opaqueBounds(image.data, canvas.width, canvas.height);
  const cutoutSrc = compositePaper(canvas, box);

  let quality: MatteQuality = "clean";
  let reason = "Kept your real pixels — same fabric, same color — on paper.";
  if (frac > 0.28 || sep < 18) {
    quality = "busy";
    reason =
      "Floated on paper from this shot. A cream sheet and window light will cut cleaner.";
  } else if (frac > 0.12) {
    quality = "ok";
    reason = "Floated on paper. Soft edge — a plainer surface will be tighter.";
  }
  quality = qualityAfterGate(quality, assessComposite(cutoutSrc, canvas, box));
  return { cutoutSrc, quality, reason, kind: "phone" };
}

async function trySegment(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): Promise<Uint8Array | null> {
  try {
    const hit = await segmentPhoto(data, w, h);
    return hit?.mask ?? null;
  } catch {
    return null;
  }
}

/** Decode the composited paper frame and run the internal gate. A decode miss is needs-cleanup. */
function assessComposite(
  cutoutSrc: string,
  src: HTMLCanvasElement,
  box: { minX: number; minY: number; maxX: number; maxY: number } | null,
) {
  try {
    const out = document.createElement("canvas");
    out.width = OUT_W;
    out.height = OUT_H;
    const ctx = out.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { verdict: "needs-cleanup" as const, reasons: ["no-canvas"] };
    ctx.fillStyle = `rgb(${PAPER.r}, ${PAPER.g}, ${PAPER.b})`;
    ctx.fillRect(0, 0, OUT_W, OUT_H);
    const innerW = OUT_W * (1 - PAD * 2);
    const innerH = OUT_H * (1 - PAD * 2);
    let sx = 0;
    let sy = 0;
    let sw = src.width;
    let sh = src.height;
    if (box) {
      sx = box.minX;
      sy = box.minY;
      sw = box.maxX - box.minX + 1;
      sh = box.maxY - box.minY + 1;
    }
    const scale = Math.min(innerW / sw, innerH / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(src, sx, sy, sw, sh, (OUT_W - dw) / 2, (OUT_H - dh) / 2, dw, dh);
    const image = ctx.getImageData(0, 0, OUT_W, OUT_H);
    void cutoutSrc;
    return assessCutout(image.data, OUT_W, OUT_H);
  } catch {
    return { verdict: "needs-cleanup" as const, reasons: ["unreadable"] };
  }
}

export function preflightHints(file: File): string[] {
  const hints: string[] = [];
  if (file.size > 12 * 1024 * 1024) hints.push("Very large file — processing may be slow.");
  return hints;
}
