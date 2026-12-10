/**
 * The default lookbook draw, outside fall, must stay at least as full as the pages
 * from before the partner hold (aeb07dbe), clock pinned to 2026-10-14. Comparing the
 * hold flag on and off does not catch the bug: that flag did not exist on the build
 * that shortened these pages, so both draws were the same one.
 */
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

const FLOORS = {
  weekend: {
    season: "summer",
    cards: [21, 21, 19, 21, 20, 17],
    rows: [5, 5, 4, 4, 5, 4],
  },
  weekday: {
    season: "winter",
    cards: [15, 17, 16, 15, 15, 11],
    rows: [4, 4, 4, 4, 4, 4],
  },
} as const;

function session(occasion: string, season: string): Promise<{ cards: number[]; rows: number[] }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "./scripts/review-clock.mjs", "--experimental-strip-types", "src/lib/hold-pages.worker.ts", occasion, season],
      { env: { ...process.env, REVIEW_CLOCK: "2026-10-14" } },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(err || out));
        return;
      }
      resolve(JSON.parse(out) as { cards: number[]; rows: number[] });
    });
  });
}

describe("the default draw keeps the page floors", () => {
  it("summer weekend and winter weekday stay at least as full as the pages from before the partner hold", async () => {
    const [summer, winter] = await Promise.all([
      session("weekend", FLOORS.weekend.season),
      session("weekday", FLOORS.weekday.season),
    ]);
    const drawn = { weekend: summer, weekday: winter };
    for (const occasion of ["weekend", "weekday"] as const) {
      const floor = FLOORS[occasion];
      const page = drawn[occasion];
      console.log(`${floor.season} ${occasion} cards ${page.cards.join(",")} rows ${page.rows.join(",")}`);
      for (let i = 0; i < floor.cards.length; i += 1) {
        expect(page.cards[i], `${floor.season} ${occasion} page ${i + 1} cards ${page.cards[i]} < ${floor.cards[i]}`).toBeGreaterThanOrEqual(floor.cards[i]);
        expect(page.rows[i], `${floor.season} ${occasion} page ${i + 1} rows ${page.rows[i]} < ${floor.rows[i]}`).toBeGreaterThanOrEqual(floor.rows[i]);
      }
    }
  }, 600_000);
});
