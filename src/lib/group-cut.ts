import { maskedCrop } from "./group-mask.ts";
import { NO_GARMENT_REASON, matteToPaper } from "./matte.ts";
import type { CropBox } from "./scan.ts";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("crop"));
    img.src = src;
  });
}

/**
 * Local crop of one laid-out piece. Neighbour boxes are painted the bedspread
 * colour, then the matte runs. No model call.
 */
export async function cutGroupPiece(
  photo: string,
  index: number,
  boxes: CropBox[],
): Promise<{ cutout: string; original: string } | null> {
  const img = await loadImage(photo);
  const max = 1100;
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(2, Math.round(img.naturalWidth * scale));
  const height = Math.max(2, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  const frame = ctx.getImageData(0, 0, width, height);
  const cropped = maskedCrop(frame.data, width, height, index, boxes);
  const out = document.createElement("canvas");
  out.width = cropped.width;
  out.height = cropped.height;
  const octx = out.getContext("2d");
  if (!octx) return null;
  const pixels = new Uint8ClampedArray(cropped.width * cropped.height * 4);
  pixels.set(cropped.data);
  octx.putImageData(new ImageData(pixels, cropped.width, cropped.height), 0, 0);
  const original = out.toDataURL("image/jpeg", 0.9);
  const matte = await matteToPaper(original);
  if (matte.kind === "page" || matte.reason === NO_GARMENT_REASON) return null;
  return { original, cutout: matte.cutoutSrc };
}
