/**
 * Catalog render off the main thread. The pixel work is `frameUniform`
 * (`renderUniform` unchanged). The blob is encoded once: WebP at 0.9 where
 * the browser can, otherwise JPEG at 0.92.
 */
import { DISPLAY_JPEG_QUALITY, DISPLAY_WEBP_QUALITY, frameUniform } from "./uniform-frame.ts";
import { displayFrameSize, fittedInputSize } from "./uniform-photo.ts";
import type { Category } from "./types.ts";

type Job = {
  id: number;
  src: string;
  category: Category;
  cssW?: number;
  cssH?: number;
  dpr?: number;
  separate?: boolean;
};

const scope = globalThis as unknown as {
  addEventListener(type: "message", fn: (event: MessageEvent<Job>) => void): void;
  postMessage(data: unknown): void;
};

scope.addEventListener("message", (event) => {
  const job = event.data;
  void render(job)
    .then((blob) => scope.postMessage({ id: job.id, ok: true, blob }))
    .catch((err: unknown) => scope.postMessage({ id: job.id, ok: false, error: err instanceof Error ? err.message : "photo" }));
});

async function encodeFrame(canvas: OffscreenCanvas): Promise<Blob> {
  try {
    const webp = await canvas.convertToBlob({ type: "image/webp", quality: DISPLAY_WEBP_QUALITY });
    if (webp && webp.size > 0 && webp.type === "image/webp") return webp;
  } catch {
    /* this browser encodes jpeg */
  }
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: DISPLAY_JPEG_QUALITY });
  if (!jpeg) throw new Error("encode");
  return jpeg;
}

async function render(job: Job): Promise<Blob> {
  const res = await fetch(job.src);
  if (!res.ok) throw new Error("Could not read that photo");
  const bitmap = await createImageBitmap(await res.blob());
  const cssW = job.cssW && job.cssW >= 2 ? job.cssW : 560;
  const cssH = job.cssH && job.cssH >= 2 ? job.cssH : 700;
  const requested = displayFrameSize(cssW, cssH, job.dpr ?? 1, bitmap.width, bitmap.height);
  const fitted = fittedInputSize(bitmap.width, bitmap.height, Math.max(requested.width, requested.height));
  const canvas = new OffscreenCanvas(fitted.width, fitted.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No canvas");
  ctx.drawImage(bitmap, 0, 0, fitted.width, fitted.height);
  bitmap.close();
  const image = ctx.getImageData(0, 0, fitted.width, fitted.height);
  const frame = displayFrameSize(cssW, cssH, job.dpr ?? 1, fitted.width, fitted.height);
  const out = frameUniform(image.data, fitted.width, fitted.height, job.category, {
    width: frame.width,
    height: frame.height,
    separate: job.separate,
  });
  const framed = new OffscreenCanvas(out.width, out.height);
  const outCtx = framed.getContext("2d");
  if (!outCtx) throw new Error("No canvas");
  const pixels = new ImageData(out.width, out.height);
  pixels.data.set(out.pixels);
  outCtx.putImageData(pixels, 0, 0);
  return encodeFrame(framed);
}
