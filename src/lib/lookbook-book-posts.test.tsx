/**
 * The chapter cache gates the engine post. A return visit posts nothing.
 * A new garment list drops every cached chapter. Nov 14 closet, no network.
 */
import "./sheet-test-dom.ts";
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as engineClient from "@/lib/engine-client";
import { bookCacheSize, clearAllBooks, getBook, putBook } from "@/lib/lookbook-book-cache";
import { LookbookPage } from "@/routes/lookbook";
import { findButton, hostElement, type NodeEl } from "./sheet-test-dom.ts";
import { emptyTaste } from "./taste.ts";
import { useCloset } from "./store.ts";
import { livePool } from "./rack.ts";
import type { EngineJob } from "./engine-jobs.ts";
import type { Garment } from "./types.ts";

const win = window as unknown as {
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  sessionStorage: Storage;
  matchMedia: (q: string) => { matches: boolean };
  scrollTo: () => void;
};

const memory = new Map<string, string>();
win.setTimeout = globalThis.setTimeout.bind(globalThis);
win.clearTimeout = globalThis.clearTimeout.bind(globalThis);
win.scrollTo = () => {};
win.matchMedia = () => ({ matches: false });
win.sessionStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, String(value));
  },
  removeItem: (key) => {
    memory.delete(key);
  },
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
};

const closet = livePool(
  JSON.parse(readFileSync(new URL("./__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8")) as Garment[],
);

const frozen = Array.from({ length: 7 }, (_, i) => ({
  id: `frozen_${i}`,
  name: "Saved",
  occasion: "weekday",
  garmentIds: [] as string[],
  source: "ai" as const,
  lookbook: true,
  createdAt: "2026-11-14T00:00:00.000Z",
}));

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

function dressPosts(spy: { mock: { calls: unknown[][] } }): number {
  return spy.mock.calls.filter((call) => {
    const kind = (call[0] as EngineJob).kind;
    return kind === "dressWeek" || kind === "ideaRows";
  }).length;
}

describe("the cache gates the engine post", () => {
  afterEach(() => {
    clearAllBooks();
    vi.restoreAllMocks();
  });

  it("a return visit posts no dressWeek or ideaRows", async () => {
    const posts = vi.spyOn(engineClient, "runInEngine");
    useCloset.setState({
      hydrated: true,
      garments: closet,
      looks: frozen,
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
    await act(async () => {
      findButton(host, "Fall")!.click();
    });
    await waitSettled(host);
    const street = dressPosts(posts);

    await act(async () => {
      findButton(host, "Preppy")!.click();
    });
    await waitSettled(host);
    const preppy = dressPosts(posts) - street;
    expect(preppy).toBe(2);

    await act(async () => {
      findButton(host, "Streetwear")!.click();
    });
    await waitSettled(host);
    expect(dressPosts(posts) - street - preppy).toBe(0);
    root.unmount();
  }, 180_000);

  it("a new garment list clears every cached chapter", async () => {
    putBook("sentinel", { week: [], ways: [], shown: [], book: [], unpairable: [] });
    useCloset.setState({
      hydrated: true,
      garments: closet,
      looks: frozen,
      taste: emptyTaste(),
      drop: null,
      journal: [],
      messages: [],
      avoid: {},
    });
    const host = hostElement();
    const root = createRoot(host as unknown as Element);
    await act(async () => {
      root.render(createElement(LookbookPage));
    });
    expect(getBook("sentinel")).not.toBeNull();
    const edited = closet.map((g) => ({ ...g }));
    await act(async () => {
      useCloset.setState({ garments: edited });
    });
    expect(getBook("sentinel")).toBeNull();
    /* The new closet may already have cached its own chapter. The sentinel is gone. */
    expect(bookCacheSize()).toBeLessThanOrEqual(1);
    root.unmount();
  });
});
