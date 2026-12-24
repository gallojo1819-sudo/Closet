import { useCallback, useEffect, useRef, useState } from "react";
import type { Category } from "./types.ts";
import { DISPLAY_JPEG_QUALITY, DISPLAY_WEBP_QUALITY } from "./uniform-frame.ts";
import { displayFrameSize, fittedInputSize, renderUniform, uniformScale } from "./uniform-photo.ts";
import { readUniform, writeUniform } from "./uniform-cache.ts";

const cache = new Map<string, string>();
const order: string[] = [];
const MAX = 240;
const IN_FLIGHT = 2;

function remember(key: string, url: string): void {
  if (cache.has(key)) {
    const at = order.indexOf(key);
    if (at >= 0) order.splice(at, 1);
  }
  cache.set(key, url);
  order.push(key);
  while (order.length > MAX) {
    const old = order.shift();
    if (!old) break;
    const prev = cache.get(old);
    cache.delete(old);
    if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
  }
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

let webpKnown: boolean | null = null;

function canEncodeWebp(): boolean {
  if (webpKnown !== null) return webpKnown;
  if (typeof document === "undefined") return (webpKnown = false);
  try {
    const probe = document.createElement("canvas");
    probe.width = 1;
    probe.height = 1;
    webpKnown = probe.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    webpKnown = false;
  }
  return webpKnown;
}

/** One encode of the display frame. WebP at 0.9, otherwise JPEG at 0.92. */
export function encodeDisplayUrl(canvas: HTMLCanvasElement): string {
  if (canEncodeWebp()) return canvas.toDataURL("image/webp", DISPLAY_WEBP_QUALITY);
  return canvas.toDataURL("image/jpeg", DISPLAY_JPEG_QUALITY);
}

export type DisplayFrame = { cssW: number; cssH: number; dpr: number; separate?: boolean };

/** The display render as a data URL. Falls back to the original if the canvas cannot read it. */
export async function renderUniformSrc(src: string, category: Category, frame?: DisplayFrame): Promise<string> {
  const img = await loadImage(src);
  const cssW = frame && frame.cssW >= 2 ? frame.cssW : 560;
  const cssH = frame && frame.cssH >= 2 ? frame.cssH : 700;
  const requested = displayFrameSize(cssW, cssH, frame?.dpr ?? 1, img.naturalWidth, img.naturalHeight);
  const fitted = fittedInputSize(img.naturalWidth, img.naturalHeight, Math.max(requested.width, requested.height));
  const canvas = document.createElement("canvas");
  canvas.width = fitted.width;
  canvas.height = fitted.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0, fitted.width, fitted.height);
  const image = ctx.getImageData(0, 0, fitted.width, fitted.height);
  const sized = displayFrameSize(cssW, cssH, frame?.dpr ?? 1, fitted.width, fitted.height);
  const out = renderUniform(image.data, fitted.width, fitted.height, uniformScale(category), sized.width, sized.height, {
    separate: frame?.separate,
  });
  const framed = document.createElement("canvas");
  framed.width = out.width;
  framed.height = out.height;
  const outCtx = framed.getContext("2d");
  if (!outCtx) return src;
  const pixels = new ImageData(out.width, out.height);
  pixels.data.set(out.pixels);
  outCtx.putImageData(pixels, 0, 0);
  return encodeDisplayUrl(framed);
}

/** Stable id. A `blob:` URL is session-only and is not a cache key. */
export function uniformCacheKey(stable: string): string {
  return `uniform:v1:${stable}`;
}

/**
 * Bump when the pixels change and the frame size does not. The `uniform:v1:`
 * prefix stays, so a new revision misses the previous bitmap.
 */
export const RENDER_REV = 3;

export function uniformFrameKey(
  stable: string,
  reqW: number,
  reqH: number,
  separate: boolean,
  rev = RENDER_REV,
): string {
  return `${uniformCacheKey(stable)}:${reqW}x${reqH}:r${rev}${separate ? ":sep" : ""}`;
}

/** Full plate for the detail page, or a thumb at least this wide. A smaller chip stays on :t. */
export const PLATE_MIN_CSS = 120;

export function wantsFullPlate(opts: {
  show: boolean;
  thumb: boolean;
  eager: boolean;
  near: boolean;
  separate: boolean;
  cssWidth: number;
}): boolean {
  if (!opts.show) return false;
  if (!opts.thumb) return true;
  // Width 0 has not been measured yet, so it counts as under the minimum.
  // Eager does not override this for a thumb that is not the grid or detail lift.
  if (!opts.separate && opts.cssWidth < PLATE_MIN_CSS) return false;
  if (opts.eager) return true;
  return opts.near && (opts.separate || opts.cssWidth >= PLATE_MIN_CSS);
}

