/**
 * @vitest-environment happy-dom
 *
 * The piece sheet's fit chips. One tap sets the fit, marks it manual, and the
 * store's persist payload keeps it. No model call, and nothing is written to disk.
 */
import { act } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GarmentDetailSheet } from "@/components/closet/detail";
import { packPersist, unpackPersist } from "./store-persist.ts";
import { useCloset } from "./store.ts";
import type { Garment } from "./types.ts";

vi.mock("@/lib/ai", () => ({
  describeCover: vi.fn(),
  readAiStatus: vi.fn(async () => ({ print: false, chat: false })),
  recolorCover: vi.fn(),
  tagGarment: vi.fn(),
}));

function piece(partial: Partial<Garment> & Pick<Garment, "id" | "name" | "category">): Garment {
  return {
    subtype: "",
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-10-23T16:40:00.000Z",
    ...partial,
  };
}

function pressed(value: string): boolean {
  const tag = document.querySelector(`[data-fit-value="${value}"]`);
  return tag?.getAttribute("aria-pressed") === "true";
}

describe("fit chips", () => {
  let root: Root | null = null;
  const prev = useCloset.getState().garments;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    useCloset.setState({ garments: prev });
  });

  it("shows four chips at the sheet, and one tap sets a manual fit that survives the persist payload", async () => {
    const shirt = piece({ id: "g_fit_chip", name: "Navy oxford", category: "top", subtype: "oxford" });
    useCloset.setState({ garments: [shirt] });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<GarmentDetailSheet garment={shirt} onClose={() => {}} />);
    });
    const row = document.querySelector("[data-fit-row]");
    expect(row).toBeTruthy();
    expect(row?.textContent).toContain("Slim");
    expect(row?.textContent).toContain("Regular");
    expect(row?.textContent).toContain("Relaxed");
    expect(row?.textContent).toContain("Oversized");
    expect(pressed("regular")).toBe(true);
    for (const button of document.querySelectorAll("[data-fit-value]")) {
      expect(button.className).toContain("min-h-11");
    }
    expect(document.querySelector('[data-fit-value="regular"]')?.className).toContain("border-ink");

    const shoe = piece({ id: "g_shoe_chip", name: "Brown loafers", category: "footwear", subtype: "loafers" });
    await act(async () => {
      root?.render(<GarmentDetailSheet garment={shoe} onClose={() => {}} />);
    });
    expect(document.querySelector("[data-fit-row]")).toBeNull();

    await act(async () => {
      root?.render(<GarmentDetailSheet garment={shirt} onClose={() => {}} />);
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-fit-value="oversized"]')?.click();
    });
    const saved = useCloset.getState().garments.find((g) => g.id === shirt.id);
    expect(saved?.fit).toBe("oversized");
    expect(saved?.fitSource).toBe("manual");
    expect(saved?.oversized).toBe(true);

    const packed = packPersist({
      garments: useCloset.getState().garments,
      looks: [],
      journal: [],
      avoid: {},
      drop: null,
      refPhoto: null,
      refPhotoBackup: null,
      messages: [],
    });
    const again = unpackPersist(packed);
    const reloaded = again?.garments.find((g) => g.id === shirt.id);
    expect(reloaded?.fit).toBe("oversized");
    expect(reloaded?.fitSource).toBe("manual");
    expect(reloaded?.oversized).toBe(true);

    await act(async () => {
      root?.render(<GarmentDetailSheet garment={saved!} onClose={() => {}} />);
    });
    expect(pressed("oversized")).toBe(true);
    expect(document.querySelector('[data-fit-value="oversized"]')?.className).toContain("border-ink");

    const seeded = piece({ id: "g_d1awqw83gd3c", name: "navy sweater", category: "top", subtype: "sweater" });
    await act(async () => {
      root?.render(<GarmentDetailSheet garment={seeded} onClose={() => {}} />);
    });
    expect(pressed("oversized")).toBe(true);

    const trousers = piece({ id: "g_fit_bottom", name: "Grey trousers", category: "bottom", subtype: "trousers" });
    useCloset.setState({ garments: [shirt, trousers] });
    await act(async () => {
      root?.render(<GarmentDetailSheet garment={trousers} onClose={() => {}} />);
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-fit-value="oversized"]')?.click();
    });
    const bottom = useCloset.getState().garments.find((g) => g.id === trousers.id);
    expect(bottom?.fit).toBe("oversized");
    expect(bottom?.fitSource).toBe("manual");
    expect(bottom?.oversized).toBeUndefined();
  });
});
