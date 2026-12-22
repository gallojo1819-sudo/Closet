/**
 * Buy-check page: mocked tag, no closet writes.
 */
import "../sheet-test-dom.ts";

class FakeIO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { IntersectionObserver: typeof FakeIO }).IntersectionObserver = FakeIO;
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuyCheckPage } from "@/components/buy-check/buy-check-page";
import { findButton, hostElement, type NodeEl } from "../sheet-test-dom.ts";
import { liveSnapshot } from "../__fixtures__/snapshot.ts";
import { useCloset } from "../store.ts";
import type { Garment } from "../types.ts";
import { CHECKING, SKIP_HEADLINE, TAKE_PHOTO, CHOOSE_PHOTO } from "./copy.ts";
import { jobKeyOf } from "./overlap.ts";

const JPEG =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

const tagGarment = vi.fn();
const classifyScan = vi.fn();
const putImage = vi.fn();
const addGarment = vi.fn();

vi.mock("@/lib/ai", () => ({
  tagGarment: (...args: unknown[]) => tagGarment(...args),
  classifyScan: (...args: unknown[]) => classifyScan(...args),
}));

vi.mock("@/lib/ingest", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/ingest")>();
  return {
    ...orig,
    shrinkFile: async () => ({ dataUrl: JPEG, objectUrl: "blob:buy" }),
  };
});

vi.mock("@/lib/scan", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/scan")>();
  return {
    ...orig,
    cropToBox: async () => JPEG,
  };
});

vi.mock("@/lib/images", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/images")>();
  return {
    ...orig,
    putImage: (...args: unknown[]) => putImage(...args),
  };
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => async () => {},
  Link: ({ children }: { children: unknown }) => children,
  createFileRoute: () => (opts: unknown) => opts,
}));

const store = new Map<string, string>();

function installStorage() {
  const local = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: local });
  Object.defineProperty(window, "localStorage", { configurable: true, value: local });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: local });
}

function snapshotStorage(): string {
  return JSON.stringify([...store.entries()].sort());
}

function navyRack(): Garment[] {
  const base = liveSnapshot.find((g) => g.id === "g_d1awqw83gd3c")!;
  return [
    { ...base, id: "g_navy_knit_a" },
    { ...base, id: "g_navy_knit_b", name: "navy crewneck sweater" },
    { ...base, id: "g_navy_knit_c", name: "navy cardigan", subtype: "cardigan" },
    ...liveSnapshot.filter((g) => jobKeyOf(g).kind !== "knit" || jobKeyOf(g).color !== "navy"),
  ];
}

function walk(node: NodeEl, visit: (node: NodeEl) => void) {
  visit(node);
  for (const child of node.childNodes) walk(child, visit);
}

function findInput(root: NodeEl, label: string): NodeEl | null {
  let found: NodeEl | null = null;
  walk(root, (node) => {
    if (node.nodeName === "INPUT" && node.getAttribute("aria-label") === label) found = node;
  });
  return found;
}

async function fireFile(input: NodeEl, file: File) {
  const event = {
    type: "change",
    bubbles: true,
    cancelable: true,
    target: Object.assign(input, { files: [file], value: "piece.jpg" }),
    currentTarget: input,
    preventDefault() {},
    stopPropagation() {},
  };
  const path: NodeEl[] = [input];
  while (path[path.length - 1]?.parentNode) path.push(path[path.length - 1]!.parentNode!);
  for (const node of path) {
    for (const fn of [...(node.listeners.get("change") ?? [])]) fn(event as never);
  }
}

async function waitFor(root: NodeEl, pred: () => boolean) {
  const began = Date.now();
  while (Date.now() - began < 20_000) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    if (pred()) return;
  }
  throw new Error(`page never settled: ${(root.textContent ?? "").slice(0, 400)}`);
}

