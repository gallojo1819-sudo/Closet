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
import { contentBoxSize, RENDER_REV, uniformFrameKey, wantsFullPlate } from "./use-uniform-photo.ts";
import {
  PAPER,
  SCALE_PAD,
  displayFrameSize,
  groundFringeShare,
  isBoxNeutral,
  opaqueBounds,
  peelPiece,
  paintSeparation,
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
    const dress = paint(80, 100, (x, y) => {
      if (rect(22, 12, 58, 90, x, y)) return [120, 40, 70];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const framed = renderUniform(dress, 80, 100, "top", 80, 100, { separate: true });
    expect(framed.width).toBe(80);
    expect(framed.height).toBe(100);
    expect(isPaper(pixel(framed.pixels, 80, 1, 1))).toBe(true);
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

  it("downscales a diagonal with blends the old nearest pick never makes", () => {
    const w = 160;
    const h = 200;
    const navy: [number, number, number] = [20, 40, 120];
    const red: [number, number, number] = [160, 40, 36];
    const src = paint(w, h, (x, y) => {
      if (x < 8 || y < 8 || x > w - 9 || y > h - 9) return [PAPER.r, PAPER.g, PAPER.b];
      return y * w > x * h ? navy : red;
    });
    const outW = 40;
    const outH = 50;
    const out = renderUniform(src, w, h, "top", outW, outH);
    const blend = (r: number, g: number, b: number) =>
      !isPaper({ r, g, b }) && !near({ r, g, b }, navy[0], navy[1], navy[2], 10) && !near({ r, g, b }, red[0], red[1], red[2], 10);
    let blends = 0;
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const p = pixel(out.pixels, outW, x, y);
        if (blend(p.r, p.g, p.b)) blends++;
      }
    }
    let nearestMid = 0;
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        const sx = Math.min(w - 1, Math.round((x + 0.5) * (w / outW)));
        const sy = Math.min(h - 1, Math.round((y + 0.5) * (h / outH)));
        const p = pixel(src, w, sx, sy);
        const exact =
          (p.r === navy[0] && p.g === navy[1] && p.b === navy[2]) || (p.r === red[0] && p.g === red[1] && p.b === red[2]);
        const paper = p.r === PAPER.r && p.g === PAPER.g && p.b === PAPER.b;
        if (!exact && !paper) nearestMid++;
      }
    }
    expect(nearestMid).toBe(0);
    expect(blends).toBeGreaterThan(nearestMid);
    expect(blends).toBeGreaterThan(8);
  });

  it("clears a near-white rectangle around a cream shirt and keeps a white garment", () => {
    const w = 120;
    const h = 150;
    const cream: [number, number, number] = [232, 228, 227];
    const src = paint(w, h, (x, y) => {
      if (rect(28, 32, 92, 118, x, y)) return cream;
      if (rect(16, 18, 104, 132, x, y)) return [252, 252, 252];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const out = renderUniform(src, w, h, "top", w, h);
    const white = inkBox(out.pixels, out.width, out.height, (r, g, b) => r >= 248 && g >= 248 && b >= 248);
    expect(white.n).toBe(0);
    const shirt = inkBox(out.pixels, out.width, out.height, (r, g, b) => near({ r, g, b }, cream[0], cream[1], cream[2], 8));
    expect(shirt.n).toBeGreaterThan(400);
    expect(isPaper(pixel(out.pixels, out.width, 2, 2))).toBe(true);

    const whiteShirt = paint(w, h, (x, y) => {
      if (rect(30, 36, 90, 116, x, y)) {
        const s = (x + y) % 3;
        return [248 - s, 248 - s, 246 - s];
      }
      if (rect(16, 18, 104, 132, x, y)) return [252, 252, 252];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const kept = renderUniform(whiteShirt, w, h, "top", w, h);
    const body = inkBox(kept.pixels, kept.width, kept.height, (r, g, b) => r > 236 && !isPaper({ r, g, b }));
    expect(body.n).toBeGreaterThan(400);
    const center = pixel(kept.pixels, kept.width, Math.round(kept.width / 2), Math.round(kept.height / 2));
    expect(isPaper(center)).toBe(false);
    expect(center.r).toBeGreaterThan(236);
  });

  it("reduces ground-coloured pixels within 2px of the piece edge", () => {
    const w = 100;
    const h = 120;
    const halo: [number, number, number] = [206, 190, 160];
    const src = paint(w, h, (x, y) => {
      if (rect(22, 20, 78, 100, x, y)) return [22, 36, 92];
      if (rect(20, 18, 80, 102, x, y)) return halo;
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const before = peelPiece(src, w, h, { decontaminate: false });
    const after = peelPiece(src, w, h);
    const beforeShare = groundFringeShare(before, w, h);
    const afterShare = groundFringeShare(after, w, h);
    expect(beforeShare).toBeGreaterThan(0.5);
    expect(afterShare).toBeLessThan(beforeShare);
    expect(afterShare).toBeLessThan(0.35);
  });

  it("separates a light piece from the paper and gives a dark piece a contact shadow", () => {
    const w = 80;
    const h = 100;
    const cream = paint(w, h, (x, y) => {
      if (rect(18, 16, 62, 84, x, y)) return [232, 224, 206];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const lifted = renderUniform(cream, w, h, "top", w, h, { separate: true });
    const plain = renderUniform(cream, w, h, "top", w, h);
    const piece = inkBox(plain.pixels, w, h, (r, g, b) => !isPaper({ r, g, b }));
    const beside = pixel(lifted.pixels, w, Math.max(0, piece.minX - 1), Math.round((piece.minY + piece.maxY) / 2));
    expect(beside.r).toBeLessThan(PAPER.r - 4);
    expect(isPaper(pixel(lifted.pixels, w, 1, 1))).toBe(true);

    const navy = paint(w, h, (x, y) => {
      if (rect(18, 16, 62, 84, x, y)) return [22, 36, 92];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const dark = renderUniform(navy, w, h, "top", w, h, { separate: true });
    const darkPiece = inkBox(dark.pixels, w, h, (r, g, b) => near({ r, g, b }, 22, 36, 92, 8));
    const below = pixel(dark.pixels, w, Math.round((darkPiece.minX + darkPiece.maxX) / 2), Math.min(h - 1, darkPiece.maxY + 2));
    expect(below.r).toBeLessThan(PAPER.r);
    expect(isPaper(pixel(dark.pixels, w, 1, 1))).toBe(true);

    const white = paint(w, h, (x, y) => {
      if (!rect(18, 16, 62, 84, x, y)) return [PAPER.r, PAPER.g, PAPER.b];
      const fold = x > 40 && x < 44 ? 12 : 0;
      return [248 - fold, 248 - fold, 246 - fold];
    });
    const tee = renderUniform(white, w, h, "top", w, h, { separate: true });
    const body = pixel(tee.pixels, w, 30, 50);
    expect(body.r).toBeGreaterThan(236);
    expect(pixel(tee.pixels, w, 42, 50).r).toBeGreaterThan(220);
    const whiteInk = inkBox(tee.pixels, w, h, (r, g, b) => r > 240 && g > 240 && !isPaper({ r, g, b }));
    const midY = Math.round((whiteInk.minY + whiteInk.maxY) / 2);
    let edged = false;
    for (let x = whiteInk.minX; x >= Math.max(0, whiteInk.minX - 6); x--) {
      if (pixel(tee.pixels, w, x, midY).r < PAPER.r) edged = true;
    }
    expect(edged).toBe(true);
  });

  it("sizes the frame to CSS times DPR and never past the source", () => {
    const tile = displayFrameSize(170, 212, 3, 720, 900);
    expect(tile.width).toBeGreaterThanOrEqual(500);
    expect(tile.width).toBeLessThanOrEqual(720);
    expect(tile.height).toBeLessThanOrEqual(900);
    const detail = displayFrameSize(390, 488, 3, 720, 900);
    expect(Math.max(detail.width, detail.height)).toBeLessThanOrEqual(900);
    expect(detail.width).toBeLessThanOrEqual(720);
    const thumb = displayFrameSize(170, 213, 3, 480, 600);
    expect(thumb.width).toBeLessThanOrEqual(480);
    expect(thumb.height).toBeLessThanOrEqual(600);
    expect(Math.max(thumb.width, thumb.height)).toBeLessThanOrEqual(600);
    const capped = displayFrameSize(100, 125, 4, 2000, 2500);
    expect(capped.width).toBe(300);
    expect(capped.height).toBe(375);
  });

  it("sizes the frame to the image box, with padding taken off", () => {
    expect(contentBoxSize(200, 250, 8, 8, 10, 10)).toEqual({ width: 184, height: 230 });
    const tile = contentBoxSize(169, 211.75, 6.76, 6.76, 8.47, 8.47);
    expect(tile.width).toBe(155);
    expect(tile.height).toBe(195);
    expect(tile.width).toBeLessThan(169);
  });

  it("fetches the full plate only for a large tile", () => {
    expect(wantsFullPlate({ show: true, thumb: true, eager: false, near: true, separate: false, cssWidth: 40 })).toBe(false);
    expect(wantsFullPlate({ show: true, thumb: true, eager: true, near: true, separate: false, cssWidth: 20 })).toBe(false);
    expect(wantsFullPlate({ show: true, thumb: true, eager: true, near: true, separate: false, cssWidth: 0 })).toBe(false);
    expect(wantsFullPlate({ show: true, thumb: true, eager: true, near: true, separate: false, cssWidth: 169 })).toBe(true);
    expect(wantsFullPlate({ show: true, thumb: true, eager: false, near: true, separate: false, cssWidth: 169 })).toBe(true);
    expect(wantsFullPlate({ show: true, thumb: true, eager: false, near: true, separate: true, cssWidth: 40 })).toBe(true);
    expect(wantsFullPlate({ show: true, thumb: false, eager: false, near: false, separate: true, cssWidth: 40 })).toBe(true);
    expect(wantsFullPlate({ show: false, thumb: false, eager: true, near: true, separate: true, cssWidth: 400 })).toBe(false);
  });

  it("changes the cache key when the render revision changes", () => {
    const current = uniformFrameKey("g_1:top:h", 507, 636, true);
    const previous = uniformFrameKey("g_1:top:h", 507, 636, true, RENDER_REV - 1);
    expect(current).not.toBe(previous);
    expect(current.startsWith("uniform:v1:")).toBe(true);
    expect(current).toContain(`:r${RENDER_REV}:sep`);
    expect(RENDER_REV).toBe(3);
  });

  it("frames a tile in under 5 ms once the piece is peeled", () => {
    const w = 200;
    const h = 250;
    const src = paint(w, h, (x, y) => {
      if (rect(40, 30, 160, 220, x, y)) return [22, 36, 92];
      return [PAPER.r, PAPER.g, PAPER.b];
    });
    const framed = renderUniform(src, w, h, "top", 560, 700);
    paintSeparation(new Uint8ClampedArray(framed.pixels), framed.width, framed.height);
    const copies = Array.from({ length: 8 }, () => new Uint8ClampedArray(framed.pixels));
    const t0 = performance.now();
    for (const copy of copies) paintSeparation(copy, framed.width, framed.height);
    const ms = (performance.now() - t0) / 8;
    expect(ms).toBeLessThan(5);
  });
});
