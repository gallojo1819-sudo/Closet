/**
 * R10 Lookbook speed. The golden must match the 2026-11-14 page on weekend,
 * weekday and out. Re-recorded Dec 9 2026 when photo-checked id corrections
 * changed which pieces dress (garment-read.ts); the clock and the fixture are
 * the same. The bench case is off unless CLOSET_BENCH=1, so CI time
 * stays put; VERIFY runs it with BASE_MS from the base rowWays sum.
 */
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Occasion } from "./types.ts";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), {
  parentURL: import.meta.url,
});

const { benchPage } = await import("./__fixtures__/lookbook-bench.ts");

const GOLDEN_URL = new URL("./__fixtures__/lookbook-golden-2026-11-14.json", import.meta.url);
const OCCASIONS = ["weekend", "weekday", "out"] as const satisfies readonly Occasion[];

type GoldenPage = { week: string[][]; rows: { id: string; title: string; looks: string[][] }[] };

describe("lookbook speed", () => {
  it("matches the 2026-11-14 golden on weekend, weekday and out", () => {
    const golden = JSON.parse(readFileSync(GOLDEN_URL, "utf8")) as Record<Occasion, GoldenPage>;
    for (const occasion of OCCASIONS) {
      const page = benchPage(occasion);
      assert.deepEqual({ week: page.week, rows: page.rows }, golden[occasion], occasion);
    }
  });
});
