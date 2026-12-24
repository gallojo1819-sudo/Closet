import { describe, expect, it } from "vitest";
import { nextWeekStart, showNextWeekOption, weekDates, weekStartFor } from "./week-dates.ts";

describe("week dates", () => {
  it("starts Sunday on the coming Monday and Mon–Sat on this week's Monday", () => {
    const table: [string, string, string][] = [
      ["2026-12-21", "2026-12-21", "2026-12-28"], // Monday
      ["2026-12-22", "2026-12-21", "2026-12-28"],
      ["2026-12-23", "2026-12-21", "2026-12-28"],
      ["2026-12-24", "2026-12-21", "2026-12-28"],
      ["2026-12-25", "2026-12-21", "2026-12-28"],
      ["2026-12-26", "2026-12-21", "2026-12-28"], // Saturday
      ["2026-12-27", "2026-12-28", "2027-01-04"], // Sunday
    ];
    for (const [today, start, next] of table) {
      expect(weekStartFor(today), today).toBe(start);
      expect(nextWeekStart(today), today).toBe(next);
    }
    expect(showNextWeekOption("2026-12-26")).toBe(true);
    expect(showNextWeekOption("2026-12-27")).toBe(true);
    expect(showNextWeekOption("2026-12-23")).toBe(false);
  });

  it("lists five or seven dates from the Monday start", () => {
    expect(weekDates("2026-12-28", 5)).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
    ]);
    expect(weekDates("2026-12-28", 7)).toHaveLength(7);
    expect(weekDates("2026-12-28", 7)[6]).toBe("2027-01-03");
  });
});
