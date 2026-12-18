/**
 * The fit report's sanitiser and the owned-swap gate. No model call.
 */
import { describe, expect, it } from "vitest";
import { DELETED_SNEAKERS } from "../stylist/deleted.ts";
import { emptyTaste, type TasteMemory } from "../taste.ts";
import type { Garment } from "../types.ts";
import { cleanFitLine, parseFitReport, shapeFitReport, type CheckMyFitReport } from "./report.ts";

function piece(id: string, name = "Navy shirt"): Garment {
  return {
    id,
    name,
    category: "top",
    subtype: "shirt",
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
    wornOn: [],
    archived: false,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

const dirty: CheckMyFitReport = {
  works: ["The Polo shirt is an 8/10, a 4 stars look and 90% there. It fails JKT-FORM-1."],
  layering: ["Leave the hem out. See https://shop.example/vest for the rest."],
  fit: ["Half-tuck it. Buy a longer coat from the store."],
  elevate: ["Shop a belt.", "Purchase nothing, cuff the sleeve."],
  swaps: [],
};

describe("fit report sanitising", () => {
  it("strips scores, stars, percentages, urls, shopping words, house names and rule ids", () => {
    const shaped = shapeFitReport(dirty);
    const text = [...shaped.works, ...shaped.layering, ...shaped.fit, ...shaped.elevate].join(" ");
    expect(text).not.toMatch(/8\s*\/\s*10|4\s+stars|90\s*%|score|rating/i);
    expect(text).not.toMatch(/https?:|www\./i);
    expect(text).not.toMatch(/\b(?:buy|shop|shopping|store|purchase)\b/i);
    expect(text).not.toMatch(/\bPolo\b/);
    expect(text).not.toMatch(/\bJKT-FORM-1\b/);
    expect(shaped.works[0]).toMatch(/shirt/i);
    expect(shaped.fit.join(" ")).toMatch(/half-tuck/i);
    expect(shaped.elevate.join(" ")).toMatch(/cuff the sleeve/i);
    expect(cleanFitLine("Buy this at https://example.com")).toBeNull();
  });

  it("parseFitReport reads fenced JSON and keeps at most three lines", () => {
    const raw = [
      "```json",
      JSON.stringify({
        works: ["One.", "Two.", "Three.", "Four."],
        layering: ["The hem hangs below the jacket."],
        fit: ["The shoulder is dropped."],
        elevate: ["Roll the sleeve."],
        swaps: [{ inId: "g_keep" }, { outId: "g_out", inId: "g_in" }],
      }),
      "```",
    ].join("\n");
    const report = parseFitReport(raw);
    expect(report?.works).toEqual(["One.", "Two.", "Three."]);
    expect(report?.layering).toEqual(["The hem hangs below the jacket."]);
    expect(report?.swaps).toEqual([{ inId: "g_keep" }, { outId: "g_out", inId: "g_in" }]);
    expect(parseFitReport("not json")).toBeNull();
  });

  it("drops unowned, deleted and vetoed swap ids", () => {
    const keep = piece("g_keep", "Navy oxford");
    const out = piece("g_out", "Blue shirt");
    const vetoed = piece("g_veto", "Grey hoodie");
    const deleted = piece(DELETED_SNEAKERS[0], "White runner");
    const pool = [keep, out, vetoed, deleted];
    const taste: TasteMemory = { ...emptyTaste(), vetoes: [{ kind: "piece", id: vetoed.id, source: "ask" }] };
    const report = shapeFitReport(
      {
        works: ["The navy and grey sit together."],
        layering: ["Leave the collar out."],
        fit: ["The sleeve is long. Roll it."],
        elevate: ["Swap to a shirt you own."],
        swaps: [
          { outId: out.id, inId: keep.id },
          { outId: "g_not_owned", inId: keep.id },
          { inId: "g_not_owned" },
          { inId: deleted.id },
          { inId: vetoed.id },
          { outId: keep.id, inId: keep.id },
        ],
      },
      pool,
      taste,
    );
    expect(report.swaps).toEqual([{ outId: out.id, inId: keep.id }]);
  });

  it("an unowned piece is coached without a shopping word", () => {
    const report = shapeFitReport({
      works: ["The colours balance."],
      layering: ["The hem is fine."],
      fit: ["The photo can't show the break."],
      elevate: ["Buy the green quilted vest. Wear the one in the photo untucked."],
      swaps: [{ inId: "g_not_owned" }],
    });
    const text = report.elevate.join(" ");
    expect(text.toLowerCase()).toContain("green quilted vest");
    expect(text.toLowerCase()).toContain("untucked");
    expect(text).not.toMatch(/\b(?:buy|shop|shopping|store|purchase)\b/i);
    expect(report.swaps).toEqual([{ inId: "g_not_owned" }]);
    const owned = shapeFitReport(report, [piece("g_keep")]);
    expect(owned.swaps).toEqual([]);
  });
});
