import { describe, expect, it, vi } from "vitest";
import type { ClassifyScanResult, TagResult } from "../ai.ts";
import { HEIC_ERROR } from "../camera.ts";
import { NOT_CLOTHES } from "./copy.ts";
import { readBuyCrop, readBuyPhoto, type BuyReadDeps } from "./read.ts";

const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

function tagOk(over: Partial<Extract<TagResult, { ok: true }>> = {}): TagResult {
  return {
    ok: true,
    name: "navy knit",
    category: "top",
    subtype: "knit",
    colors: ["navy"],
    material: "wool",
    brand: "Hidden Maker",
    fit: "regular",
    formality: 2,
    warmth: 3,
    ...over,
  };
}

function deps(over: Partial<BuyReadDeps> = {}): BuyReadDeps {
  return {
    shrink: async () => ({ dataUrl: JPEG, objectUrl: "blob:x" }),
    tag: async () => tagOk(),
    classify: async () => ({ ok: true, kind: "garment", reason: "one", pieces: [], boxes: [] }),
    crop: async (_url, box) => `${JPEG}#${box.x}`,
    withTimeout: async (p) => p,
    ...over,
  };
}

const file = new File([new Uint8Array([1, 2, 3])], "piece.jpg", { type: "image/jpeg" });

describe("readBuyPhoto", () => {
  it("returns a candidate and never keeps the brand on the piece", async () => {
    const read = await readBuyPhoto(file, deps());
    expect(read.status).toBe("ready");
    if (read.status !== "ready") return;
    expect(read.candidate.piece.brand).toBe("");
    expect(read.candidate.tagBrand).toBe("Hidden Maker");
  });

  it("opens the picker when classify finds two boxes", async () => {
    const classify = vi.fn(async (): Promise<ClassifyScanResult> => ({
      ok: true,
      kind: "worn",
      reason: "two",
      pieces: [],
      boxes: [
        { id: "a", name: "Polo", chip: "Polo", category: "top", slot: "top", box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } },
        { id: "b", name: "Chinos", chip: "Chinos", category: "bottom", slot: "bottom", box: { x: 0.5, y: 0.4, w: 0.3, h: 0.4 } },
      ],
    }));
    const read = await readBuyPhoto(file, deps({ tag: async () => tagOk({ count: 2, person: true }), classify }));
    expect(read.status).toBe("pick");
    if (read.status !== "pick") return;
    expect(read.choices).toHaveLength(2);
    expect(classify).toHaveBeenCalledTimes(1);
  });

  it("re-tags only the chosen crop", async () => {
    const tag = vi.fn(async (image: string) => tagOk({ name: image.includes("#") ? "khaki chino" : "navy knit", category: image.includes("#") ? "bottom" : "top", subtype: image.includes("#") ? "chino" : "knit" }));
    const crop = await readBuyCrop(`${JPEG}#0.1`, deps({ tag }));
    expect(crop.status).toBe("ready");
    if (crop.status !== "ready") return;
    expect(crop.candidate.piece.name).toBe("khaki chino");
    expect(tag).toHaveBeenCalledTimes(1);
    expect(tag.mock.calls[0]?.[0]).toBe(`${JPEG}#0.1`);
  });

  it("asks for a manual name after two misses", async () => {
    const tag = vi.fn(async (): Promise<TagResult> => ({ ok: false, error: "no" }));
    const read = await readBuyPhoto(file, deps({ tag }));
    expect(read.status).toBe("manual");
    expect(tag).toHaveBeenCalledTimes(2);
  });

  it("shows the not-clothes line on skip", async () => {
    const read = await readBuyPhoto(
      file,
      deps({
        tag: async () => tagOk({ count: 2 }),
        classify: async () => ({ ok: true, kind: "skip", reason: "food", pieces: [], boxes: [] }),
      }),
    );
    expect(read).toEqual({ status: "message", message: NOT_CLOTHES });
  });

  it("shows a gate line and does not retry", async () => {
    const tag = vi.fn(async (): Promise<TagResult> => ({ ok: false, error: "Too many requests. Try again in 12s." }));
    const read = await readBuyPhoto(file, deps({ tag }));
    expect(read).toEqual({ status: "message", message: "Too many requests. Try again in 12s." });
    expect(tag).toHaveBeenCalledTimes(1);
  });

  it("shows the HEIC line when shrink fails", async () => {
    const read = await readBuyPhoto(
      file,
      deps({
        shrink: async () => {
          throw new Error(HEIC_ERROR);
        },
      }),
    );
    expect(read).toEqual({ status: "message", message: HEIC_ERROR });
  });

  it("asks for a closer crop when a multi tag has fewer than two boxes and no name", async () => {
    const read = await readBuyPhoto(
      file,
      deps({
        tag: async () => tagOk({ name: "New piece", count: 2 }),
        classify: async () => ({ ok: true, kind: "worn", reason: "one", pieces: [], boxes: [] }),
      }),
    );
    expect(read.status).toBe("manual");
  });

  it("keeps a pair of shoes as one piece", async () => {
    const classify = vi.fn(async (): Promise<ClassifyScanResult> => ({
      ok: true,
      kind: "garment",
      reason: "pair",
      pieces: [],
      boxes: [],
    }));
    const read = await readBuyPhoto(
      file,
      deps({
        tag: async () => tagOk({ name: "brown loafers", category: "footwear", subtype: "loafer", count: 2 }),
        classify,
      }),
    );
    expect(read.status).toBe("ready");
    expect(classify).not.toHaveBeenCalled();
  });

  it("asks to crop when classify finds one box on an unnamed multi photo", async () => {
    const read = await readBuyPhoto(
      file,
      deps({
        tag: async () => tagOk({ count: 3, name: "outfit" }),
        classify: async () => ({
          ok: true,
          kind: "worn",
          reason: "one",
          pieces: [],
          boxes: [{ id: "a", name: "Polo", chip: "Polo", category: "top", slot: "top", box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }],
        }),
      }),
    );
    expect(read.status).toBe("ready");
  });
});
