/**
 * On-device U-2-Netp cutout. The model and WASM live same-origin under
 * `/models/u2netp/`. The worker is created on the first upload, never at
 * route load. A miss, timeout, or degenerate mask returns null so the
 * flood cutout can run unchanged.
 */

export const PHONE_SEGMENT_MS = 8000;
export const DESKTOP_SEGMENT_MS = 20000;
export const MASK_MIN = 0.02;
export const MASK_MAX = 0.97;
export const MASK_ON = 128;

export type SegmentResult = {
  mask: Uint8Array;
  width: number;
  height: number;
  loadMs: number;
  inferMs: number;
};

export function maskCoverage(mask: Uint8Array, on = MASK_ON): number {
  if (!mask.length) return 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]! >= on) n++;
  return n / mask.length;
}

export function maskIsUsable(mask: Uint8Array): boolean {
  const cover = maskCoverage(mask);
  return cover >= MASK_MIN && cover <= MASK_MAX;
}

export function segmentTimeoutMs(width = typeof window === "undefined" ? 1024 : window.innerWidth): number {
  return width <= 430 ? PHONE_SEGMENT_MS : DESKTOP_SEGMENT_MS;
}

type Reply = {
  id: number;
  ok: boolean;
  mask?: Uint8Array;
  width?: number;
  height?: number;
  loadMs?: number;
  inferMs?: number;
};

let worker: Worker | null | undefined;
let seq = 0;

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  if (typeof Worker !== "function" || typeof window === "undefined") return (worker = null);
  try {
    worker = new Worker(new URL("./segment.worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("error", () => {
      worker = undefined;
    });
  } catch {
    worker = null;
  }
  return worker;
}

/** Ask the worker for a mask. Null means the caller should flood. */
export function segmentPhoto(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  timeoutMs = segmentTimeoutMs(),
): Promise<SegmentResult | null> {
  const port = getWorker();
  if (!port || width < 2 || height < 2) return Promise.resolve(null);
  const id = ++seq;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: SegmentResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      port.removeEventListener("message", onMsg);
      port.removeEventListener("error", onErr);
      resolve(value);
    };
    const onMsg = (event: MessageEvent<Reply>) => {
      if (event.data?.id !== id) return;
      const mask = event.data.mask;
      if (!event.data.ok || !mask || !maskIsUsable(mask)) {
        finish(null);
        return;
      }
      finish({
        mask,
        width: event.data.width ?? width,
        height: event.data.height ?? height,
        loadMs: event.data.loadMs ?? 0,
        inferMs: event.data.inferMs ?? 0,
      });
    };
    const onErr = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    port.addEventListener("message", onMsg);
    port.addEventListener("error", onErr);
    try {
      const copy = new Uint8ClampedArray(pixels);
      port.postMessage({ id, width, height, pixels: copy }, [copy.buffer]);
    } catch {
      finish(null);
    }
  });
}

/** Test hook: drop the worker so the next call starts clean. */
export function resetSegmentWorker(): void {
  if (worker) worker.terminate();
  worker = undefined;
}
