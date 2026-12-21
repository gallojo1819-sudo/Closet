/**
 * @vitest-environment happy-dom
 *
 * Keystroke cost of the piece sheet. Logs render counts and milliseconds.
 * PROFILE_BASELINE=1 records the current sheet and does not assert the fix.
 */
import { Profiler, type ProfilerOnRenderCallback } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GarmentDetailSheet } from "@/components/closet/detail";
import { setSheetRenderSink } from "@/lib/sheet-profile";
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

describe("piece sheet typing", () => {
  let root: Root | null = null;
  const prev = useCloset.getState().garments;
  const prevUpdate = useCloset.getState().updateGarment;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    setSheetRenderSink(null);
    useCloset.setState({ garments: prev, updateGarment: prevUpdate });
  });

  it("logs keystroke and blur cost for Name and Make", async () => {
    const shirt = piece();
    const calls: unknown[][] = [];
    useCloset.setState({
      garments: [shirt],
      updateGarment: ((...args: unknown[]) => {
        calls.push(args);
        return prevUpdate(...(args as Parameters<typeof prevUpdate>));
      }) as typeof prevUpdate,
    });
    const counts = new Map<string, number>();
    setSheetRenderSink((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
    const profile: { id: string; actual: number; phase: string }[] = [];
    const onRender: ProfilerOnRenderCallback = (id, phase, actualDuration) => {
      profile.push({ id, actual: actualDuration, phase });
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <Profiler id="sheet" onRender={onRender}>
          <GarmentDetailSheet garment={shirt} onClose={() => {}} />
        </Profiler>,
      );
    });
    counts.clear();
    profile.length = 0;
    calls.length = 0;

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
    const nameDuring = {
      calls: calls.length,
      counts: Object.fromEntries(counts),
      profile: profile.map((row) => ({ ...row })),
      maxMs: Math.max(...nameTimes),
      meanMs: nameTimes.reduce((a, b) => a + b, 0) / nameTimes.length,
    };
    counts.clear();
    profile.length = 0;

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
    const makeDuring = {
      calls: calls.length,
      counts: Object.fromEntries(counts),
      profile: profile.map((row) => ({ ...row })),
      maxMs: Math.max(...makeTimes),
      meanMs: makeTimes.reduce((a, b) => a + b, 0) / makeTimes.length,
    };

    const blurStart = performance.now();
    await act(async () => {
      name!.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
      name!.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      make!.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
      make!.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    const blurMs = performance.now() - blurStart;
    const report = {
      nameDuring,
      makeDuring,
      blurMs,
      callsAfterBlur: calls.length,
      nameMax4x: nameDuring.maxMs * 4,
      makeMax4x: makeDuring.maxMs * 4,
    };
    console.log(`PIECE_SHEET_PROFILE ${JSON.stringify(report)}`);

    expect(nameDuring.calls).toBe(0);
    expect(nameDuring.counts.sheet ?? 0).toBe(0);
    expect(nameDuring.counts.name ?? 0).toBeGreaterThan(0);
    expect(makeDuring.counts.sheet ?? 0).toBe(0);
    expect(makeDuring.counts.make ?? 0).toBeGreaterThan(0);
    expect(nameDuring.maxMs * 4).toBeLessThan(50);
    expect(makeDuring.maxMs * 4).toBeLessThan(50);
    expect(calls.length).toBe(2);
  });

  it("writes the store once after 400ms idle, not on each key", async () => {
    const shirt = piece();
    const calls: unknown[][] = [];
    useCloset.setState({
      garments: [shirt],
      updateGarment: ((...args: unknown[]) => {
        calls.push(args);
        return prevUpdate(...(args as Parameters<typeof prevUpdate>));
      }) as typeof prevUpdate,
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<GarmentDetailSheet garment={shirt} onClose={() => {}} />);
    });
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    expect(name).toBeTruthy();
    let text = name!.value;
    for (const ch of " idle") {
      text += ch;
      await act(async () => {
        setInput(name!, text);
      });
    }
    expect(calls.length).toBe(0);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 450));
    });
    expect(calls.length).toBe(1);
    await act(async () => {
      name!.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
      name!.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    expect(calls.length).toBe(1);
  });

  it("stored synonyms light a tile and do not write the garment", async () => {
    const cases: { category: "top" | "outerwear"; stored: string; tile: string }[] = [
      { category: "top", stored: "oxford shirt", tile: "oxford" },
      { category: "top", stored: "t-shirt", tile: "tee" },
      { category: "top", stored: "flannel shirt", tile: "flannel" },
      { category: "top", stored: "half-zip sweater", tile: "half-zip sweater" },
      { category: "top", stored: "button-up", tile: "shirt" },
      { category: "outerwear", stored: "bomber jacket", tile: "bomber" },
    ];
    for (const item of cases) {
      const shirt = { ...piece(), category: item.category, subtype: item.stored };
      const calls: unknown[][] = [];
      useCloset.setState({
        garments: [shirt],
        updateGarment: ((...args: unknown[]) => {
          calls.push(args);
          return prevUpdate(...(args as Parameters<typeof prevUpdate>));
        }) as typeof prevUpdate,
      });
      const host = document.createElement("div");
      document.body.appendChild(host);
      const local = createRoot(host);
      await act(async () => {
        local.render(<GarmentDetailSheet garment={shirt} onClose={() => {}} />);
      });
      expect(calls, item.stored).toEqual([]);
      expect(document.querySelector(`[data-type-subtype="${item.tile}"]`)?.getAttribute("aria-pressed")).toBe("true");
      await act(async () => {
        local.unmount();
      });
    }
  });
});
