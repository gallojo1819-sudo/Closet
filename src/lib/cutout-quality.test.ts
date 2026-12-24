import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assessCutout, qualityAfterGate, STUDIO_PAPER } from "./cutout-quality.ts";
import {
  maskCoverage,
  maskIsUsable,
  MASK_MAX,
  MASK_MIN,
  PHONE_SEGMENT_MS,
  segmentPhoto,
  segmentTimeoutMs,
} from "./segment.ts";
import { jacketsNeedingPlate, piecesNeedingStudio } from "./plate.ts";
import { readFileSync } from "node:fs";

function frame(w: number, h: number, paint: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

describe("assessCutout", () => {
  it("accepts a navy piece on studio paper", () => {
    const pixels = frame(80, 100, (x, y) => {
      if (x >= 20 && x <= 60 && y >= 18 && y <= 82) return [22, 36, 92];
      return [STUDIO_PAPER.r, STUDIO_PAPER.g, STUDIO_PAPER.b];
    });
    const hit = assessCutout(pixels, 80, 100);
    assert.equal(hit.verdict, "ok");
    assert.deepEqual(hit.reasons, []);
  });

  it("flags leftover wood around the piece", () => {
    const pixels = frame(80, 100, (x, y) => {
      if (x >= 28 && x <= 52 && y >= 30 && y <= 70) return [22, 36, 92];
      if (x >= 16 && x <= 64 && y >= 16 && y <= 84) return [140, 110, 80];
      return [STUDIO_PAPER.r, STUDIO_PAPER.g, STUDIO_PAPER.b];
    });
    const hit = assessCutout(pixels, 80, 100);
    assert.equal(hit.verdict, "needs-cleanup");
    assert.ok(hit.reasons.includes("leftover-ground"));
  });

  it("never lets a leftover frame stay clean", () => {
    const dirty = assessCutout(
      frame(40, 50, () => [140, 110, 80]),
      40,
      50,
    );
    assert.equal(dirty.verdict, "needs-cleanup");
    assert.equal(qualityAfterGate("clean", dirty), "busy");
    assert.equal(qualityAfterGate("ok", dirty), "ok");
    const clean = assessCutout(
      frame(40, 50, (x, y) => (x > 10 && x < 30 && y > 10 && y < 40 ? [20, 20, 20] : [STUDIO_PAPER.r, STUDIO_PAPER.g, STUDIO_PAPER.b])),
      40,
      50,
    );
    assert.equal(qualityAfterGate("clean", clean), "clean");
  });
});

describe("segment mask gate", () => {
  it("rejects a mask that covers almost none or almost all of the frame", () => {
    const empty = new Uint8Array(100);
    const full = new Uint8Array(100).fill(255);
    const mid = new Uint8Array(100);
    mid.fill(255, 0, 40);
    assert.ok(maskCoverage(empty) < MASK_MIN);
    assert.ok(maskCoverage(full) > MASK_MAX);
    assert.equal(maskIsUsable(empty), false);
    assert.equal(maskIsUsable(full), false);
    assert.equal(maskIsUsable(mid), true);
  });

  it("caps phone segmentation at 8 seconds", () => {
    assert.equal(segmentTimeoutMs(390), PHONE_SEGMENT_MS);
    assert.equal(PHONE_SEGMENT_MS, 8000);
  });

  it("returns null when the worker cannot start, so flood can run", async () => {
    const pixels = new Uint8ClampedArray(16);
    const hit = await segmentPhoto(pixels, 2, 2, 50);
    assert.equal(hit, null);
  });
});

describe("piecesNeedingStudio", () => {
  const shirt = {
    id: "shirt",
    category: "top",
    imageSrc: "idb:shirt:o",
    cutoutSrc: "idb:shirt:o",
    imageSource: "photo",
  };
  const jeans = {
    id: "jeans",
    category: "bottom",
    imageSrc: "idb:jeans:o",
    cutoutSrc: "idb:jeans:c",
    imageSource: "cutout",
  };
  const jacket = {
    id: "jacket",
    category: "outerwear",
    imageSrc: "idb:jacket:o",
    cutoutSrc: "idb:jacket:o",
    imageSource: "photo",
  };
  const dress = {
    id: "dress",
    category: "dress",
    imageSrc: "idb:dress:o",
    cutoutSrc: "idb:dress:o",
    imageSource: "photo",
  };
  const demo = { ...shirt, id: "demo", demo: true };
  const archived = { ...shirt, id: "old", archived: true };

  it("covers every active non-demo category that lacks a clean cover", () => {
    const queued = piecesNeedingStudio([shirt, jeans, jacket, dress, demo, archived]);
    assert.deepEqual(
      queued.map((g) => g.id),
      ["shirt", "jacket", "dress"],
    );
    assert.deepEqual(
      jacketsNeedingPlate([shirt, jeans, jacket]).map((g) => g.id),
      ["jacket"],
    );
  });

  it("the auto pass stays local unless clean-up is opted in, and paid redraw stays behind the monthly caps", () => {
    const pass = readFileSync(new URL("./plate-pass.ts", import.meta.url), "utf8");
    assert.match(pass, /piecesNeedingStudio/);
    assert.match(pass, /Cleaning \$\{n\} pieces/);
    assert.match(pass, /if \(cleanUpWanted\(\)\)/);
    assert.match(pass, /localStudioPiece/);
    const cap = readFileSync(new URL("./auth/cleanup-cap.server.ts", import.meta.url), "utf8");
    assert.match(cap, /BETA_CLEANUP_MONTHLY_CAP = 40/);
    const quota = readFileSync(new URL("./auth/ai-quota.ts", import.meta.url), "utf8");
    assert.match(quota, /CLEANUP_MONTHLY_CAP/);
    const clean = readFileSync(new URL("./clean-up.ts", import.meta.url), "utf8");
    assert.match(clean, /let wanted = false/);
  });
});

describe("matte fallback and studio encode", () => {
  it("matteToPaper falls back to flood and never stamps leftover ground clean", () => {
    const matte = readFileSync(new URL("./matte.ts", import.meta.url), "utf8");
    assert.match(matte, /segmentPhoto/);
    assert.match(matte, /floodBackground/);
    assert.match(matte, /qualityAfterGate/);
    assert.match(matte, /assessCutout/);
    assert.match(matte, /OUT_W = 1024/);
    assert.match(matte, /OUT_H = 1280/);
    assert.match(matte, /a < 24/);
  });

  it("stores clean-up renders at 1024×1280 WebP 0.9 with JPEG 0.92 fallback", () => {
    const queue = readFileSync(new URL("./print-queue.ts", import.meta.url), "utf8");
    assert.match(queue, /encodeStudioRender/);
    assert.match(queue, /1024/);
    assert.match(queue, /1280/);
    assert.match(queue, /DISPLAY_WEBP_QUALITY/);
    assert.match(queue, /DISPLAY_JPEG_QUALITY/);
    assert.match(queue, /#F4EFE6/);
    assert.equal(queue.includes("shrinkJpeg(await toLocalDataUrl(dataUrl), 900, 0.85)"), false);
  });

  it("loads the segmenter only from the dedicated worker, same-origin", () => {
    const worker = readFileSync(new URL("./segment.worker.ts", import.meta.url), "utf8");
    const main = readFileSync(new URL("./segment.ts", import.meta.url), "utf8");
    const photo = readFileSync(new URL("./uniform-photo.worker.ts", import.meta.url), "utf8");
    const engine = readFileSync(new URL("./engine.worker.ts", import.meta.url), "utf8");
    assert.match(worker, /import\("@huggingface\/transformers"\)/);
    assert.match(worker, /allowRemoteModels = false/);
    assert.match(worker, /\/models\/u2netp\//);
    assert.match(worker, /webgpu/);
    assert.match(worker, /InferenceSession/);
    assert.match(worker, /closet-u2netp-v1/);
    assert.equal(main.includes("@huggingface/transformers"), false);
    assert.equal(photo.includes("@huggingface/transformers"), false);
    assert.equal(engine.includes("@huggingface/transformers"), false);
  });
});
