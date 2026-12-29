/**
 * The Lookbook header's "N looks" equals the cards on the screen. The idea rows are drawn by
 * DetectorSections from sectionRows; the header counts renderedSectionLooks, which is the same
 * list flattened. This renders the section to markup and counts its cards, the week cards as
 * the route does (a card with a gate, a missing piece, or under three resolvable pieces draws
 * no look), and checks the header number against the sum on six pages (the first load and
 * five Re-dress taps) per chapter.
 *
 * The closet is the snapshot fixture (engine-garments.json): the owner's pieces, brands
 * stripped. The "Your usual" branch uses a thin closet of five of those pieces
 * (three tops, a bottom, a shoe), which clears no way and so gets the usual row of three; a
 * closet of the same pieces without a bottom gets the usual's reason and no card.
 */
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DetectorSections } from "@/components/closet/detector-sections";
import { type Way } from "./detectors.ts";
import { shownRowTitle } from "./look-collage.ts";
import { pageResolved } from "./lookbook-status.ts";
import { STORED_OCCASIONS, type Garment, type Occasion, type Season } from "./types.ts";
import { loadPageJob } from "./__fixtures__/lookbook-page-cache.ts";
import { TEST_CLOSET_COUNT, testCloset } from "./__fixtures__/snapshot.ts";

const CLOSET: Garment[] = testCloset;
const NOW = new Date("2026-10-13T15:00:00.000Z");
const SEASON: Season = "fall";
const ALL: Occasion[] = STORED_OCCASIONS.map((o) => o.id);
const WEEK = 8;

/** Five of the owner's pieces: the first three tops, the first bottom, the first shoe. */
const THIN_IDS = ["g_oimadifuvalb", "g_j4qu90fgv347", "g_1zteshjh31ac", "g_v3ovns4bv344", "g_8nrtffa2s13s"];
const THIN: Garment[] = THIN_IDS.map((id) => CLOSET.find((g) => g.id === id)!);
const THIN_NO_BOTTOM: Garment[] = THIN.filter((g) => g.category !== "bottom");

type Page = {
  n: number;
  shown: Way[];
  /** The header helper's number, from the same inputs the route hands it. */
  header: number;
  /** Week cards the route's JSX draws a look for. */
  weekRendered: number;
  /** PlateCards in DetectorSections' markup. */
  sectionRendered: number;
  /** renderedSectionLooks, the list the header counts. */
  sectionCounted: number;
  rows: { id: string; title: string; cards: number }[];
  usual: boolean;
  markup: string;
};

