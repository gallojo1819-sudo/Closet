/**
 * Tailor report parse, split and scrub. Fixtures only. No model call.
 */
import { describe, expect, it } from "vitest";
import { TAILOR_PHOTO_NOTE } from "./copy.ts";
import { cleanTailorLine, parseTailorReport, shapeTailorReport } from "./report.ts";

function reportOf(payload: unknown) {
  return shapeTailorReport(payload);
}

describe("tailor report", () => {
  it("trousers pooling lands under tailor can fix with the amount", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, straightOn: true, cannotJudge: [] },
      garments: [
        {
          garment: "navy wool trousers",
          kind: "trousers",
          observations: ["hem pools on the shoe", "break is stacked"],
          calls: [
            {
              action: "hem",
              amount: "about 2 inches",
              amountVisible: true,
              target: "clean slight break on the shoe",
              instruction: "Hem to a slight break; keep the cuff if there is one.",
              fixable: "tailor",
            },
          ],
        },
      ],
      fitsWell: ["jacket length ends at the seat"],
    });
    expect(report.status).toBe("ok");
    expect(report.canFix).toHaveLength(1);
    expect(report.canFix[0]?.amount).toBe("about 2 inches");
    expect(report.canFix[0]?.action).toBe("hem");
    expect(report.sizeOrReturn).toHaveLength(0);
    expect(report.fitsWell).toEqual(["jacket length ends at the seat"]);
  });

  it("jacket sleeves long stays a tailor fix", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: [] },
      garments: [
        {
          garment: "grey sport coat",
          kind: "sport_coat",
          observations: ["jacket sleeve covers the shirt cuff"],
          calls: [
            {
              action: "shorten_sleeve",
              amount: "3/4 inch",
              amountVisible: true,
              target: "shirt cuff shows about half an inch",
              instruction: "Shorten the sleeves.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix[0]?.action).toBe("shorten_sleeve");
    expect(report.canFix[0]?.amount).toBe("3/4 inch");
    expect(report.sizeOrReturn).toHaveLength(0);
  });

  it("a loose waist stays a tailor fix", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: [] },
      garments: [
        {
          garment: "olive chinos",
          kind: "chinos",
          observations: ["waist is loose"],
          calls: [
            {
              action: "take_in_waist",
              amount: "",
              amountVisible: false,
              target: "waist sits clean without pulling",
              instruction: "Take in the waist if the seat allows.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix[0]?.action).toBe("take_in_waist");
    expect(report.canFix[0]?.amount).toBeNull();
  });

  it("dropped shoulders on a blazer land in size or return even if the model said tailor", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: [] },
      garments: [
        {
          garment: "navy blazer",
          kind: "blazer",
          observations: ["dropped shoulders past the shoulder bone"],
          calls: [
            {
              action: "narrow_shoulder",
              amount: "",
              amountVisible: false,
              target: "shoulder seam sits on the shoulder bone",
              instruction: "Take in the shoulders.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix).toHaveLength(0);
    expect(report.sizeOrReturn).toHaveLength(1);
    expect(report.sizeOrReturn[0]?.fixable).toBe("size_or_return");
  });

  it("a cropped photo needs a better photo and carries no calls", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: false, cannotJudge: ["hem", "shoes"] },
      garments: [
        {
          garment: "navy wool trousers",
          kind: "trousers",
          observations: ["hem pools"],
          calls: [{ action: "hem", amount: "2 inches", amountVisible: true, target: "slight break", instruction: "Hem.", fixable: "tailor" }],
        },
      ],
    });
    expect(report.status).toBe("needs_better_photo");
    expect(report.canFix).toHaveLength(0);
    expect(report.sizeOrReturn).toHaveLength(0);
    expect(report.photoNote).toBe(TAILOR_PHOTO_NOTE);
    expect(report.cannotJudge).toEqual(["hem", "shoes"]);
  });

  it("hidden cuffs drop the cuff call and keep cuffs listed", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: ["cuffs"] },
      garments: [
        {
          garment: "grey sport coat",
          kind: "sport_coat",
          observations: ["hands were out of frame"],
          calls: [
            {
              action: "shorten_sleeve",
              amount: "3/4 inch",
              amountVisible: true,
              target: "shirt cuff shows",
              instruction: "Shorten the sleeves.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix).toHaveLength(0);
    expect(report.cannotJudge).toEqual(["cuffs"]);
    expect(report.status).toBe("ok");
  });

  it("scores, percent, prices, links and house names are scrubbed", () => {
    expect(cleanTailorLine("Hem 2 inches. Score 8/10. 90% match.")).toBe("Hem 2 inches. match.");
    expect(cleanTailorLine("See https://example.com for a tailor")).toBe("See for a tailor");
    expect(cleanTailorLine("This costs $40 to hem")).toBe("This 40 to hem");
    expect(cleanTailorLine("Buy a new jacket")).toBe("a new jacket");
    expect(cleanTailorLine("Polo blazer hem")).toBe("blazer hem");
    expect(cleanTailorLine("Hem 2 inches. Score 8/10. 90% match.")).not.toMatch(/score|8\/10|90%/i);
    expect(cleanTailorLine("See https://example.com for a tailor")).not.toMatch(/https?:/i);
    expect(cleanTailorLine("This costs $40 to hem")).not.toMatch(/cost|\$/i);
    expect(cleanTailorLine("Buy a new jacket")).not.toMatch(/\bbuy\b/i);
    const parsed = parseTailorReport(
      JSON.stringify({
        photo: { personVisible: true, fullLength: true, cannotJudge: [] },
        garments: [
          {
            garment: "navy trousers rating 5 stars",
            kind: "trousers",
            observations: ["hem pools"],
            calls: [
              {
                action: "hem",
                amount: "about 2 inches",
                amountVisible: true,
                target: "slight break",
                instruction: "Hem. Price is $20.",
                fixable: "tailor",
              },
            ],
          },
        ],
        fitsWell: ["Looks 8/10"],
      }),
    );
    expect(parsed?.canFix[0]?.garment).toBe("navy trousers");
    expect(parsed?.canFix[0]?.instruction).toBe("Hem. is 20.");
    expect(parsed?.canFix[0]?.instruction).not.toMatch(/price|\$/i);
    expect(parsed?.fitsWell.join(" ")).not.toMatch(/8\s*\/\s*10|score|rating/i);
  });

  it("bad amounts are dropped and the target cue stays", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: [] },
      garments: [
        {
          garment: "navy wool trousers",
          kind: "trousers",
          observations: ["hem pools"],
          calls: [
            {
              action: "hem",
              amount: "a couple of inches maybe",
              amountVisible: true,
              target: "slight break",
              instruction: "Hem to a slight break.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix[0]?.amount).toBeNull();
    expect(report.canFix[0]?.target).toBe("slight break");
  });

  it("an amount is kept only when amountVisible is true", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: [] },
      garments: [
        {
          garment: "navy wool trousers",
          kind: "trousers",
          observations: ["hem pools"],
          calls: [
            {
              action: "hem",
              amount: "about 2 inches",
              amountVisible: false,
              target: "slight break",
              instruction: "Hem.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix[0]?.amount).toBeNull();
  });

  it("a structural cue in a later observation still forces size or return", () => {
    const report = reportOf({
      photo: { personVisible: true, fullLength: true, cannotJudge: [] },
      garments: [
        {
          garment: "navy blazer",
          kind: "blazer",
          observations: ["hem of the sleeve looks long", "dropped shoulders past the shoulder bone"],
          calls: [
            {
              action: "shorten_sleeve",
              amount: "3/4 inch",
              amountVisible: true,
              target: "shirt cuff shows",
              instruction: "Shorten the sleeves.",
              fixable: "tailor",
            },
          ],
        },
      ],
    });
    expect(report.canFix).toHaveLength(0);
    expect(report.sizeOrReturn).toHaveLength(1);
    expect(report.sizeOrReturn[0]?.observation).toContain("hem of the sleeve looks long");
    expect(report.sizeOrReturn[0]?.observation).toContain("dropped shoulders past the shoulder bone");
  });

  it("scrubbing collapses leftover periods and hyphenated star ratings", () => {
    expect(cleanTailorLine("Hem 2 inches. Score 8/10. 90% match.")).toBe("Hem 2 inches. match.");
    expect(cleanTailorLine("A 5-star hem on these trousers")).toBe("A hem on these trousers");
    expect(cleanTailorLine("navy trousers rating 5 stars")).toBe("navy trousers");
  });
});
