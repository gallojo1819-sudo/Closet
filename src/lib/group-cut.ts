import { HEIC_ERROR, jpegOrientedSize } from "./ingest.ts";
import { dataUrlToBlob } from "./images.ts";
import { GROUP_PAD, maskOnCrop, readBedspread, type BedspreadSample } from "./group-mask.ts";
import type { GroupItem } from "./group-scan.ts";
import { NO_GARMENT_REASON, matteToPaper } from "./matte.ts";
import { padBox, type CropBox } from "./scan.ts";

export type { BedspreadSample };

/** Long edge of one piece's crop. The full frame is never read as pixels. */
export const GROUP_CROP_CAP = 1600;

/** The copy the model sees. Cuts use the original bitmap, not this. */
export const GROUP_MODEL_EDGE = 1024;

/** Bedspread colour is sampled from a copy about this long, not the sensor frame. */
export const GROUP_SAMPLE_EDGE = 160;

export const GROUP_ORIGINAL_Q = 0.92;

export type GroupCut = { original: string; cutout: string; failed: boolean } | null;

export type CropDraw = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
  long: number;
};

/**
 * Where one padded box lands on the source, and the canvas it is drawn into.
 * The long edge is the source crop, or 1600 when the crop is larger.
 */
export function groupCropRect(frameW: number, frameH: number, box: CropBox, cap = GROUP_CROP_CAP): CropDraw {
  const padded = padBox(box, GROUP_PAD);
  const sx = Math.max(0, Math.min(frameW - 1, Math.floor(padded.x * frameW)));
  const sy = Math.max(0, Math.min(frameH - 1, Math.floor(padded.y * frameH)));
  const sw = Math.max(1, Math.min(frameW - sx, Math.ceil(padded.w * frameW)));
  const sh = Math.max(1, Math.min(frameH - sy, Math.ceil(padded.h * frameH)));
  const sourceLong = Math.max(sw, sh);
  const scale = Math.min(1, cap / sourceLong);
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  return { sx, sy, sw, sh, dw, dh, long: Math.max(dw, dh) };
}

/**
 * Upright full-resolution bitmap. EXIF is read with the same header helper the
 * single-piece shrink uses, and the bitmap is not resized down.
 */
export async function decodeGroupBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    if (typeof createImageBitmap !== "function") throw new Error("bitmap");
    const header = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
    const oriented = jpegOrientedSize(header);
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    if (oriented && bitmap.width < 1) throw new Error(HEIC_ERROR);
    return bitmap;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/Couldn't read that photo/i.test(msg)) throw e;
    throw new Error(HEIC_ERROR);
  }
}

/** JPEG for the model only. The cuts do not use this canvas. */
export async function modelImageFromBitmap(bitmap: ImageBitmap, edge = GROUP_MODEL_EDGE): Promise<string> {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height, 1));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** One small read of the frame. Later cuts reuse the colour. */
export function bedspreadFromBitmap(bitmap: ImageBitmap, boxes: CropBox[]): BedspreadSample {
  const scale = Math.min(1, GROUP_SAMPLE_EDGE / Math.max(bitmap.width, bitmap.height, 1));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { colour: { r: 210, g: 196, b: 170 }, patterned: false };
  ctx.drawImage(bitmap, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  return readBedspread(image.data, w, h, boxes);
}

/**
 * One piece. The plain crop is the stored original. The matte sees the masked
 * crop only. Image data is read from the crop canvas, never the whole frame.
 */
export async function cutGroupPiece(
  bitmap: ImageBitmap,
  index: number,
  items: GroupItem[],
  bedspread: BedspreadSample,
): Promise<GroupCut> {
  const item = items[index];
  if (!item) return { original: "", cutout: "", failed: true };
  const rect = groupCropRect(bitmap.width, bitmap.height, item.box);
  let original = "";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = rect.dw;
    canvas.height = rect.dh;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { original: "", cutout: "", failed: true };
    ctx.drawImage(bitmap, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, rect.dw, rect.dh);
    original = canvas.toDataURL("image/jpeg", GROUP_ORIGINAL_Q);
    const frame = ctx.getImageData(0, 0, rect.dw, rect.dh);
    const masked = maskOnCrop({
      data: frame.data,
      width: rect.dw,
      height: rect.dh,
      frameW: bitmap.width,
      frameH: bitmap.height,
      sx: rect.sx,
      sy: rect.sy,
      sw: rect.sw,
      sh: rect.sh,
      mine: item.box,
      others: items.filter((_, i) => i !== index).map((other) => other.box),
      overlaps: item.overlaps,
      bedspread,
    });
    const painted = ctx.createImageData(rect.dw, rect.dh);
    painted.data.set(masked);
    ctx.putImageData(painted, 0, 0);
    const matte = await matteToPaper(canvas.toDataURL("image/jpeg", GROUP_ORIGINAL_Q));
    if (matte.kind === "page" || matte.reason === NO_GARMENT_REASON) {
      return { original, cutout: "", failed: true };
    }
    return { original, cutout: matte.cutoutSrc, failed: false };
  } catch {
    return { original, cutout: "", failed: true };
  }
}

/**
 * The full-frame bitmap is already closed. Decode the stored plain crop and
 * matte that alone. No model call.
 */
export async function retryPlainCrop(original: string): Promise<GroupCut> {
  if (!original) return { original: "", cutout: "", failed: true };
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeGroupBitmap(dataUrlToBlob(original));
    const item: GroupItem = {
      box: { x: 0, y: 0, w: 1, h: 1 },
      name: "piece",
      category: "top",
      subtype: "",
      colors: [],
      material: "",
      fit: "regular",
      count: 1,
      overlaps: false,
      slot: "top",
    };
    const sample = bedspreadFromBitmap(bitmap, [item.box]);
    const cut = await cutGroupPiece(bitmap, 0, [item], sample);
    if (!cut || cut.failed) return { original, cutout: "", failed: true };
    return { original: cut.original || original, cutout: cut.cutout, failed: false };
  } catch {
    return { original, cutout: "", failed: true };
  } finally {
    bitmap?.close();
  }
}
