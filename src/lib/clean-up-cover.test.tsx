/**
 * @vitest-environment happy-dom
 *
 * A synced coverChoice of "render" with no local :r file must keep showing the cut-out.
 * No image edit. getImage is a stand-in for IndexedDB.
 */
import { act, type ReactNode } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GarmentImg } from "@/components/closet/gimg";
import { GarmentTile } from "@/components/closet/tile";
import { imageKey } from "@/lib/images";
import type { Garment } from "./types.ts";

const { files } = vi.hoisted(() => ({ files: new Map<string, Blob>() }));

vi.mock("@/lib/images", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/images")>();
  return {
    ...actual,
    getImage: async (key: string) => files.get(key) ?? null,
  };
});

vi.mock("@/lib/cloud/blobs", () => ({
  requestCutout: vi.fn(),
  requestThumb: vi.fn(),
}));

vi.mock("@/lib/use-image", () => ({
  useImageSrc: (src: string | undefined) => src ?? "",
}));

vi.mock("@/lib/use-uniform-photo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/use-uniform-photo")>();
  return {
    ...actual,
    useUniformPhoto: (src: string) => src,
    useNearViewport: () => ({ near: true, ref: () => undefined }),
    useElementBox: () => ({ width: 200, height: 250, ref: () => undefined }),
  };
});

const CUTOUT = "/garments/tee.jpg";

function piece(): Garment {
  return {
    id: "g_cover",
    name: "Brown knit",
    category: "top",
    subtype: "",
    colors: ["brown"],
    material: "",
    brand: "",
    notes: "",
    formality: 2,
    warmth: 3,
    seasons: [],
    imageSrc: CUTOUT,
    cutoutSrc: CUTOUT,
    imageSource: "official",
    matteQuality: "clean",
    coverChoice: "render",
    demo: false,
    wornOn: [],
    archived: false,
    createdAt: "2026-10-01T12:00:00.000Z",
  };
}

describe("render cover without the file", () => {
  let root: Root | null = null;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    files.clear();
  });

  async function paint(node: ReactNode) {
    act(() => {
      root?.unmount();
    });
    document.body.innerHTML = "";
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(node);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it("shows the cut-out on the detail image and the tile when :r is missing", async () => {
    await paint(<GarmentImg garment={piece()} thumb={false} separate />);
    const detail = document.querySelector("[data-garment-img] img");
    expect(detail?.getAttribute("src")).toBe(CUTOUT);
    expect(detail?.getAttribute("src")).not.toBe(imageKey("g_cover", "r"));

    await paint(<GarmentTile garment={piece()} />);
    const tile = document.querySelector("[data-garment-img] img");
    expect(tile?.getAttribute("src")).toBe(CUTOUT);
    expect(document.body.textContent).not.toContain(imageKey("g_cover", "r"));
  });

  it("shows the render once :r is on this device", async () => {
    files.set(imageKey("g_cover", "r"), new Blob(["render"]));
    await paint(<GarmentImg garment={piece()} thumb={false} separate />);
    expect(document.querySelector("[data-garment-img] img")?.getAttribute("src")).toBe(
      imageKey("g_cover", "r"),
    );
    await paint(<GarmentTile garment={piece()} />);
    expect(document.querySelector("[data-garment-img] img")?.getAttribute("src")).toBe(
      imageKey("g_cover", "r"),
    );
  });
});