/** PlateCard's button: `Open <piece names>`. The rack's own controls carry other labels. */
function countCards(markup: string): number {
  return (markup.match(/<button[^>]*aria-label="Open /g) ?? []).length;
}

function renderSection(closet: Garment[], shown: Way[], occasion: Occasion): string {
  return renderToStaticMarkup(<DetectorSections garments={closet} ways={shown} occasion={occasion} season={SEASON} />);
}

type CachedPage = Omit<Page, "markup" | "sectionRendered">;

function withMarkup(closet: Garment[], pages: CachedPage[], occasion: Occasion): Page[] {
  return pages.map((page) => {
    const markup = renderSection(closet, page.shown, occasion);
    return { ...page, markup, sectionRendered: countCards(markup) };
  });
}

let RUNS: { occasion: Occasion; pages: Page[] }[] = [];
let USUAL: Page[] = [];
let USUAL_SHORT: Page[] = [];

beforeAll(async () => {
  const t0 = performance.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  RUNS = await Promise.all(
    ALL.map(async (occasion) => ({
      occasion,
      pages: withMarkup(CLOSET, await loadPageJob<CachedPage[]>({ suite: "header", occasion, closet: "full" }), occasion),
    })),
  );
  USUAL = withMarkup(THIN, await loadPageJob<CachedPage[]>({ suite: "header", occasion: "weekend", closet: "thin" }), "weekend");
  USUAL_SHORT = withMarkup(
    THIN_NO_BOTTOM,
    await loadPageJob<CachedPage[]>({ suite: "header", occasion: "weekend", closet: "thinNoBottom" }),
    "weekend",
  );
  console.log(`lookbook-header-count setup ${Math.round(performance.now() - t0)} ms`);
});

afterAll(() => {
  vi.useRealTimers();
});

describe("the header counts the cards on the screen", () => {
  it("the closet is the snapshot closet", () => {
    expect(CLOSET.length).toBe(TEST_CLOSET_COUNT);
    expect(THIN.length).toBe(5);
    expect(new Set(THIN.map((g) => g.category))).toEqual(new Set(["top", "bottom", "footwear"]));
  });

  it("six pages per chapter: header == week cards drawn + section cards drawn", () => {
    for (const run of RUNS) {
      for (const page of run.pages) {
        const where = `${run.occasion} page ${page.n}`;
        expect(page.sectionRendered, `${where}: markup vs renderedSectionLooks`).toBe(page.sectionCounted);
        expect(page.header, `${where}: header vs cards drawn`).toBe(page.weekRendered + page.sectionRendered);
        expect(page.header, `${where}: header stuck at the week row`).toBeGreaterThan(WEEK);
        expect(page.usual, where).toBe(false);
      }
    }
  });

  it("the section's rows are sectionRows, title for title and card for card", () => {
    for (const run of RUNS) {
      for (const page of run.pages) {
        for (const row of page.rows) {
          const way = page.shown.find((item) => item.id === row.id);
          const heading = shownRowTitle(row.title, way?.looks[run.occasion] ?? []);
          expect(page.markup, `${run.occasion} page ${page.n}: row ${row.id}`).toContain(`aria-label="${heading} outfits"`);
          expect(page.markup, `${run.occasion} page ${page.n}: row ${row.id} heading`).toContain(`>${heading}</h2>`);
        }
        expect(page.rows.reduce((sum, row) => sum + row.cards, 0)).toBe(page.sectionRendered);
      }
    }
  });

  it("Your usual: the one row of its looks is drawn and counted alike", () => {
    for (const page of USUAL) {
      const where = `usual page ${page.n}`;
      expect(page.usual, where).toBe(true);
      expect(page.rows.map((row) => row.id), where).toEqual(["usual"]);
      expect(page.markup, where).toContain("Your usual");
      expect(page.sectionRendered, where).toBe(3);
      expect(page.sectionRendered, `${where}: markup vs renderedSectionLooks`).toBe(page.sectionCounted);
      expect(page.header, `${where}: header vs cards drawn`).toBe(page.weekRendered + page.sectionRendered);
    }
  });

  it("Your usual with under three looks: the reason, no card, nothing counted", () => {
    for (const page of USUAL_SHORT) {
      const where = `usual-short page ${page.n}`;
      expect(page.usual, where).toBe(true);
      expect(page.rows, where).toEqual([]);
      expect(page.markup, where).toContain("data-usual-reason");
      expect(page.sectionRendered, where).toBe(0);
      expect(page.header, where).toBe(page.weekRendered);
    }
  });

  it("the route shows a number only once both rows are in: the count line, the skeletons and the empty reason read pageResolved", () => {
    const page = readFileSync(new URL("../routes/lookbook.tsx", import.meta.url), "utf8");
    expect(page).toMatch(/const countResolved = pageResolved\(\{ week: weekResolved, ways: waysReady \}\);/);
    expect(page.match(/resolved: countResolved/g)?.length).toBe(3);
    expect(page).not.toMatch(/resolved: weekResolved/);
    expect(pageResolved({ week: true, ways: false })).toBe(false);
  });

  it("reports the per-page numbers", () => {
    for (const run of RUNS) {
      const line = run.pages
        .map((page) => `page ${page.n}: header ${page.header} = ${page.weekRendered} week + ${page.sectionRendered} section (${page.rows.map((row) => `${row.title} ${row.cards}`).join(", ")})`)
        .join("\n  ");
      console.log(`header count ${run.occasion}/${SEASON}:\n  ${line}`);
    }
    console.log(`header count usual/weekend: ${USUAL.map((page) => `page ${page.n}: ${page.header} = ${page.weekRendered}+${page.sectionRendered}`).join("; ")}`);
    expect(RUNS.length).toBe(ALL.length);
  });
});