/** The image box, with padding taken off the client size. */
export function contentBoxSize(
  clientWidth: number,
  clientHeight: number,
  paddingLeft: number,
  paddingRight: number,
  paddingTop: number,
  paddingBottom: number,
): { width: number; height: number } {
  return {
    width: Math.max(0, Math.round(clientWidth - paddingLeft - paddingRight)),
    height: Math.max(0, Math.round(clientHeight - paddingTop - paddingBottom)),
  };
}

function shortHash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/**
 * Phone thumbs keep one storage key, so the render key also carries the category,
 * this photo's own cover hash, and a hash of the cut-out. A replaced or
 * re-categorized photo misses the old JPEG. The hash is per photo, not a counter.
 */
export function uniformPlateKey(id: string, category: string, cutoutSrc: string, coverHash = ""): string {
  return `${id}:${category}:${coverHash}:${shortHash(cutoutSrc)}`;
}

let photoSeq = 0;

export const PHOTO_JOB_TIMEOUT_MS = 15_000;

export type PhotoPort = {
  addEventListener(type: "message" | "error", fn: (event: MessageEvent<{ id: number; ok: boolean; blob?: Blob }>) => void): void;
  removeEventListener(type: "message" | "error", fn: (event: MessageEvent<{ id: number; ok: boolean; blob?: Blob }>) => void): void;
  postMessage(data: unknown): void;
};

/** Resolves the worker blob, or null if the worker dies, refuses, or goes quiet. */
export function awaitPhotoReply(
  port: PhotoPort,
  src: string,
  category: Category,
  timeoutMs = PHOTO_JOB_TIMEOUT_MS,
  frame?: DisplayFrame,
): Promise<Blob | null> {
  const id = ++photoSeq;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      port.removeEventListener("message", onMsg);
      port.removeEventListener("error", onErr);
      resolve(blob);
    };
    const onMsg = (event: MessageEvent<{ id: number; ok: boolean; blob?: Blob }>) => {
      if (event.data?.id !== id) return;
      finish(event.data.ok && event.data.blob ? event.data.blob : null);
    };
    const onErr = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    port.addEventListener("message", onMsg);
    port.addEventListener("error", onErr);
    try {
      port.postMessage({
        id,
        src,
        category,
        cssW: frame?.cssW,
        cssH: frame?.cssH,
        dpr: frame?.dpr,
        separate: frame?.separate,
      });
    } catch {
      finish(null);
    }
  });
}

type Job = {
  key: string;
  src: string;
  category: Category;
  eager: boolean;
  frame: DisplayFrame;
  resolve: (url: string) => void;
};

const queue: Job[] = [];
let inflight = 0;
let photoWorker: Worker | null | undefined;

function supportsOffscreen(): boolean {
  return typeof OffscreenCanvas === "function" && typeof createImageBitmap === "function" && typeof Worker === "function" && typeof window !== "undefined";
}

function worker(): Worker | null {
  if (photoWorker !== undefined) return photoWorker;
  if (!supportsOffscreen()) return (photoWorker = null);
  try {
    photoWorker = new Worker(new URL("./uniform-photo.worker.ts", import.meta.url), { type: "module" });
    photoWorker.addEventListener("error", () => {
      photoWorker = null;
    });
  } catch {
    photoWorker = null;
  }
  return photoWorker;
}

function askWorker(src: string, category: Category, frame: DisplayFrame): Promise<Blob | null> {
  const w = worker();
  if (!w) return Promise.resolve(null);
  return awaitPhotoReply(w, src, category, PHOTO_JOB_TIMEOUT_MS, frame);
}

function idleRender(src: string, category: Category, frame: DisplayFrame): Promise<string> {
  return new Promise((resolve) => {
    const go = () => {
      void renderUniformSrc(src, category, frame).then(resolve, () => resolve(src));
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => go());
    else setTimeout(go, 0);
  });
}

function pump(): void {
  while (inflight < IN_FLIGHT && queue.length) {
    queue.sort((a, b) => Number(b.eager) - Number(a.eager));
    const job = queue.shift();
    if (!job) break;
    inflight += 1;
    void run(job).finally(() => {
      inflight -= 1;
      pump();
    });
  }
}

async function run(job: Job): Promise<void> {
  try {
    const blob = await askWorker(job.src, job.category, job.frame);
    if (blob) {
      const url = URL.createObjectURL(blob);
      if (job.key.startsWith("uniform:v1:")) {
        remember(job.key, url);
        void writeUniform(job.key, blob);
      }
      job.resolve(url);
      return;
    }
    const dataUrl = await idleRender(job.src, job.category, job.frame);
    remember(job.key, dataUrl);
    job.resolve(dataUrl);
  } catch {
    job.resolve(job.src);
  }
}