describe("buy check page", () => {
  beforeEach(() => {
    installStorage();
    store.set("closet.v6", '{"state":{"garments":[]},"version":0}');
    store.set("closet_meta", "keep");
    tagGarment.mockReset();
    classifyScan.mockReset();
    putImage.mockReset();
    addGarment.mockReset();
    tagGarment.mockResolvedValue({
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
    });
    useCloset.setState({
      hydrated: true,
      garments: navyRack(),
      addGarment: addGarment as never,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });


  it("opens with take and choose, then a skip result, and writes nothing", async () => {
    const before = snapshotStorage();
    const count = useCloset.getState().garments.length;
    const host = hostElement();
    const root = createRoot(host as unknown as Element);
    await act(async () => {
      root.render(createElement(BuyCheckPage));
    });
    expect(host.textContent).toContain("Should I buy this?");
    expect(findButton(host, TAKE_PHOTO)).toBeTruthy();
    expect(findButton(host, CHOOSE_PHOTO)).toBeTruthy();
    const input = findInput(host, "Choose from Photos");
    expect(input).toBeTruthy();
    const file = new File([new Uint8Array([1, 2, 3])], "knit.jpg", { type: "image/jpeg" });
    await act(async () => {
      await fireFile(input!, file);
    });
    await waitFor(
      host,
      () =>
        (host.textContent ?? "").includes(SKIP_HEADLINE) &&
        (host.textContent ?? "").includes("outfits it makes with clothes you own"),
    );
    expect(host.textContent).toContain(SKIP_HEADLINE);
    expect(host.textContent).toContain("You already have 3 navy knits that do this job.");
    expect(host.textContent).not.toContain("Hidden Maker");
    let shown = host.textContent ?? "";
    for (const g of navyRack()) shown = shown.split(g.name).join(" ");
    shown = shown.replace(/screenshot/gi, "");
    expect(shown).not.toMatch(/\d+\s*%|score|rating|grade|stars?|\/5\b/i);
    expect(putImage).not.toHaveBeenCalled();
    expect(addGarment).not.toHaveBeenCalled();
    expect(useCloset.getState().garments.length).toBe(count);
    expect(snapshotStorage()).toBe(before);
    expect(store.get("closet.v6")).toBe('{"state":{"garments":[]},"version":0}');
  });

  it("shows the picker for a multi-item photo", async () => {
    tagGarment.mockResolvedValue({
      ok: true,
      name: "outfit",
      category: "top",
      subtype: "shirt",
      colors: ["navy"],
      material: "cotton",
      brand: "",
      fit: "regular",
      formality: 3,
      warmth: 2,
      count: 2,
      person: true,
    });
    classifyScan.mockResolvedValue({
      ok: true,
      kind: "worn",
      reason: "two",
      pieces: [],
      boxes: [
        { id: "a", name: "Polo", chip: "Polo", category: "top", slot: "top", box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } },
        { id: "b", name: "Chinos", chip: "Chinos", category: "bottom", slot: "bottom", box: { x: 0.5, y: 0.4, w: 0.3, h: 0.4 } },
      ],
    });
    const host = hostElement();
    const root = createRoot(host as unknown as Element);
    await act(async () => {
      root.render(createElement(BuyCheckPage));
    });
    const input = findInput(host, "Choose from Photos");
    await act(async () => {
      await fireFile(input!, new File([new Uint8Array([1])], "look.jpg", { type: "image/jpeg" }));
    });
    await waitFor(host, () => (host.textContent ?? "").includes("Which piece are you checking?"));
    expect(host.textContent).toContain("Polo");
    expect(host.textContent).toContain("Chinos");
  });

  it("pins the closet entry, nav counts, and the add handoff", () => {
    const closet = readFileSync(new URL("../../routes/closet.tsx", import.meta.url), "utf8");
    const bottom = readFileSync(new URL("../../components/shell/bottom-nav.tsx", import.meta.url), "utf8");
    const top = readFileSync(new URL("../../components/shell/top-bar.tsx", import.meta.url), "utf8");
    const studio = readFileSync(new URL("../../components/add/studio.tsx", import.meta.url), "utf8");
    const page = readFileSync(new URL("../../components/buy-check/buy-check-page.tsx", import.meta.url), "utf8");
    const bought = readFileSync(new URL("../../components/buy-check/bought-photo.tsx", import.meta.url), "utf8");
    expect(closet).toContain("Should I buy this?");
    expect(closet).toContain('to="/buy-check"');
    expect(closet.includes("writeStylistPage")).toBe(false);
    expect(bottom).toContain("grid-cols-4");
    expect(bottom).not.toContain("buy-check");
    expect(top).not.toContain("buy-check");
    expect(studio).toContain("<BoughtPhoto onAdd={takeCameraShot} />");
    expect(bought).toContain("onAdd(photo)");
    expect(bought.includes("takeCameraShot")).toBe(false);
    expect(page.includes("addGarment")).toBe(false);
    expect(page.includes("putImage")).toBe(false);
    expect(page).not.toMatch(/https?:\/\//);
    const copy = readFileSync(new URL("./copy.ts", import.meta.url), "utf8");
    expect(copy.replace(/screenshot/gi, "")).not.toMatch(/\d+\s*%|score|rating|grade|stars?|\/5\b/i);
  });
});
