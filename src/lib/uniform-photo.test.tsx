/**
 * Display render: inner catalog boxes become paper, a cream piece stays,
 * a shoe is scaled up inside the frame, and a missing photo stays a name.
 * Nothing here writes closet.v6 or closet_meta.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GarmentTile } from "@/components/closet/tile";
import { persistGate } from "./store-persist.ts";
import type { Garment } from "./types.ts";
import {
  PAPER,
  SCALE_PAD,
  isBoxNeutral,
  opaqueBounds,
  renderUniform,
  uniformScale,
} from "./uniform-photo.ts";

function paint(
  w: number,
  h: number,
  fill: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

function rect(x0: number, y0: number, x1: number, y1: number, x: number, y: number): boolean {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

function pixel(data: Uint8ClampedArray, w: number, x: number, y: number) {
  const i = (y * w + x) * 4;
  return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
}

function near(a: { r: number; g: number; b: number }, r: number, g: number, b: number, tol = 8): boolean {
  return Math.max(Math.abs(a.r - r), Math.abs(a.g - g), Math.abs(a.b - b)) <= tol;
}

function isPaper(p: { r: number; g: number; b: number }): boolean {
  return near(p, PAPER.r, PAPER.g, PAPER.b, 2);
}

/** Pixels of a color, and the box they occupy. */
function inkBox(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  match: (r: number, g: number, b: number) => boolean,
) {
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = pixel(data, w, x, y);
      if (!match(p.r, p.g, p.b)) continue;
      n++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return { n, minX, minY, maxX, maxY, bw: n ? maxX - minX + 1 : 0, bh: n ? maxY - minY + 1 : 0 };
}

function piece(partial: Partial<Garment> & Pick<Garment, "id" | "name">): Garment {
  return {
    category: "top",
    subtype: "",
    colors: [],
    material: "",
    brand: "",
    notes: "",
    formality: 2,
    warmth: 3,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    wornOn: [],
    archived: false,
    createdAt: "2026-11-07T14:56:20.000Z",
    ...partial,
  };
}