const pending = new Map<string, Promise<string>>();

function enqueue(job: Omit<Job, "resolve">): Promise<string> {
  const hit = pending.get(job.key);
  if (hit) return hit;
  const promise = new Promise<string>((resolve) => {
    queue.push({ ...job, resolve });
    pump();
  });
  pending.set(job.key, promise);
  void promise.finally(() => pending.delete(job.key));
  return promise;
}

/**
 * True once the node is within 240px of the viewport, or immediately when `eager`.
 * The same margin the thumb loader uses.
 */
export function useNearViewport(eager: boolean): { near: boolean; ref: (el: HTMLElement | null) => void } {
  const [seen, setSeen] = useState(false);
  const obs = useRef<IntersectionObserver | null>(null);
  const ref = useCallback(
    (el: HTMLElement | null) => {
      obs.current?.disconnect();
      obs.current = null;
      if (!el || eager) return;
      if (typeof IntersectionObserver === "undefined") {
        setSeen(true);
        return;
      }
      const io = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) setSeen(true);
        },
        { rootMargin: "240px", threshold: 0.01 },
      );
      io.observe(el);
      obs.current = io;
    },
    [eager],
  );
  useEffect(() => () => obs.current?.disconnect(), []);
  return { near: eager || seen, ref };
}

/** CSS box of the node, in CSS pixels. Zero until it has been laid out. */
export function useElementBox(): { width: number; height: number; ref: (el: HTMLElement | null) => void } {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const ref = useCallback((node: HTMLElement | null) => {
    setEl(node);
  }, []);
  useEffect(() => {
    if (!el) return;
    const read = () => {
      const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
      const pad = (value: string | undefined) => {
        const n = Number.parseFloat(value ?? "");
        return Number.isFinite(n) ? n : 0;
      };
      const next = contentBoxSize(
        el.clientWidth,
        el.clientHeight,
        pad(style?.paddingLeft),
        pad(style?.paddingRight),
        pad(style?.paddingTop),
        pad(style?.paddingBottom),
      );
      setBox((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return { width: box.width, height: box.height, ref };
}

/**
 * The piece photo on paper, cropped and scaled to the CSS box times DPR
 * (capped at 3, never past the source). Empty until the render lands.
 * Visible and eager tiles go first. The blob is kept in closet-uniform-cache.
 * Nothing is written to the closet.
 */
export function useUniformPhoto(
  src: string,
  category: Category,
  opts?: { eager?: boolean; near?: boolean; cacheKey?: string; cssWidth?: number; cssHeight?: number; separate?: boolean },
): string {
  const eager = opts?.eager ?? false;
  const near = opts?.near ?? true;
  const cssW = opts?.cssWidth ?? 0;
  const cssH = opts?.cssHeight ?? 0;
  const separate = opts?.separate ?? false;
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const stable = opts?.cacheKey && !opts.cacheKey.includes("blob:") ? opts.cacheKey : `${category}:${src}`;
  const sized = cssW >= 2 && cssH >= 2;
  const ratio = Math.min(3, Math.max(1, dpr));
  const reqW = sized ? Math.round(cssW * ratio) : 0;
  const reqH = sized ? Math.round(cssH * ratio) : 0;
  const key =
    src && sized && !stable.includes("blob:")
      ? uniformFrameKey(stable, reqW, reqH, separate)
      : "";
  const [url, setUrl] = useState(() => (key ? cache.get(key) ?? "" : ""));
  useEffect(() => {
    if (!src || !sized) {
      setUrl("");
      return;
    }
    const k = key;
    const hit = k ? cache.get(k) : undefined;
    if (hit) {
      setUrl(hit);
      return;
    }
    if (!eager && !near) return;
    const frame: DisplayFrame = { cssW, cssH, dpr: ratio, separate };
    let dead = false;
    void (async () => {
      const stored = k ? await readUniform(k) : null;
      if (dead) return;
      if (stored && k) {
        const objectUrl = URL.createObjectURL(stored);
        remember(k, objectUrl);
        setUrl(objectUrl);
        return;
      }
      const out = await enqueue({ key: k || `${category}:${src}`, src, category, eager, frame });
      if (!dead) setUrl(out);
    })();
    return () => {
      dead = true;
    };
  }, [src, category, eager, near, key, sized, cssW, cssH, ratio, separate]);
  return url;
}
