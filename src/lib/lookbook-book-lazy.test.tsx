/**
 * Spreads after the first stay unmounted until they are near the screen.
 * A stand-in IntersectionObserver stands in for the viewport. No network.
 */
import "./sheet-test-dom.ts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { BookView } from "@/components/closet/lookbook-book";
import { hostElement, type NodeEl } from "./sheet-test-dom.ts";
import type { Garment, StyleFamily } from "./types.ts";

type IO = {
  cb: (entries: { isIntersecting: boolean }[]) => void;
  observe: () => void;
  disconnect: () => void;
  unobserve: () => void;
};

const observers: IO[] = [];

class FakeIO {
  cb: IO["cb"];
  constructor(cb: IO["cb"]) {
    this.cb = cb;
    observers.push(this);
  }
  observe() {}
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}

(globalThis as unknown as { IntersectionObserver: typeof FakeIO }).IntersectionObserver = FakeIO;

function piece(id: string, name: string, category: Garment["category"], subtype: string, color: string): Garment {
  return {
    id,
    name,
    category,
    subtype,
    colors: [color],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: ["fall"],
    imageSrc: `https://example.com/${id}-o.jpg`,
    cutoutSrc: `https://example.com/${id}-c.jpg`,
    imageSource: "cutout",
    matteQuality: "clean",
    demo: false,
    wornOn: [],
    archived: false,
    createdAt: "2026-09-12T00:00:00.000Z",
  };
}

function look(n: number): Garment[] {
  return [
    piece(`j${n}`, "Navy blazer", "outerwear", "blazer", "navy"),
    piece(`t${n}`, "Light blue oxford", "top", "oxford", "light blue"),
    piece(`b${n}`, "Tan chinos", "bottom", "chino", "tan"),
    piece(`s${n}`, "Brown loafers", "footwear", "loafer", "brown"),
  ];
}

function walk(node: NodeEl, visit: (node: NodeEl) => void) {
  visit(node);
  for (const child of node.childNodes) walk(child, visit);
}

function garmentImgs(root: NodeEl, spread: string): number {
  let n = 0;
  walk(root, (node) => {
    if (node.getAttribute?.("data-book-spread") !== spread) return;
    walk(node, (inner) => {
      if (inner.getAttribute?.("data-garment-img") !== null && inner !== node) n += 1;
    });
  });
  return n;
}

describe("book spreads mount lazily", () => {
  it("paints spread 1 only, then the later spreads when the observer fires", async () => {
    observers.length = 0;
    const host = hostElement();
    const root = createRoot(host as unknown as Element);
    const looks = [look(1), look(2), look(3)];
    await act(async () => {
      root.render(
        createElement(BookView, {
          family: "preppy" as StyleFamily,
          seasonLabel: "Fall",
          measured: true,
          weatherF: 58,
          conditions: { wet: false, windy: false },
          looks,
          ready: true,
          weekReason: null,
          pool: looks.flat(),
          onOpen: () => {},
          onNext: () => {},
        }),
      );
    });
    expect(garmentImgs(host, "01")).toBeGreaterThan(0);
    expect(garmentImgs(host, "03")).toBe(0);
    expect(host.textContent).toContain("LOOK 01");
    expect(host.textContent).not.toContain("LOOK 03");
    await act(async () => {
      for (const io of observers) io.cb([{ isIntersecting: true }]);
    });
    expect(garmentImgs(host, "03")).toBeGreaterThan(0);
    expect(host.textContent).toContain("LOOK 03");
    root.unmount();
  });
});
