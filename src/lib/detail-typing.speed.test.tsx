/**
 * @vitest-environment happy-dom
 *
 * Piece-sheet typing wall-clock budget. Same cap as before: max keystroke × 4 < 50 ms.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GarmentDetailSheet } from "@/components/closet/detail";
import { useCloset } from "@/lib/store";
import type { Garment } from "@/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/lib/ai", () => ({
  describeCover: vi.fn(),
  readAiStatus: vi.fn(async () => ({ print: false, chat: false })),
  recolorCover: vi.fn(),
  tagGarment: vi.fn(),
}));

function piece(): Garment {
  return {
    id: "g_type_lag",
    name: "Navy oxford",
    category: "top",
    subtype: "oxford",
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "point collar",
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
  };
}

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
    "value",
  );
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("piece sheet typing speed", () => {
  let root: Root | null = null;
  const prev = useCloset.getState().garments;
  const prevUpdate = useCloset.getState().updateGarment;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    useCloset.setState({ garments: prev, updateGarment: prevUpdate });
  });

  it("logs keystroke and blur cost for Name and Make", async () => {
    const shirt = piece();
    useCloset.setState({ garments: [shirt] });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<GarmentDetailSheet garment={shirt} onClose={() => {}} />);
    });
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    const make = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Style / make"]');
    expect(name).toBeTruthy();
    expect(make).toBeTruthy();

    const nameTimes: number[] = [];
    let text = name!.value;
    for (const ch of " cream cable knit extended waist") {
      text += ch;
      const t0 = performance.now();
      await act(async () => {
        setInput(name!, text);
      });
      nameTimes.push(performance.now() - t0);
    }
    const makeTimes: number[] = [];
    let notes = make!.value;
    for (const ch of " side buckle, extended waist") {
      notes += ch;
      const t0 = performance.now();
      await act(async () => {
        setInput(make!, notes);
      });
      makeTimes.push(performance.now() - t0);
    }
    const nameMax = Math.max(...nameTimes);
    const makeMax = Math.max(...makeTimes);
    console.log(`PIECE_SHEET_SPEED nameMax ${nameMax.toFixed(2)} makeMax ${makeMax.toFixed(2)}`);
    expect(nameMax * 4).toBeLessThan(50);
    expect(makeMax * 4).toBeLessThan(50);
  });
});
