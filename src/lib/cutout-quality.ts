/**
 * Internal cut-out quality gate. Verdict and reasons stay in this module's
 * callers: they are never rendered, never scored, and never shown as a grade.
 *
 * A leftover background is any non-paper ring around the piece, or a canvas
 * border that is not the studio paper. `matteToPaper` consults this before it
 * may stamp a result clean.
 */

export const STUDIO_PAPER = { r: 244, g: 239, b: 230 } as const;
export const ALPHA_TRIM = 24;

export type CutoutVerdict = "ok" | "needs-cleanup";

export type CutoutAssessment = {
  verdict: CutoutVerdict;
  reasons: string[];
};

function dist(r: number, g: number, b: number, cr: number, cg: number, cb: number): number {
  return Math.max(Math.abs(r - cr), Math.abs(g - cg), Math.abs(b - cb));
}

function isPaper(r: number, g: number, b: number, a: number): boolean {
  if (a < ALPHA_TRIM) return true;
  return dist(r, g, b, STUDIO_PAPER.r, STUDIO_PAPER.g, STUDIO_PAPER.b) <= 14;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

/**
 * Assess a 4:5 studio frame already composited on paper. `ok` means the
 * leftover background is gone. `needs-cleanup` means a leftover ground is
 * still visible, so the caller must not stamp the result clean.
 */
export function assessCutout(
  pixels: Uint8ClampedArray,
  w: number,
  h: number,
): CutoutAssessment {
  const reasons: string[] = [];
  if (w < 4 || h < 4 || pixels.length < w * h * 4) {
    return { verdict: "needs-cleanup", reasons: ["empty-frame"] };
  }

  let border = 0;
  let borderOff = 0;
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && y >= band && x < w - band && y < h - band) continue;
      const i = (y * w + x) * 4;
      border++;
      if (!isPaper(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!)) borderOff++;
    }
  }
  if (border && borderOff / border > 0.08) reasons.push("border-not-paper");

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let ink = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (isPaper(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!)) continue;
      ink++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (ink < w * h * 0.015 || maxX <= minX || maxY <= minY) {
    reasons.push("empty-piece");
    return { verdict: "needs-cleanup", reasons };
  }

  const ringR: number[] = [];
  const ringG: number[] = [];
  const ringB: number[] = [];
  const coreR: number[] = [];
  const coreG: number[] = [];
  const coreB: number[] = [];
  const cx0 = minX + Math.round((maxX - minX) * 0.35);
  const cx1 = minX + Math.round((maxX - minX) * 0.65);
  const cy0 = minY + Math.round((maxY - minY) * 0.35);
  const cy1 = minY + Math.round((maxY - minY) * 0.65);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const i = (y * w + x) * 4;
      const r = pixels[i]!;
      const g = pixels[i + 1]!;
      const b = pixels[i + 2]!;
      const a = pixels[i + 3]!;
      const onRing = x <= minX + 1 || x >= maxX - 1 || y <= minY + 1 || y >= maxY - 1;
      if (onRing && !isPaper(r, g, b, a)) {
        ringR.push(r);
        ringG.push(g);
        ringB.push(b);
      }
      if (x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1 && !isPaper(r, g, b, a)) {
        coreR.push(r);
        coreG.push(g);
        coreB.push(b);
      }
    }
  }
  if (ringR.length >= 8 && coreR.length >= 8) {
    const ring = { r: median(ringR), g: median(ringG), b: median(ringB) };
    const core = { r: median(coreR), g: median(coreG), b: median(coreB) };
    const ringPaper = dist(ring.r, ring.g, ring.b, STUDIO_PAPER.r, STUDIO_PAPER.g, STUDIO_PAPER.b) <= 18;
    const sep = dist(ring.r, ring.g, ring.b, core.r, core.g, core.b);
    if (!ringPaper && sep >= 28) reasons.push("leftover-ground");
  }

  if (reasons.length) return { verdict: "needs-cleanup", reasons };
  return { verdict: "ok", reasons };
}

/** A proposed clean stamp is refused when the gate still sees leftover ground. */
export function qualityAfterGate<T extends "clean" | "ok" | "busy">(
  proposed: T,
  assessment: CutoutAssessment,
): T | "busy" {
  if (assessment.verdict === "needs-cleanup" && proposed === "clean") return "busy";
  return proposed;
}
