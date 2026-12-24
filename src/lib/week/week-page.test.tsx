/**
 * @vitest-environment happy-dom
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeekPage } from "@/components/week/week-page";
import { useCloset } from "../store.ts";
import type { Garment } from "../types.ts";
import { WEEK_EMPTY_INPUT, WEEK_LOADING } from "./copy.ts";
import type { DayWeatherResult } from "./day-weather.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const lookup = vi.hoisted(() => ({
  impl: async (_input: { data: { city: string; date: string } }): Promise<DayWeatherResult> => ({
    ok: false,
    reason: "unavailable",
  }),
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
}));

vi.mock("@/lib/week/day-weather-fn", () => ({
  getDayWeather: (input: { data: { city: string; date: string } }) => lookup.impl(input),
  getWeekForecast: async () => ({ ok: false, reason: "unavailable" }),
}));

function piece(id: string, name: string, category: Garment["category"], subtype: string): Garment {
  return {
    id,
    name,
    category,
    subtype,
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["fall", "winter", "spring", "summer"],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-09-12T12:00:00.000Z",
  };
}

const CLOSET: Garment[] = [
  piece("g_week_top", "navy oxford", "top", "oxford"),
  piece("g_week_bottom", "grey trousers", "bottom", "trousers"),
  piece("g_week_shoe", "brown loafers", "footwear", "loafers"),
];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function forecastOk(): DayWeatherResult {
  return {
    ok: true,
    place: "New York",
    days: [
      {
        date: "2026-12-24",
        source: "forecast",
        weather: { f: 48, label: "Clear", code: 0, highF: 48, measured: true },
        lowF: 39,
      },
    ],
  };
}

function setInput(el: HTMLInputElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function waitFor(pred: () => boolean, label: string) {
  const began = Date.now();
  while (Date.now() - began < 10_000) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    if (pred()) return;
  }
  throw new Error(`${label}: ${(document.body.textContent ?? "").slice(0, 400)}`);
}

describe("week page", () => {
  it("registers the route, keeps four bottom tabs, and adds Week to the top bar", () => {
    const route = readFileSync("src/routes/week.tsx", "utf8");
    const page = readFileSync("src/components/week/week-page.tsx", "utf8");
    const panel = readFileSync("src/components/week/occasion-panel.tsx", "utf8");
    const weekPanel = readFileSync("src/components/week/week-panel.tsx", "utf8");
    const copy = readFileSync("src/lib/week/copy.ts", "utf8");
    const bottom = readFileSync("src/components/shell/bottom-nav.tsx", "utf8");
    const top = readFileSync("src/components/shell/top-bar.tsx", "utf8");
    const today = readFileSync("src/routes/index.tsx", "utf8");
    const account = readFileSync("src/components/shell/account-chip.tsx", "utf8");
    expect(route).toContain('createFileRoute("/week")');
    expect(bottom).toContain("grid-cols-4");
    expect(bottom).not.toContain("/week");
    expect(top).toContain('to: "/week"');
    expect(today).toContain('to="/week"');
    expect(account).toContain('to="/week"');
    expect(page).toContain("data-week-page");
    expect(panel).toContain("data-week-input");
    expect(panel).toContain("data-week-submit");
    expect(weekPanel).toContain("data-week-panel");
    expect(weekPanel).toContain("data-week-plan");
    expect(weekPanel).toContain("data-week-replan");
    expect(copy).toContain("Your week");
    expect(weekPanel).toContain("WEEK_PLAN_TITLE");
    expect(page).toContain("try {");
    expect(page).toContain("finally {");
    const houses = /\b(Polo|Purple Label|RRL|ALD|Faloni|545|Sweet Stable|Italian summer|Italian winter|Ralph)\b/;
    expect(copy).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(panel).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(page).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(weekPanel).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(copy).not.toMatch(/\d+\s*%/);
    expect(weekPanel).not.toMatch(/\d+\s*%/);
    expect(houses.test(copy)).toBe(false);
    expect(houses.test(panel)).toBe(false);
    expect(houses.test(page)).toBe(false);
    expect(houses.test(weekPanel)).toBe(false);
    expect(bottom).toContain("grid-cols-4");
  });
});

describe("week page occasion loading", () => {
  let root: Root | null = null;
  const prev = {
    garments: useCloset.getState().garments,
    hydrated: useCloset.getState().hydrated,
    taste: useCloset.getState().taste,
    journal: useCloset.getState().journal,
    drop: useCloset.getState().drop,
  };

  beforeEach(() => {
    useCloset.setState({
      garments: CLOSET,
      hydrated: true,
      journal: [],
      drop: null,
    });
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
    useCloset.setState(prev);
  });

  async function mount() {
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<WeekPage />);
    });
    await waitFor(() => Boolean(document.querySelector("[data-week-input]")), "week page mounted");
  }

  function input() {
    return document.querySelector<HTMLInputElement>("[data-week-input]")!;
  }

  function submit() {
    document.querySelector<HTMLButtonElement>("[data-week-submit]")!.click();
  }

  function loadingShown() {
    return Boolean(document.querySelector("[data-week-loading]")) || (document.body.textContent ?? "").includes(WEEK_LOADING);
  }

  it("empty submit during a lookup still lets loading clear", async () => {
    const pending = deferred<DayWeatherResult>();
    lookup.impl = async () => pending.promise;
    await mount();
    await act(async () => {
      setInput(input(), "dinner");
    });
    await act(async () => {
      submit();
    });
    await waitFor(() => loadingShown(), "lookup started");
    await act(async () => {
      setInput(input(), "");
    });
    await act(async () => {
      submit();
    });
    expect(document.body.textContent).toContain(WEEK_EMPTY_INPUT);
    expect(loadingShown()).toBe(true);
    await act(async () => {
      pending.resolve(forecastOk());
    });
    await waitFor(() => !loadingShown(), "loading cleared after empty submit");
    expect(loadingShown()).toBe(false);
    expect(document.body.textContent).not.toContain(WEEK_LOADING);
  });

  it("an older non-empty result never overwrites a newer one", async () => {
    const first = deferred<DayWeatherResult>();
    const second = deferred<DayWeatherResult>();
    let calls = 0;
    lookup.impl = async () => {
      calls += 1;
      return calls === 1 ? first.promise : second.promise;
    };
    await mount();
    await act(async () => {
      setInput(input(), "dinner");
    });
    await act(async () => {
      submit();
    });
    await waitFor(() => loadingShown(), "first lookup started");
    await act(async () => {
      setInput(input(), "weekend");
    });
    await act(async () => {
      submit();
    });
    await act(async () => {
      first.resolve(forecastOk());
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(document.querySelector("[data-week-readback]")?.textContent ?? "").not.toMatch(/^Dinner/);
    await act(async () => {
      second.resolve(forecastOk());
    });
    await waitFor(() => Boolean(document.querySelector("[data-week-readback]")), "newer result shown");
    expect(document.querySelector("[data-week-readback]")?.textContent ?? "").toMatch(/Weekend/);
    expect(loadingShown()).toBe(false);
  });

  it("a thrown lookup still clears loading", async () => {
    lookup.impl = async () => {
      throw new Error("offline");
    };
    await mount();
    await act(async () => {
      setInput(input(), "dinner");
    });
    await act(async () => {
      submit();
    });
    await waitFor(() => !loadingShown() && Boolean(document.querySelector("[data-week-readback], [data-week-reason]")), "thrown lookup settled");
    expect(loadingShown()).toBe(false);
    expect(document.body.textContent).not.toContain(WEEK_LOADING);
  });
});
