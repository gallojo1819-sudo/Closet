import { useCallback, useEffect, useRef, useState } from "react";
import type { Category } from "./types.ts";
import { renderUniform, uniformScale } from "./uniform-photo.ts";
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

/** The display render as a data URL. Falls back to the original if the canvas cannot read it. */
export async function renderUniformSrc(src: string, category: Category): Promise<string> {
  const img = await loadImage(src);
  const max = 720;
  const fit = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(2, Math.round(img.naturalWidth * fit));
  const h = Math.max(2, Math.round(img.naturalHeight * fit));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  const out = renderUniform(image.data, w, h, uniformScale(category));
  const framed = document.createElement("canvas");
  framed.width = out.width;
  framed.height = out.height;
  const outCtx = framed.getContext("2d");
  if (!outCtx) return src;
  const frame = new ImageData(out.width, out.height);
  frame.data.set(out.pixels);
  outCtx.putImageData(frame, 0, 0);
  return framed.toDataURL("image/jpeg", 0.9);
}

/** Stable id. A `blob:` URL is session-only and is not a cache key. */
export function uniformCacheKey(stable: string): string {
  return `uniform:v1:${stable}`;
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
export function awaitPhotoReply(port: PhotoPort, src: string, category: Category, timeoutMs = PHOTO_JOB_TIMEOUT_MS): Promise<Blob | null> {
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
      port.postMessage({ id, src, category });
    } catch {
      finish(null);
    }
  });
}

type Job = { key: string; src: string; category: Category; eager: boolean; resolve: (url: string) => void };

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

function askWorker(src: string, category: Category): Promise<Blob | null> {
  const w = worker();
  if (!w) return Promise.resolve(null);
  return awaitPhotoReply(w, src, category);
}

function idleRender(src: string, category: Category): Promise<string> {
  return new Promise((resolve) => {
    const go = () => {
      void renderUniformSrc(src, category).then(resolve, () => resolve(src));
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
    const blob = await askWorker(job.src, job.category);
    if (blob) {
      const url = URL.createObjectURL(blob);
      if (job.key.startsWith("uniform:v1:")) {
        remember(job.key, url);
        void writeUniform(job.key, blob);
      }
      job.resolve(url);
      return;
    }
    const dataUrl = await idleRender(job.src, job.category);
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

/**
 * The piece photo on paper, cropped and scaled. Empty until the render lands.
 * Visible and eager tiles go first. The blob is kept in closet-uniform-cache.
 * Nothing is written to the closet.
 */
export function useUniformPhoto(src: string, category: Category, opts?: { eager?: boolean; near?: boolean; cacheKey?: string }): string {
  const eager = opts?.eager ?? false;
  const near = opts?.near ?? true;
  const stable = opts?.cacheKey && !opts.cacheKey.includes("blob:") ? opts.cacheKey : `${category}:${src}`;
  const key = src && !stable.includes("blob:") ? uniformCacheKey(stable) : "";
  const [url, setUrl] = useState(() => (key ? cache.get(key) ?? "" : ""));
  useEffect(() => {
    if (!src) {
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
      const out = await enqueue({ key: k || `${category}:${src}`, src, category, eager });
      if (!dead) setUrl(out);
    })();
    return () => {
      dead = true;
    };
  }, [src, category, eager, near, key]);
  return url;
}
