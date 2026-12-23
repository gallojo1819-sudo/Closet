/**
 * Browser drift guard for the tailor preview. Face, overall colour, or aspect
 * change hides the preview. A photo the browser cannot decode is treated as drifted.
 */
import { faceDrifted, histogramsDrift } from "../tryon/guards.ts";

export type PreviewFrame = {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
};

export type PreviewGuardDeps = {
  faceDrifted?: (before: string, after: string) => Promise<boolean>;
  decode?: (url: string) => Promise<PreviewFrame | null>;
};

const FRAME_W = 48;
const FRAME_H = 60;

async function decodeFrame(url: string): Promise<PreviewFrame | null> {
  if (typeof document === "undefined") return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image"));
      el.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width < 1 || height < 1) return null;
    const canvas = document.createElement("canvas");
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, FRAME_W, FRAME_H);
    return { width, height, pixels: ctx.getImageData(0, 0, FRAME_W, FRAME_H).data };
  } catch {
    return null;
  }
}

function aspectDrifted(before: PreviewFrame, after: PreviewFrame): boolean {
  if (before.width < 1 || before.height < 1 || after.width < 1 || after.height < 1) return true;
  return Math.abs(after.width / after.height / (before.width / before.height) - 1) > 0.1;
}

/** True when the preview should be hidden. */
export async function previewDrifted(before: string, after: string, deps?: PreviewGuardDeps): Promise<boolean> {
  const decode = deps?.decode ?? decodeFrame;
  const face = deps?.faceDrifted ?? faceDrifted;
  const ref = await decode(before);
  const out = await decode(after);
  if (!ref || !out) return true;
  if (aspectDrifted(ref, out)) return true;
  if (histogramsDrift(ref.pixels, out.pixels)) return true;
  try {
    if (await face(before, after)) return true;
  } catch {
    return true;
  }
  return false;
}
