/**
 * Wall-clock budget: framing a peeled tile stays under 5 ms.
 */
import { describe, expect, it } from "vitest";
import { PAPER, paintSeparation, renderUniform } from "./uniform-photo.ts";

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

describe("uniform photo speed", () => {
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
