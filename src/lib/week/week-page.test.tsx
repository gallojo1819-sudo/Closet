import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("week page", () => {
  it("registers the route, keeps four bottom tabs, and adds Week to the top bar", () => {
    const route = readFileSync(new URL("../../routes/week.tsx", import.meta.url), "utf8");
    const page = readFileSync(new URL("../../components/week/week-page.tsx", import.meta.url), "utf8");
    const panel = readFileSync(new URL("../../components/week/occasion-panel.tsx", import.meta.url), "utf8");
    const copy = readFileSync(new URL("./copy.ts", import.meta.url), "utf8");
    const bottom = readFileSync(new URL("../../components/shell/bottom-nav.tsx", import.meta.url), "utf8");
    const top = readFileSync(new URL("../../components/shell/top-bar.tsx", import.meta.url), "utf8");
    const today = readFileSync(new URL("../../routes/index.tsx", import.meta.url), "utf8");
    const account = readFileSync(new URL("../../components/shell/account-chip.tsx", import.meta.url), "utf8");
    expect(route).toContain('createFileRoute("/week")');
    expect(bottom).toContain("grid-cols-4");
    expect(bottom).not.toContain("/week");
    expect(top).toContain('to: "/week"');
    expect(today).toContain('to="/week"');
    expect(account).toContain('to="/week"');
    expect(page).toContain("data-week-page");
    expect(panel).toContain("data-week-input");
    expect(panel).toContain("data-week-submit");
    const houses = /\b(Polo|Purple Label|RRL|ALD|Faloni|545|Sweet Stable|Italian summer|Italian winter|Ralph)\b/;
    expect(copy).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(panel).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(page).not.toMatch(/HOUSE_LABEL|\b(score|rating|grade|stars?|price|shop)\b|https?:\/\//i);
    expect(copy).not.toMatch(/\d+\s*%/);
    expect(houses.test(copy)).toBe(false);
    expect(houses.test(panel)).toBe(false);
    expect(houses.test(page)).toBe(false);
  });
});
