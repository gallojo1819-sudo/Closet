import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { screenSentence } from "./stylist-page.ts";
import {
  isStyleFamily,
  mapOccasion,
  OCCASIONS,
  occasionLabel,
  STORED_OCCASIONS,
  type Occasion,
} from "./types.ts";

const FAMILIES = [
  ["streetwear", "Streetwear"],
  ["preppy", "Preppy"],
  ["modern", "Modern"],
  ["workwear", "Workwear"],
  ["tailored", "Tailored"],
] as const;

const STORED = [
  ["weekday", "Weekday"],
  ["out", "Out"],
  ["weekend", "Weekend"],
  ["comfy", "Comfy"],
  ["travel", "Travel"],
] as const;

describe("style family chips", () => {
  it("the chip row is exactly the five families", () => {
    assert.deepEqual(
      OCCASIONS.map((row) => [row.id, row.label]),
      FAMILIES,
    );
    for (const [, label] of FAMILIES) {
      assert.equal(/\b(polo|ralph|rrl|ald|faloni)\b/i.test(label), false);
    }
  });

  it("a saved occasion stays readable and is not a family", () => {
    for (const [id, label] of STORED) {
      assert.equal(isStyleFamily(id), false);
      assert.equal(occasionLabel(id), label);
    }
    assert.equal(occasionLabel("client"), "Client");
    assert.equal(occasionLabel("dinner"), "Dinner");
    assert.equal(occasionLabel("streetwear"), "Streetwear");
    assert.equal(STORED_OCCASIONS.map((row) => row.id).some((id) => isStyleFamily(id)), false);
  });

  it("mapOccasion still sends client and dinner to out, and unknown values to weekday", () => {
    assert.equal(mapOccasion("client"), "out");
    assert.equal(mapOccasion("dinner"), "out");
    assert.equal(mapOccasion("weekend"), "weekend");
    assert.equal(mapOccasion("nope"), "weekday");
    assert.equal(mapOccasion(undefined), "weekday");
    /* A family id is unknown to this function. Part 2 owns family rules. */
    for (const [id] of FAMILIES) {
      const folded: Occasion = mapOccasion(id);
      assert.equal(folded, "weekday");
      assert.equal(isStyleFamily(folded), false);
    }
  });

  it("the dock names a family chip, and an old occasion stays its old name", () => {
    assert.equal(
      screenSentence({ route: "lookbook", occasion: "streetwear", season: "fall", onScreenLookIds: [] }, []),
      "Streetwear and Fall are on. Nothing is on screen.",
    );
    assert.equal(
      screenSentence({ route: "lookbook", occasion: "weekday", season: "fall", onScreenLookIds: [] }, []),
      "Weekday and Fall are on. Nothing is on screen.",
    );
  });

  it("Lookbook, Today, and the dock chip copy use the family list", () => {
    const lookbook = readFileSync(new URL("../routes/lookbook.tsx", import.meta.url), "utf8");
    const today = readFileSync(new URL("../routes/index.tsx", import.meta.url), "utf8");
    const dock = readFileSync(new URL("../components/shell/stylist-dock.tsx", import.meta.url), "utf8");
    assert.match(lookbook, /data-chapter-row/);
    assert.match(lookbook, /OCCASIONS\.map/);
    assert.match(lookbook, /data-season-control/);
    assert.match(today, /OCCASIONS\.map/);
    assert.match(dock, /occasionLabel/);
    for (const src of [lookbook, today]) {
      assert.equal(/>Weekday</.test(src), false);
      assert.equal(/>Out</.test(src), false);
      assert.equal(/>Weekend</.test(src), false);
      assert.equal(/>Comfy</.test(src), false);
      assert.equal(/>Travel</.test(src), false);
    }
  });
});
