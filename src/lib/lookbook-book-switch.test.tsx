/**
 * A return to a chapter already dressed does not post the engine again.
 * Nov 14 closet, no network. The inline fallback is the worker's same job.
 */
import "./sheet-test-dom.ts";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as detectors from "@/lib/detectors";
import * as rotation from "@/lib/rotation";
import { clearAllBooks } from "@/lib/lookbook-book-cache";
import { LookbookPage } from "@/routes/lookbook";
import { findButton, hostElement, type NodeEl } from "./sheet-test-dom.ts";
import { emptyTaste } from "./taste.ts";
import { useCloset } from "./store.ts";
import { livePool } from "./rack.ts";
import type { Garment } from "./types.ts";

const win = window as unknown as {
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  sessionStorage: Storage;
  matchMedia: (q: string) => { matches: boolean };
  scrollTo: () => void;
  requestIdleCallback?: undefined;
};

const store = new Map<string, string>();
win.setTimeout = globalThis.setTimeout.bind(globalThis);
win.clearTimeout = globalThis.clearTimeout.bind(globalThis);
win.scrollTo = () => {};
win.matchMedia = () => ({ matches: false });
win.sessionStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => {
    store.set(key, String(value));
  },
  removeItem: (key) => {
    store.delete(key);
  },
  clear: () => store.clear(),
  key: () => null,
  length: 0,
};

const closet = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8")) as Garment[],
);

function walk(node: NodeEl, visit: (node: NodeEl) => void) {
  visit(node);
  for (const child of node.childNodes) walk(child, visit);
}

function statusOf(root: NodeEl): string | null {
  let found: string | null = null;
  walk(root, (node) => {
    const status = node.getAttribute?.("data-book-status");
    if (status) found = status;
  });
  return found;
}

async function waitSettled(root: NodeEl) {
  const start = Date.now();
  while (Date.now() - start < 180_000) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    const status = statusOf(root);
    if (status === "ready" || status === "empty") return status;
  }
  throw new Error(`book never settled: ${(root.textContent ?? "").slice(0, 400)}`);
}

describe("a return visit does not dress again", () => {
  afterEach(() => {
    clearAllBooks();
    vi.restoreAllMocks();
  });

  it("streetwear, then preppy, then streetwear adds no engine calls", async () => {
    const week = vi.spyOn(detectors, "weekRotationRow");
    const detect = vi.spyOn(detectors, "visibleDetectors");
    const rows = vi.spyOn(detectors, "rowWays");
    const turn = vi.spyOn(rotation, "advanceRotation");
    useCloset.setState({
      hydrated: true,
      garments: closet,
      looks: Array.from({ length: 7 }, (_, i) => ({
        id: `frozen_${i}`,
        name: "Saved",
        occasion: "weekday",
        garmentIds: [],
        source: "ai" as const,
        lookbook: true,
        createdAt: "2026-11-14T00:00:00.000Z",
      })),
      taste: emptyTaste(),
      drop: {
        date: "2026-11-14",
        garmentIds: [],
        worn: false,
        occasion: "streetwear",
        weather: { f: 58, label: "Mild", code: 2, measured: true, highF: 58, wet: false, windy: false },
      },
      journal: [],
      messages: [],
      avoid: {},
    });
    const host = hostElement();
    const root = createRoot(host as unknown as Element);
    await act(async () => {
      root.render(createElement(LookbookPage));
    });
    const fall = findButton(host, "Fall");
    expect(fall).toBeTruthy();
    await act(async () => {
      fall!.click();
    });
    await waitSettled(host);
    const street = {
      week: week.mock.calls.length,
      detect: detect.mock.calls.length,
      rows: rows.mock.calls.length,
      turn: turn.mock.calls.length,
    };
    expect(street.week).toBeGreaterThan(0);
    expect(street.detect).toBeGreaterThan(0);
    expect(street.rows).toBeGreaterThan(0);
    expect(street.turn).toBeGreaterThan(0);

    const preppy = findButton(host, "Preppy");
    expect(preppy).toBeTruthy();
    await act(async () => {
      preppy!.click();
    });
    await waitSettled(host);
    const afterPreppy = {
      week: week.mock.calls.length - street.week,
      detect: detect.mock.calls.length - street.detect,
      rows: rows.mock.calls.length - street.rows,
      turn: turn.mock.calls.length - street.turn,
    };
    expect(afterPreppy.week).toBe(1);
    expect(afterPreppy.detect).toBe(1);
    expect(afterPreppy.rows).toBe(1);
    expect(afterPreppy.turn).toBeGreaterThan(0);

    const back = findButton(host, "Streetwear");
    expect(back).toBeTruthy();
    await act(async () => {
      back!.click();
    });
    await waitSettled(host);
    expect(week.mock.calls.length - street.week - afterPreppy.week).toBe(0);
    expect(detect.mock.calls.length - street.detect - afterPreppy.detect).toBe(0);
    expect(rows.mock.calls.length - street.rows - afterPreppy.rows).toBe(0);
    expect(turn.mock.calls.length - street.turn - afterPreppy.turn).toBe(0);
    root.unmount();
  }, 180_000);
});
