/**
 * Tailor Ticket layout. Empty sections are left out. No prices or scores.
 */
import { describe, expect, it } from "vitest";
import type { TailorReport } from "./report.ts";
import { tailorTicketText } from "./ticket.ts";

const REPORT: TailorReport = {
  status: "ok",
  canFix: [
    {
      garment: "navy wool trousers",
      kind: "trousers",
      action: "hem",
      amount: "about 2 inches",
      target: "slight break on the shoe",
      instruction: "keep the cuff if there is one.",
      fixable: "tailor",
      observation: "hem pools on the shoe",
    },
    {
      garment: "grey sport coat",
      kind: "sport_coat",
      action: "shorten_sleeve",
      amount: "about 3/4 inch",
      target: "shirt cuff shows about half an inch",
      instruction: "",
      fixable: "tailor",
      observation: "sleeve covers the cuff",
    },
  ],
  sizeOrReturn: [
    {
      garment: "navy blazer",
      kind: "blazer",
      action: "narrow_shoulder",
      amount: null,
      target: "",
      instruction: "size down or return instead of tailoring",
      fixable: "size_or_return",
      observation: "Shoulders are too wide on the navy blazer",
    },
  ],
  fitsWell: ["jacket length ends at the seat"],
  cannotJudge: ["cuffs"],
  photoNote: null,
};

describe("tailor ticket", () => {
  it("writes the plain layout with every filled section", () => {
    const text = tailorTicketText(REPORT, { date: "2026-12-23" });
    expect(text).toContain("TAILOR TICKET");
    expect(text).toContain("2026-12-23");
    expect(text).toContain("Please alter:");
    expect(text).toContain("1. Navy wool trousers: hem about 2 inches.");
    expect(text).toContain("Target: slight break on the shoe.");
    expect(text).toContain("Note: keep the cuff if there is one.");
    expect(text).toContain("2. Grey sport coat: shorten sleeves about 3/4 inch.");
    expect(text).toContain("Not for alteration (fit issue, not a tailoring job):");
    expect(text).toContain("Shoulders are too wide on the navy blazer.");
    expect(text).toContain("Could not judge from the photo:");
    expect(text).toContain("Cuffs.");
    expect(text).not.toMatch(/\$|price|cost|estimate|score|percent|https?:/i);
  });

  it("leaves empty sections out", () => {
    const text = tailorTicketText({
      status: "ok",
      canFix: REPORT.canFix.slice(0, 1),
      sizeOrReturn: [],
      fitsWell: [],
      cannotJudge: [],
      photoNote: null,
    });
    expect(text).toContain("Please alter:");
    expect(text).not.toContain("Not for alteration");
    expect(text).not.toContain("Could not judge");
    expect(text).not.toContain("Please check with me first");
  });
});
