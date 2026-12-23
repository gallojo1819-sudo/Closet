/**
 * Tailor preview drift guard. Injected frames, no canvas, no network.
 */
import { describe, expect, it } from "vitest";
import { previewDrifted, type PreviewFrame } from "./preview-guard.ts";

function frame(width: number, height: number, luma: number): PreviewFrame {
  const pixels = new Uint8ClampedArray(8 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = luma;
    pixels[i + 1] = luma;
    pixels[i + 2] = luma;
    pixels[i + 3] = 255;
  }
  return { width, height, pixels };
}

describe("tailor preview guard", () => {
  it("hides a drifted face", async () => {
    const same = frame(100, 150, 120);
    const hidden = await previewDrifted("before", "after", {
      decode: async () => same,
      faceDrifted: async () => true,
    });
    expect(hidden).toBe(true);
  });

  it("hides a drifted overall colour", async () => {
    const hidden = await previewDrifted("before", "after", {
      decode: async (url) => (url === "before" ? frame(100, 150, 20) : frame(100, 150, 230)),
      faceDrifted: async () => false,
    });
    expect(hidden).toBe(true);
  });

  it("hides an aspect change over 10%", async () => {
    const hidden = await previewDrifted("before", "after", {
      decode: async (url) => (url === "before" ? frame(100, 150, 120) : frame(100, 200, 120)),
      faceDrifted: async () => false,
    });
    expect(hidden).toBe(true);
  });

  it("hides a photo the browser cannot decode", async () => {
    const hidden = await previewDrifted("before", "after", {
      decode: async () => null,
      faceDrifted: async () => false,
    });
    expect(hidden).toBe(true);
  });

  it("passes a small change", async () => {
    const hidden = await previewDrifted("before", "after", {
      decode: async (url) => (url === "before" ? frame(100, 150, 120) : frame(102, 150, 122)),
      faceDrifted: async () => false,
    });
    expect(hidden).toBe(false);
  });
});
