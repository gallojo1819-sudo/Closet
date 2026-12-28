/**
 * @vitest-environment happy-dom
 *
 * Piece detail shows a verified brand, hides junk, and the confirm chip has
 * Yes / Edit / Skip with no digits or percent signs.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GarmentDetailSheet } from "@/components/closet/detail";
import { offerBrandHint, resetBrandHints } from "@/lib/brand-hint";
import { useCloset } from "@/lib/store";
import type { Garment } from "@/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/lib/ai", () => ({
  describeCover: vi.fn(),
  readAiStatus: vi.fn(async () => ({ print: false, chat: false })),
  recolorCover: vi.fn(),
  tagGarment: vi.fn(),
}));

function piece(partial: Partial<Garment>): Garment {
  return {
    id: "g_brand",
    name: "Navy oxford",
    category: "top",
    subtype: "oxford",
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
    createdAt: "2026-12-28T12:00:00.000Z",
    ...partial,
  };
}

describe("piece detail brand", () => {
  let root: Root | null = null;
  const prev = useCloset.getState().garments;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    useCloset.setState({ garments: prev });
    resetBrandHints();
  });

  function mount(garment: Garment) {
    useCloset.setState({ garments: [garment] });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root?.render(<GarmentDetailSheet garment={garment} onClose={() => {}} />);
    });
    return host;
  }

  it("shows a verified brand and hides junk", () => {
    const shown = mount(piece({ brand: "Kith" }));
    expect(shown.querySelector("[data-shown-brand]")?.textContent).toBe("Kith");
    act(() => {
      root?.unmount();
    });
    const junk = mount(piece({ id: "g_junk", brand: "ART EAFH" }));
    expect(junk.querySelector("[data-shown-brand]")).toBeNull();
    expect(junk.textContent ?? "").not.toContain("ART EAFH");
  });

  it("confirm chip is plain Yes Edit Skip", () => {
    const garment = piece({ brand: "" });
    offerBrandHint(garment.id, "Kith");
    const host = mount(garment);
    const chip = host.querySelector("[data-brand-confirm]");
    expect(chip?.textContent ?? "").toContain("Looks like Kith — right?");
    expect(chip?.textContent ?? "").toContain("Yes");
    expect(chip?.textContent ?? "").toContain("Edit");
    expect(chip?.textContent ?? "").toContain("Skip");
    expect(chip?.textContent ?? "").not.toMatch(/\d|%/);
  });
});
