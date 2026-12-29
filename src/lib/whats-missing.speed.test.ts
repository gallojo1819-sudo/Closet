/**
 * Wall-clock budgets for the What's missing shell. Same caps as before:
 * 50 ms on the 157-piece closet and the no-leather rack, 10 ms for womens and both.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { whatsMissingShell } from "./whats-missing.ts";
import type { Garment } from "./types.ts";

describe("whats missing shell speed", () => {
  it("keeps the 157-piece fixture shell under its wall-clock budgets", () => {
    const closet = JSON.parse(
      readFileSync(new URL("./__fixtures__/engine-garments.json", import.meta.url), "utf8"),
    ) as Garment[];
    const shellTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      whatsMissingShell(closet);
      shellTimes.push(performance.now() - t0);
    }
    const shellMs = Math.max(...shellTimes);
    assert.ok(shellMs < 50, `shell ${shellMs.toFixed(1)}ms`);

    const noLeather = closet.filter((g) => !/loafer|mule/i.test(`${g.subtype} ${g.name}`));
    const t1 = performance.now();
    whatsMissingShell(noLeather);
    const thinMs = performance.now() - t1;
    assert.ok(thinMs < 50, `no-leather shell ${thinMs.toFixed(1)}ms`);

    whatsMissingShell(closet, { wardrobe: "womens" });
    const womensTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      whatsMissingShell(closet, { wardrobe: "womens" });
      womensTimes.push(performance.now() - t0);
    }
    const womensMs = Math.max(...womensTimes);
    assert.ok(womensMs < 10, `womens shell ${womensMs.toFixed(1)}ms`);

    const bothTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      whatsMissingShell(closet, { wardrobe: "both" });
      bothTimes.push(performance.now() - t0);
    }
    assert.ok(Math.max(...bothTimes) < 10, `both shell ${Math.max(...bothTimes).toFixed(1)}ms`);
  });
});
