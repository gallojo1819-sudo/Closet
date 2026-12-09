import { useEffect, useState } from "react";
import type { Category } from "./types.ts";
import { renderUniform, uniformScale } from "./uniform-photo.ts";

const cache = new Map<string, string>();
const order: string[] = [];
const MAX = 240;

function remember(key: string, url: string): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, url);
  order.push(key);
  while (order.length > MAX) {
    const old = order.shift();
    if (old) cache.delete(old);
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

/**
 * The piece photo on paper, cropped and scaled. Empty until the render lands.
 * The same src is rendered once and kept in memory; nothing is written to the closet.
 */
export function useUniformPhoto(src: string, category: Category): string {
  const key = src ? `${category}:${src}` : "";
  const [url, setUrl] = useState(() => (key ? cache.get(key) ?? "" : ""));
  useEffect(() => {
    if (!src) {
      setUrl("");
      return;
    }
    const k = `${category}:${src}`;
    const hit = cache.get(k);
    if (hit) {
      setUrl(hit);
      return;
    }
    let dead = false;
    void renderUniformSrc(src, category)
      .then((out) => {
        if (dead) return;
        remember(k, out);
        setUrl(out);
      })
      .catch(() => {
        if (!dead) setUrl(src);
      });
    return () => {
      dead = true;
    };
  }, [src, category]);
  return url;
}