describe("uniform photo", () => {
  it("removes an inner white box and keeps the shirt, including a button the box does not touch", () => {
    const w = 120;
    const h = 150;
    const src = paint(w, h, (x, y) => {
      if (rect(36, 48, 84, 118, x, y)) {
        if (rect(58, 70, 62, 74, x, y)) return [250, 250, 248];
        return [22, 34, 84];
      }
      if (rect(14, 16, 106, 134, x, y)) return [252, 252, 252];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const out = renderUniform(src, w, h, "top", 120, 150);
    const shirt = inkBox(out.pixels, out.width, out.height, (r, g, b) => near({ r, g, b }, 22, 34, 84, 6));
    expect(shirt.n).toBeGreaterThan(400);
    expect(shirt.bh / out.height).toBeGreaterThan(0.7);
    const white = inkBox(out.pixels, out.width, out.height, (r, g, b) => r > 245 && g > 245 && b > 245);
    expect(white.n).toBeGreaterThan(0);
    expect(white.bw).toBeLessThan(shirt.bw * 0.45);
    expect(white.bh).toBeLessThan(shirt.bh * 0.45);
    expect(isPaper(pixel(out.pixels, out.width, 0, 0))).toBe(true);
    expect(isPaper(pixel(out.pixels, out.width, out.width - 1, out.height - 1))).toBe(true);
  });

  it("keeps a white stripe that runs into the box", () => {
    const w = 100;
    const h = 120;
    const src = paint(w, h, (x, y) => {
      const shirt = rect(24, 22, 76, 100, x, y);
      if (shirt && x >= 46 && x <= 54) return [248, 248, 246];
      if (shirt) return [30, 52, 120];
      return [255, 255, 255];
    });
    const out = renderUniform(src, w, h, "top", 100, 125);
    const stripe = inkBox(out.pixels, out.width, out.height, (r, g, b) => r > 240 && g > 240 && b > 230);
    expect(stripe.n).toBeGreaterThan(40);
    expect(stripe.bh).toBeGreaterThan(stripe.bw);
  });

  it("keeps a cream knit on a light ground", () => {
    const w = 100;
    const h = 120;
    const cream = (x: number, y: number): [number, number, number] => [
      232 + ((x + y) % 5) - 2,
      222 + ((x * 3 + y) % 5) - 2,
      204 + ((x + y * 2) % 5) - 2,
    ];
    const src = paint(w, h, (x, y) => {
      if (rect(18, 16, 82, 104, x, y)) return cream(x, y);
      return [244, 239, 230];
    });
    const before = inkBox(src, w, h, (r, g, b) => r < 240 && g < 232 && b < 220);
    const out = renderUniform(src, w, h, "top", 100, 120);
    const after = inkBox(out.pixels, out.width, out.height, (r, g, b) => !isPaper({ r, g, b }) && r > 200 && b < 230);
    expect(after.n).toBeGreaterThan(before.n * 0.7);
    const body = pixel(out.pixels, out.width, 50, 60);
    expect(isPaper(body)).toBe(false);
    expect(body.r).toBeGreaterThan(210);
    expect(body.b).toBeLessThan(230);
  });

  it("keeps a cream knit that has a few dark stitches, and a white sneaker with a dark sole", () => {
    const w = 100;
    const h = 120;
    const knit = paint(w, h, (x, y) => {
      if (!rect(16, 14, 84, 106, x, y)) return [244, 239, 230];
      if (rect(40, 30, 44, 34, x, y) || rect(60, 70, 64, 74, x, y)) return [90, 80, 70];
      return [232 + ((x + y) % 5) - 2, 222 + ((x * 2) % 4) - 1, 204];
    });
    const knitOut = renderUniform(knit, w, h, "top", 100, 120);
    const cream = inkBox(knitOut.pixels, 100, 120, (r, g, b) => r > 210 && r < 245 && b > 180 && b < 225 && !isPaper({ r, g, b }));
    expect(cream.n).toBeGreaterThan(2000);
    const shoe = paint(140, 90, (x, y) => {
      if (rect(18, 48, 122, 62, x, y)) return [70, 68, 64];
      if (rect(18, 28, 122, 58, x, y)) return [248, 247, 245];
      return [244, 239, 230];
    });
    const shoeOut = renderUniform(shoe, 140, 90, "shoe", 140, 175);
    const white = inkBox(shoeOut.pixels, shoeOut.width, shoeOut.height, (r, g, b) => r > 236 && !isPaper({ r, g, b }));
    expect(white.n).toBeGreaterThan(400);
    expect(white.bw / shoeOut.width).toBeGreaterThan(0.7);
  });

  it("keeps a white sneaker that already sits on paper", () => {
    const w = 120;
    const h = 80;
    const src = paint(w, h, (x, y) => {
      if (rect(16, 28, 104, 58, x, y)) {
        const shade = (x + y) % 7;
        return [248 - shade, 248 - shade, 246 - shade];
      }
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const out = renderUniform(src, w, h, "shoe", 120, 150);
    const shoe = inkBox(out.pixels, out.width, out.height, (r, g, b) => r > 236 && !isPaper({ r, g, b }));
    expect(shoe.n).toBeGreaterThan(200);
    expect(shoe.bw / out.width).toBeGreaterThan(0.7);
    expect(shoe.minX).toBeGreaterThan(2);
    expect(shoe.maxX).toBeLessThan(out.width - 2);
  });

  it("scales a shoe in a white box up, still fully inside the frame", () => {
    const w = 160;
    const h = 200;
    const src = paint(w, h, (x, y) => {
      if (rect(62, 92, 98, 108, x, y)) return [96, 58, 36];
      return [255, 255, 255];
    });
    const before = inkBox(src, w, h, (r, g) => r < 140 && g < 90);
    const out = renderUniform(src, w, h, "shoe", w, h);
    const after = inkBox(out.pixels, out.width, out.height, (r, g, b) => near({ r, g, b }, 96, 58, 36, 6));
    expect(before.bw / w).toBeLessThan(0.3);
    expect(after.bw / out.width).toBeGreaterThan(0.85);
    expect(after.bw / out.width).toBeGreaterThan((before.bw / w) * 2);
    expect(after.minX).toBeGreaterThan(2);
    expect(after.maxX).toBeLessThan(out.width - 2);
    expect(after.minY).toBeGreaterThan(2);
    expect(after.maxY).toBeLessThan(out.height - 2);
    const whiteLeft = inkBox(out.pixels, out.width, out.height, (r, g, b) => r > 250 && g > 250 && b > 250);
    expect(whiteLeft.n).toBe(0);
  });

  it("gives two shoes the same width and two tops the same size", () => {
    const shoe = (sw: number, sh: number) =>
      paint(180, 220, (x, y) => {
        const x0 = Math.round((180 - sw) / 2);
        const y0 = Math.round((220 - sh) / 2);
        if (rect(x0, y0, x0 + sw, y0 + sh, x, y)) return [70, 78, 96];
        return [250, 250, 250];
      });
    const a = renderUniform(shoe(40, 20), 180, 220, "shoe", 180, 220);
    const b = renderUniform(shoe(100, 50), 180, 220, "shoe", 180, 220);
    const box = (frame: ReturnType<typeof renderUniform>) =>
      inkBox(frame.pixels, frame.width, frame.height, (r, g, b) => near({ r, g, b }, 70, 78, 96, 8));
    const ba = box(a);
    const bb = box(b);
    expect(Math.abs(ba.bw - bb.bw)).toBeLessThanOrEqual(4);
    expect(ba.bw / a.width).toBeGreaterThan(1 - SCALE_PAD.shoe * 2 - 0.04);

    const top = (tw: number, th: number) =>
      paint(140, 175, (x, y) => {
        const x0 = Math.round((140 - tw) / 2);
        const y0 = Math.round((175 - th) / 2);
        if (rect(x0, y0, x0 + tw, y0 + th, x, y)) return [28, 48, 96];
        return [255, 255, 255];
      });
    const t1 = renderUniform(top(100, 130), 140, 175, "top", 140, 175);
    const t2 = renderUniform(top(50, 65), 140, 175, "top", 140, 175);
    const tb = (frame: ReturnType<typeof renderUniform>) =>
      inkBox(frame.pixels, frame.width, frame.height, (r, g, b) => near({ r, g, b }, 28, 48, 96, 6));
    const t1b = tb(t1);
    const t2b = tb(t2);
    expect(Math.abs(t1b.bw - t2b.bw)).toBeLessThanOrEqual(3);
    expect(Math.abs(t1b.bh - t2b.bh)).toBeLessThanOrEqual(3);
    expect(t1b.bh / t1.height).toBeGreaterThan(0.75);
  });

  it("removes a grey studio box and a tan box without eating the piece", () => {
    const grey = paint(100, 120, (x, y) => {
      if (rect(30, 28, 70, 96, x, y)) return [72, 78, 64];
      if (rect(8, 8, 92, 112, x, y)) return [186, 186, 186];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const greyOut = renderUniform(grey, 100, 120, "top", 100, 120);
    expect(inkBox(greyOut.pixels, 100, 120, (r, g, b) => near({ r, g, b }, 186, 186, 186, 8)).n).toBe(0);
    expect(inkBox(greyOut.pixels, 100, 120, (r, g, b) => near({ r, g, b }, 72, 78, 64, 6)).n).toBeGreaterThan(200);

    const tan = paint(100, 120, (x, y) => {
      if (rect(28, 26, 72, 98, x, y)) return [36, 52, 110];
      if (rect(6, 6, 94, 114, x, y)) return [214, 198, 176];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const tanOut = renderUniform(tan, 100, 120, "top", 100, 120);
    expect(inkBox(tanOut.pixels, 100, 120, (r, g, b) => near({ r, g, b }, 214, 198, 176, 8)).n).toBe(0);
    expect(inkBox(tanOut.pixels, 100, 120, (r, g, b) => near({ r, g, b }, 36, 52, 110, 6)).n).toBeGreaterThan(200);
  });

  it("puts an on-model grey ground on paper and keeps the figure", () => {
    const w = 80;
    const h = 110;
    const src = paint(w, h, (x, y) => {
      if (rect(28, 22, 52, 78, x, y)) return [96, 90, 82];
      if (rect(34, 12, 46, 24, x, y)) return [206, 168, 140];
      return [172, 172, 172];
    });
    const out = renderUniform(src, w, h, "top", 80, 100);
    expect(inkBox(out.pixels, out.width, out.height, (r, g, b) => near({ r, g, b }, 172, 172, 172, 8)).n).toBe(0);
    expect(inkBox(out.pixels, out.width, out.height, (r, g, b) => near({ r, g, b }, 96, 90, 82, 6)).n).toBeGreaterThan(80);
    expect(inkBox(out.pixels, out.width, out.height, (r, g, b) => near({ r, g, b }, 206, 168, 140, 8)).n).toBeGreaterThan(10);
    expect(isPaper(pixel(out.pixels, out.width, 1, 1))).toBe(true);
  });

  it("scales tops, bottoms, and shoes by type", () => {
    expect(uniformScale("top")).toBe("top");
    expect(uniformScale("outerwear")).toBe("top");
    expect(uniformScale("dress")).toBe("top");
    expect(uniformScale("bottom")).toBe("bottom");
    expect(uniformScale("footwear")).toBe("shoe");
    expect(uniformScale("accessory")).toBe("other");
    expect(uniformScale("other")).toBe("other");
    expect(SCALE_PAD.top).toBe(SCALE_PAD.bottom);
    expect(SCALE_PAD.shoe).toBeLessThan(SCALE_PAD.top);
    expect(isBoxNeutral(255, 255, 255)).toBe(true);
    expect(isBoxNeutral(214, 198, 176)).toBe(true);
    expect(isBoxNeutral(22, 34, 84)).toBe(false);
    expect(isBoxNeutral(96, 58, 36)).toBe(false);
  });

  it("shows the piece name when there is no photo, and does not write the closet", () => {
    persistGate.open = false;
    const writes: string[] = [];
    const prior = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: () => null,
        setItem: (key: string) => {
          writes.push(key);
        },
        removeItem: () => undefined,
      },
    });
    try {
      const missing = piece({ id: "g_ukietgtd0g64", name: "Navy Zip Sweater" });
      const markup = renderToStaticMarkup(<GarmentTile garment={missing} />);
      expect(markup).toContain("Navy Zip Sweater");
      expect(markup).not.toContain("<img");
      expect(writes.filter((key) => key === "closet.v6" || key === "closet_meta")).toEqual([]);
      const bounds = opaqueBounds(new Uint8ClampedArray(16), 2, 2);
      expect(bounds).toBeNull();
    } finally {
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: prior });
      persistGate.open = false;
    }
  });
});
