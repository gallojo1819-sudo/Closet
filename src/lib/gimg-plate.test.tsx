/**
 * @vitest-environment happy-dom
 *
 * A 40px chip stays on the thumbnail. It does not fetch the full plate.
 */
import { act } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GarmentImg } from "@/components/closet/gimg";
import { requestCutout } from "@/lib/cloud/blobs";
import type { Garment } from "./types.ts";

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
    useUniformPhoto: () => "",
    useNearViewport: () => ({ near: true, ref: () => undefined }),
    useElementBox: () => ({
      width: (globalThis as { __cssWidth?: number }).__cssWidth ?? 40,
      height: 50,
      ref: () => undefined,
    }),
  };
});

const cutout = vi.mocked(requestCutout);

function piece(): Garment {
  return {
    id: "g_tiny",
    name: "White crew tee",
    category: "top",
    subtype: "",
    colors: ["white"],
    material: "",
    brand: "",
    notes: "",
    formality: 1,
    warmth: 1,
    seasons: [],
    imageSrc: "/garments/white-tee.jpg",
    cutoutSrc: "/garments/white-tee.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: true,
    wornOn: [],
    archived: false,
    createdAt: "2026-09-01T12:00:00.000Z",
  };
}

describe("small garment images", () => {
  let root: Root | null = null;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    cutout.mockClear();
  });

  async function mount(width: number, eager = false) {
    (globalThis as { __cssWidth?: number }).__cssWidth = width;
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<GarmentImg garment={piece()} className="size-10" eager={eager} />);
    });
  }

  it("a size-10 image does not fetch the full plate", async () => {
    await mount(40);
    expect(cutout).not.toHaveBeenCalled();
  });

  it("an eager 20px image does not fetch the full plate", async () => {
    await mount(20, true);
    expect(cutout).not.toHaveBeenCalled();
  });

  it("an eager 40px image does not fetch the full plate", async () => {
    await mount(40, true);
    expect(cutout).not.toHaveBeenCalled();
  });

  it("an unmeasured image does not fetch the full plate", async () => {
    await mount(0, true);
    expect(cutout).not.toHaveBeenCalled();
  });

  it("an eager closet tile fetches the full plate", async () => {
    await mount(169, true);
    expect(cutout).toHaveBeenCalledWith("g_tiny", "/garments/white-tee.jpg");
  });

  it("a closet tile fetches the full plate", async () => {
    await mount(169);
    expect(cutout).toHaveBeenCalledWith("g_tiny", "/garments/white-tee.jpg");
  });
});
