import { HEIC_ERROR, isHeicFile } from "../camera.ts";
import { blobToDataUrl } from "../images.ts";
import type { TryOnEncodeSpec } from "./model.ts";
import {
  prepareTryOnPhoto,
  type PreparedTryOnPhoto,
  type Rgba,
} from "./photo-check.ts";

export type AcceptTryOn =
  | { ok: true; blob: Blob }
  | { ok: false; fix: string };

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("image"));
    el.src = url;
  });
}

export async function measureBlob(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    return { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One encode from the decoded bitmap. PNG has no quality argument. */
export async function canvasEncode(blob: Blob, spec: TryOnEncodeSpec): Promise<string> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = spec.width;
    canvas.height = spec.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(img, 0, 0, spec.width, spec.height);
    if (spec.mime === "image/jpeg") return canvas.toDataURL("image/jpeg", spec.quality ?? 0.92);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** True when the still has a transparent pixel. Opaque photos stay JPEG. */
export async function blobHasAlpha(blob: Blob): Promise<boolean> {
  try {
    const rgba = await fileToRgba(blob);
    const pixels = rgba.data.length / 4;
    const step = Math.max(1, Math.floor(pixels / 4000));
    for (let p = 0; p < pixels; p += step) {
      if (rgba.data[p * 4 + 3]! < 250) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function fileToRgba(file: Blob): Promise<Rgba> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    return { data, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function rgbaFromCanvas(canvas: HTMLCanvasElement): Rgba | null {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width < 1 || canvas.height < 1) return null;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return { data, width: canvas.width, height: canvas.height };
}

export async function rgbaToJpegBlob(prepared: PreparedTryOnPhoto): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = prepared.width;
  canvas.height = prepared.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const copy = new Uint8ClampedArray(prepared.data);
  ctx.putImageData(new ImageData(copy, prepared.width, prepared.height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), "image/jpeg", prepared.quality);
  });
  if (!blob) throw new Error("blob");
  return blob;
}

export async function acceptTryOnRgba(image: Rgba): Promise<AcceptTryOn> {
  const prepared = prepareTryOnPhoto(image);
  if (!prepared.ok) return prepared;
  const blob = await rgbaToJpegBlob(prepared);
  return { ok: true, blob };
}

export async function acceptTryOnFile(file: File): Promise<AcceptTryOn> {
  try {
    return await acceptTryOnRgba(await fileToRgba(file));
  } catch {
    return { ok: false, fix: isHeicFile(file) ? HEIC_ERROR : "Couldn't read that photo." };
  }
}

export { blobToDataUrl };
