/**
 * The scarce-partner hold must not shorten a page outside fall. Out-of-season pieces
 * stay owed forever in summer and winter, and holding their partners used to drop a row.
 * Each chapter is drawn in its own process with the hold and without it.
 */
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

function session(occasion: string, season: string, hold: boolean): { cards: number[]; rows: number[] } {
  const res = spawnSync(
    process.execPath,
    ["--import", "./scripts/review-clock.mjs", "--experimental-strip-types", "src/lib/hold-pages.worker.ts", occasion, season, hold ? "on" : "off"],
    { encoding: "utf8", env: { ...process.env, REVIEW_CLOCK: "2026-10-14" } },
  );
  if (res.status !== 0) throw new Error(res.stderr || res.stdout);
  return JSON.parse(res.stdout) as { cards: number[]; rows: number[] };
}

describe("the partner hold does not shorten a page", () => {
  it("summer weekend and winter weekday stay at least as full as the draw without the hold", () => {
    const cases = [
      ["weekend", "summer"],
      ["weekday", "winter"],
    ] as const;
    for (const [occasion, season] of cases) {
      const open = session(occasion, season, false);
      const held = session(occasion, season, true);
      for (let i = 0; i < open.cards.length; i += 1) {
        expect(held.cards[i], `${season} ${occasion} page ${i + 1} cards ${held.cards[i]} < ${open.cards[i]}`).toBeGreaterThanOrEqual(open.cards[i]!);
        expect(held.rows[i], `${season} ${occasion} page ${i + 1} rows ${held.rows[i]} < ${open.rows[i]}`).toBeGreaterThanOrEqual(open.rows[i]!);
      }
    }
  }, 600_000);
});
