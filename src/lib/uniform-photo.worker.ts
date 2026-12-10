/**
 * Catalog render off the main thread. The pixel work is `frameUniform`
 * (`renderUniform` unchanged). The blob is JPEG at the same quality the
 * main-thread canvas used.
 */
import { frameUniform } from "./uniform-frame.ts";
import type { Category } from "./types.ts";

type Job = { id: number; src: string; category: Category };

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

async function render(job: Job): Promise<Blob> {
  const res = await fetch(job.src);
  if (!res.ok) throw new Error("Could not read that photo");
  const bitmap = await createImageBitmap(await res.blob());
  const max = 720;
  const fit = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(2, Math.round(bitmap.width * fit));
  const h = Math.max(2, Math.round(bitmap.height * fit));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No canvas");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const image = ctx.getImageData(0, 0, w, h);
  const out = frameUniform(image.data, w, h, job.category);
  const framed = new OffscreenCanvas(out.width, out.height);
  const outCtx = framed.getContext("2d");
  if (!outCtx) throw new Error("No canvas");
  const frame = new ImageData(out.width, out.height);
  frame.data.set(out.pixels);
  outCtx.putImageData(frame, 0, 0);
  return framed.convertToBlob({ type: "image/jpeg", quality: 0.9 });
}
