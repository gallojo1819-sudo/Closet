/**
 * closet.v6 writes are debounced. The key stays closet.v6. A closed gate writes nothing.
 * Fake storage only. Does not touch a real closet.
 */
import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const writes: string[] = [];
const hideFns: Array<() => void> = [];
let visibility: DocumentVisibilityState = "visible";

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: () => null,
    setItem: (key: string, value: string) => {
      if (key === "closet.v6") writes.push(value);
    },
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    get visibilityState() {
      return visibility;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  },
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    addEventListener: (type: string, fn: () => void) => {
      if (type === "visibilitychange" || type === "pagehide") hideFns.push(fn);
    },
    removeEventListener: () => {},
  },
});

const { openPersistGate, persistGate } = await import("./store-persist.ts");
const { useCloset } = await import("./store.ts");
import type { Garment } from "./types.ts";

function piece(): Garment {
  return {
    id: "g_persist",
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
    createdAt: "2026-10-23T16:40:00.000Z",
  };
}

describe("persist debounce", () => {
  it("five edits inside 300ms write closet.v6 once, and a closed gate writes nothing", async () => {
    const prev = useCloset.getState().garments;
    const gate = persistGate.open;
    try {
      persistGate.open = false;
      writes.length = 0;
      useCloset.setState({ garments: [piece()] });
      useCloset.getState().updateGarment("g_persist", { notes: "closed" });
      await new Promise((resolve) => setTimeout(resolve, 350));
      assert.equal(writes.length, 0);

      openPersistGate();
      writes.length = 0;
      for (let i = 0; i < 5; i += 1) {
        useCloset.getState().updateGarment("g_persist", { notes: `note ${i}` });
      }
      assert.equal(writes.length, 0);
      await new Promise((resolve) => setTimeout(resolve, 350));
      assert.equal(writes.length, 1);
      const saved = JSON.parse(writes[0] ?? "{}") as { state?: { garments?: Garment[] } };
      assert.equal(saved.state?.garments?.find((item) => item.id === "g_persist")?.notes, "note 4");

      writes.length = 0;
      useCloset.getState().updateGarment("g_persist", { notes: "hidden" });
      visibility = "hidden";
      for (const fn of hideFns) fn();
      assert.equal(writes.length, 1);
      visibility = "visible";
    } finally {
      persistGate.open = gate;
      useCloset.setState({ garments: prev });
    }
  });
});
