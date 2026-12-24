import { describe, expect, it } from "vitest";
import { occasionWord } from "./copy.ts";
import { defaultOccasion, parseOccasionText } from "./occasion-parse.ts";

const TODAY = "2026-12-23"; // Wednesday

describe("parseOccasionText", () => {
  it("pins the required table", () => {
    const dinner = parseOccasionText("dinner in Soho, 48°", TODAY);
    expect(dinner.occasion).toBe("out");
    expect(dinner.tempF).toBe(48);
    expect(dinner.city).toBe("New York");
    expect(dinner.date).toBeNull();
    expect(dinner.month).toBeNull();
    expect(dinner.dress).toBe("dressy");

    const client = parseOccasionText("client lunch", TODAY);
    expect(client.occasion).toBe("out");
    expect(client.tempF).toBeNull();
    expect(client.city).toBeNull();
    expect(client.date).toBeNull();
    expect(client.dress).toBe("smart");

    const miami = parseOccasionText("weekend in Miami", TODAY);
    expect(miami.occasion).toBe("weekend");
    expect(miami.tempF).toBeNull();
    expect(miami.city).toBe("Miami");
    expect(miami.date).toBe("2026-12-26");
    expect(miami.rangeDays).toBe(2);
    expect(miami.dress).toBe("casual");

    const wedding = parseOccasionText("outdoor wedding in May", TODAY);
    expect(wedding.occasion).toBe("out");
    expect(wedding.tempF).toBeNull();
    expect(wedding.city).toBeNull();
    expect(wedding.month).toBe(5);
    expect(wedding.dress).toBe("formal");
    expect(wedding.setting).toBe("outdoor");

    const rainy = parseOccasionText("rainy Friday, 55 degrees", TODAY);
    expect(rainy.occasion).toBe(defaultOccasion("2026-12-25"));
    expect(rainy.tempF).toBe(55);
    expect(rainy.city).toBeNull();
    expect(rainy.date).toBe("2026-12-25");
    expect(rainy.rain).toBe(true);

    const london = parseOccasionText("9°C in London tomorrow", TODAY);
    expect(london.occasion).toBe(defaultOccasion("2026-12-24"));
    expect(london.tempF).toBe(48);
    expect(london.city).toBe("London");
    expect(london.date).toBe("2026-12-24");
  });

  it("never throws and defaults unmatched text by weekday", () => {
    for (const raw of ["", "asdf qwer", "   "]) {
      const parsed = parseOccasionText(raw, TODAY);
      expect(parsed.matched).toBe(false);
      expect(parsed.occasion).toBe("weekday");
      expect(parsed.tempF).toBeNull();
    }
    expect(() => parseOccasionText(null as unknown as string, TODAY)).not.toThrow();
    const bad = parseOccasionText(null as unknown as string, TODAY);
    expect(bad.matched).toBe(false);
    const sunday = parseOccasionText("zzzz", "2026-12-27");
    expect(sunday.occasion).toBe("weekend");
    expect(sunday.matched).toBe(false);
  });

  it("does not read dates, times or bare numbers as temperatures", () => {
    expect(parseOccasionText("12/30", TODAY).tempF).toBeNull();
    expect(parseOccasionText("dinner at 7pm", TODAY).tempF).toBeNull();
    expect(parseOccasionText("table 12", TODAY).tempF).toBeNull();
    expect(parseOccasionText("Dec 30", TODAY).date).toBe("2026-12-30");
    expect(parseOccasionText("48F", TODAY).tempF).toBe(48);
  });

  it("does not read activity words after to or in as a city", () => {
    expect(parseOccasionText("going to dinner", TODAY).city).toBeNull();
    expect(parseOccasionText("off to brunch", TODAY).city).toBeNull();
    expect(parseOccasionText("trip to the office", TODAY).city).toBeNull();
    expect(parseOccasionText("lunch in the park", TODAY).city).toBeNull();
    expect(parseOccasionText("flight to Chicago", TODAY).city).toBe("Chicago");
    expect(parseOccasionText("weekend in Miami", TODAY).city).toBe("Miami");
    expect(parseOccasionText("trip to San Francisco", TODAY).city).toBe("San Francisco");
    expect(parseOccasionText("dinner in New York City", TODAY).city).toBe("New York City");
    expect(parseOccasionText("dinner in Soho, 48°", TODAY).city).toBe("New York");
  });

  it("reads may as a month only in a date phrase", () => {
    expect(parseOccasionText("may go out", TODAY).month).toBeNull();
    expect(parseOccasionText("outdoor wedding in May", TODAY).month).toBe(5);
  });

  it("N3: sat and sun are weekdays only in a date phrase", () => {
    expect(parseOccasionText("sat at home", TODAY).date).toBeNull();
    expect(parseOccasionText("sun at home", TODAY).date).toBeNull();
    expect(parseOccasionText("on sat", TODAY).date).toBe("2026-12-26");
    expect(parseOccasionText("next sun", TODAY).date).toBe("2026-12-27");
    expect(parseOccasionText("this sat", TODAY).date).toBe("2026-12-26");
    expect(parseOccasionText("sat 26", TODAY).date).toBe("2026-12-26");
    expect(parseOccasionText("saturday", TODAY).date).toBe("2026-12-26");
    expect(parseOccasionText("on saturday", TODAY).date).toBe("2026-12-26");
  });

  it("N4: lunch without client reads as Lunch", () => {
    expect(occasionWord("out", "lunch")).toBe("Lunch");
    expect(occasionWord("out", "client lunch")).toBe("Client lunch");
    expect(occasionWord("out", "Client lunch")).toBe("Client lunch");
  });

  it("N5: home office day is weekday; plain home stays comfy", () => {
    expect(parseOccasionText("home office day", TODAY).occasion).toBe("weekday");
    expect(parseOccasionText("work from home", TODAY).occasion).toBe("weekday");
    expect(parseOccasionText("lazy home day", TODAY).occasion).toBe("comfy");
  });
});
