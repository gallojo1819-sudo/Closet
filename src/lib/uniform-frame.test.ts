/**
 * The worker frames a photo with the same pixels as renderUniform.
 * Three shapes: a top, a bottom, a shoe.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { coverHashOf, noteBlobHash, resetBlobHashes } from "./plate.ts";
import { awaitPhotoReply, uniformPlateKey } from "./use-uniform-photo.ts";
import { DISPLAY_JPEG_QUALITY, DISPLAY_WEBP_QUALITY, frameUniform } from "./uniform-frame.ts";
import { displayFrameSize, fittedInputSize, renderUniform, uniformScale } from "./uniform-photo.ts";
import type { Category } from "./types.ts";

function photo(w: number, h: number, seed: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = ((x - w / 2) / (w * 0.32)) ** 2 + ((y - h / 2) / (h * 0.4)) ** 2 < 1;
      const n = (rnd() - 0.5) * 14;
      if (inside) {
        data[i] = 40 + n;
        data[i + 1] = 50 + n;
        data[i + 2] = 90 + n;
      } else {
        data[i] = 248;
        data[i + 1] = 247;
        data[i + 2] = 244;
      }
      data[i + 3] = 255;
    }
  }
  return data;
}

const CASES: { category: Category; w: number; h: number; seed: number }[] = [
  { category: "top", w: 576, h: 720, seed: 3 },
  { category: "bottom", w: 720, h: 540, seed: 7 },
  { category: "footwear", w: 720, h: 720, seed: 11 },
];

describe("worker photo pixels", () => {
  it("frameUniform matches renderUniform on a top, a bottom and a shoe", () => {
    for (const row of CASES) {
      const data = photo(row.w, row.h, row.seed);
      const direct = renderUniform(data, row.w, row.h, uniformScale(row.category));
      const framed = frameUniform(data, row.w, row.h, row.category);
      assert.equal(framed.width, direct.width);
      assert.equal(framed.height, direct.height);
      assert.equal(framed.pixels.length, direct.pixels.length);
      for (let i = 0; i < direct.pixels.length; i++) {
        assert.equal(framed.pixels[i], direct.pixels[i], `${row.category} pixel ${i}`);
      }
    }
  });

  it("the worker encodes the display frame once, webp 0.9 or jpeg 0.92", () => {
    const src = readFileSync(new URL("./uniform-photo.worker.ts", import.meta.url), "utf8");
    const qualities = readFileSync(new URL("./uniform-frame.ts", import.meta.url), "utf8");
    assert.match(src, /frameUniform/);
    assert.match(src, /encodeFrame/);
    assert.match(src, /DISPLAY_WEBP_QUALITY/);
    assert.match(src, /DISPLAY_JPEG_QUALITY/);
    assert.equal(src.includes("peelPiece"), false);
    assert.equal(src.includes("quality: 0.9"), false);
    assert.equal(src.includes("0.85"), false);
    assert.equal(DISPLAY_WEBP_QUALITY, 0.9);
    assert.equal(DISPLAY_JPEG_QUALITY, 0.92);
    assert.match(qualities, /DISPLAY_WEBP_QUALITY = 0\.9/);
    assert.match(qualities, /DISPLAY_JPEG_QUALITY = 0\.92/);
    const main = readFileSync(new URL("./use-uniform-photo.ts", import.meta.url), "utf8");
    assert.match(main, /encodeDisplayUrl/);
    assert.equal(main.includes('toDataURL("image/jpeg", 0.9)'), false);
    assert.equal(main.includes("max = 720"), false);
  });

  it("a 480 thumb is not upscaled into the tile frame", () => {
    const tile = displayFrameSize(170, 213, 3, 480, 600);
    assert.ok(tile.width <= 480);
    assert.ok(tile.height <= 600);
    const plate = displayFrameSize(170, 212, 3, 720, 900);
    assert.ok(plate.width >= 500);
    assert.ok(plate.width <= 720);
  });
});

describe("input fit", () => {
  it("a tile peels near the frame, not the whole plate", () => {
    const tile = displayFrameSize(170, 212, 3, 1408, 1408);
    const fitted = fittedInputSize(1408, 1408, Math.max(tile.width, tile.height));
    assert.ok(fitted.width <= 1408);
    assert.ok(Math.max(fitted.width, fitted.height) <= Math.max(tile.width, tile.height) + 1);
    assert.ok(Math.max(fitted.width, fitted.height) >= 500);
  });
});

describe("stored thumbs stay 480", () => {
  it("putThumb still writes JPEG long edge 480 at q 0.7", () => {
    const src = readFileSync(new URL("./images.ts", import.meta.url), "utf8");
    assert.match(src, /jpegDataUrl\(src, 480, 0\.7\)/);
  });
});

describe("photo worker fallback", () => {
  function port(mode: "error" | "refuse" | "silent") {
    const handlers: Record<string, Array<(event: { data?: { id: number; ok: boolean; blob?: Blob } }) => void>> = {};
    return {
      addEventListener(type: string, fn: (event: { data?: { id: number; ok: boolean; blob?: Blob } }) => void) {
        (handlers[type] ??= []).push(fn);
      },
      removeEventListener() {},
      postMessage(data: { id: number }) {
        if (mode === "error") {
          queueMicrotask(() => {
            for (const fn of handlers.error ?? []) fn({});
          });
        }
        if (mode === "refuse") {
          queueMicrotask(() => {
            for (const fn of handlers.message ?? []) fn({ data: { id: data.id, ok: false } });
          });
        }
      },
    };
  }

  it("a new category or a new cut-out misses the saved render", () => {
    const base = uniformPlateKey("g_1", "top", "idb:g_1:c", "aaaa1111");
    assert.notEqual(uniformPlateKey("g_1", "outerwear", "idb:g_1:c", "aaaa1111"), base);
    assert.notEqual(uniformPlateKey("g_1", "top", "idb:g_1:c-new", "aaaa1111"), base);
    assert.notEqual(uniformPlateKey("g_1", "top", "idb:g_1:c", "bbbb2222"), base);
    assert.equal(uniformPlateKey("g_1", "top", "idb:g_1:c", "aaaa1111"), base);
  });

  it("one tile keeps its key while other garments are hashed", () => {
    resetBlobHashes();
    const cutout = "idb:g_tile:c";
    noteBlobHash(cutout, "tilehash");
    const before = uniformPlateKey("g_tile", "top", cutout, coverHashOf(cutout));
    const keys = new Set<string>([before]);
    for (let i = 0; i < 162; i += 1) {
      noteBlobHash(`idb:other-${i}:c`, `c${i.toString(16).padStart(7, "0")}`);
      noteBlobHash(`idb:other-${i}:o`, `o${i.toString(16).padStart(7, "0")}`);
      keys.add(uniformPlateKey("g_tile", "top", cutout, coverHashOf(cutout)));
    }
    console.log(`distinct keys ${keys.size}`);
    assert.equal(keys.size, 1);
    noteBlobHash(cutout, "tilehash2");
    const own = uniformPlateKey("g_tile", "top", cutout, coverHashOf(cutout));
    assert.notEqual(own, before);
    assert.notEqual(uniformPlateKey("g_tile", "outerwear", cutout, coverHashOf(cutout)), own);
    assert.notEqual(uniformPlateKey("g_tile", "top", `${cutout}-new`, coverHashOf(cutout)), own);
    resetBlobHashes();
  });

  it("settles when the worker dies, refuses, or goes quiet", async () => {
    assert.equal(await awaitPhotoReply(port("error") as never, "blob:a", "top", 50), null);
    assert.equal(await awaitPhotoReply(port("refuse") as never, "blob:a", "top", 50), null);
    assert.equal(await awaitPhotoReply(port("silent") as never, "blob:a", "top", 20), null);
  });
});
