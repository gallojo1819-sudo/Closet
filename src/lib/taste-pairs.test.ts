import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyTaste, mergeTaste, normalizeTaste } from "./taste.ts";
import { lookTasteNudge, recordFeedback, tasteProfile } from "./taste-learn.ts";
import {
  lookPairNudge,
  pairKeysOf,
  pairNets,
  PAIR_NUDGE_MAX,
  PAIR_NUDGE_MIN,
} from "./taste-pairs.ts";
import type { Garment } from "./types.ts";

function g(partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["fall"],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
}

const overA = g({
  id: "g_over_a",
  name: "Navy oversized sweater",
  category: "top",
  subtype: "sweater",
  cutFit: "oversized",
  oversized: true,
  material: "wool",
  formality: 2,
});
const overB = g({
  id: "g_over_b",
  name: "Grey oversized knit",
  category: "top",
  subtype: "sweater",
  cutFit: "oversized",
  oversized: true,
  material: "wool",
  formality: 2,
});
const straightA = g({
  id: "g_leg_a",
  name: "Indigo straight jeans",
  category: "bottom",
  subtype: "jean",
  material: "denim",
  legCut: "straight",
  formality: 2,
});
const straightB = g({
  id: "g_leg_b",
  name: "Black straight jeans",
  category: "bottom",
  subtype: "jean",
  material: "denim",
  legCut: "straight",
  formality: 2,
});
const unknownTop = g({ id: "g_unk", name: "Navy shirt", category: "top", subtype: "shirt" });
const loafer = g({ id: "g_loafer", name: "Brown loafers", category: "footwear", subtype: "loafer", material: "leather", formality: 4 });
const oxford = g({ id: "g_ox", name: "Navy oxford", category: "top", subtype: "oxford", formality: 4 });

describe("taste pairs", () => {
  it("exact keys are order-independent and attribute keys skip unknown cuts", () => {
    const look = [overA, straightA, loafer];
    const flipped = [loafer, straightA, overA];
    assert.deepEqual(pairKeysOf(look), pairKeysOf(flipped));
    const keys = pairKeysOf(look);
    assert.ok(keys.some((key) => key.startsWith("xp:") && key.includes("g_over_a") && key.includes("g_leg_a")));
    assert.ok(keys.includes("ap:cut:oversized×straight"));
    assert.ok(keys.every((key) => key.length <= 80));
    assert.ok(keys.length <= 24);
    const unknown = pairKeysOf([unknownTop, straightA, loafer]);
    assert.equal(unknown.some((key) => key.startsWith("ap:cut:")), false);
  });

  it("two likes on different looks raise a shared exact pair; one tap does nothing", () => {
    const lookA = [overA, straightA, loafer];
    const lookB = [overA, straightA, oxford].slice(0, 2).concat([loafer]);
    const one = recordFeedback(emptyTaste(), {
      id: "look_1",
      ids: lookA.map((p) => p.id),
      signal: "like",
      source: "today",
      traits: [],
      pairs: pairKeysOf(lookA),
      at: "2026-10-14T12:00:00.000Z",
    });
    assert.equal(lookPairNudge(lookA, one), 1);
    const two = recordFeedback(one, {
      id: "look_2",
      ids: lookB.map((p) => p.id),
      signal: "like",
      source: "lookbook",
      traits: [],
      pairs: pairKeysOf(lookB),
      at: "2026-10-15T12:00:00.000Z",
    });
    const up = lookPairNudge(lookA, two);
    assert.ok(up > 1);
    assert.ok(up <= PAIR_NUDGE_MAX);
    const downTaste = normalizeTaste({
      feedback: [
        { id: "d1", ids: lookA.map((p) => p.id), signal: "dislike", source: "today", traits: [], pairs: pairKeysOf(lookA), at: "2026-10-14T12:00:00.000Z" },
        { id: "d2", ids: lookB.map((p) => p.id), signal: "dislike", source: "lookbook", traits: [], pairs: pairKeysOf(lookB), at: "2026-10-15T12:00:00.000Z" },
      ],
    });
    const down = lookPairNudge(lookA, downTaste);
    assert.ok(down < 1);
    assert.ok(down >= PAIR_NUDGE_MIN);
  });

  it("liking oversized + straight on two looks raises a different oversized + straight pair", () => {
    const lookA = [overA, straightA, loafer];
    const lookB = [overB, straightB, loafer];
    const taste = normalizeTaste({
      feedback: [
        { id: "a", ids: lookA.map((p) => p.id), signal: "like", source: "today", traits: [], pairs: pairKeysOf(lookA), at: "2026-10-14T12:00:00.000Z" },
        { id: "b", ids: lookB.map((p) => p.id), signal: "like", source: "lookbook", traits: [], pairs: pairKeysOf(lookB), at: "2026-10-15T12:00:00.000Z" },
      ],
    });
    const unseen = [overA, straightB, loafer];
    assert.ok(lookPairNudge(unseen, taste) > 1);
    const lines = tasteProfile(taste);
    assert.ok(lines.some((line) => /likes oversized tops with straight legs/.test(line)));
    for (const line of lines) {
      assert.equal(/\d/.test(line), false);
      assert.equal(/g_/.test(line), false);
    }
  });

  it("re-liking one look cannot count twice, and many likes stay inside the combined bounds", () => {
    const look = [overA, straightA, loafer];
    let taste = emptyTaste();
    for (let i = 0; i < 6; i += 1) {
      taste = recordFeedback(taste, {
        id: "same",
        ids: look.map((p) => p.id),
        signal: i % 2 === 0 ? "like" : "dislike",
        source: "today",
        traits: ["oversized-top"],
        pairs: pairKeysOf(look),
        at: `2026-10-${String(10 + i).padStart(2, "0")}T12:00:00.000Z`,
      });
      if (taste.feedback?.[0]?.signal === "cleared") {
        taste = recordFeedback(taste, {
          id: "same",
          ids: look.map((p) => p.id),
          signal: "like",
          source: "today",
          traits: ["oversized-top"],
          pairs: pairKeysOf(look),
          at: `2026-10-${String(10 + i).padStart(2, "0")}T13:00:00.000Z`,
        });
      }
    }
    assert.equal(pairNets(taste).size, 0);
    const many = normalizeTaste({
      feedback: Array.from({ length: 12 }, (_, i) => ({
        id: `m${i}`,
        ids: look.map((p) => p.id),
        signal: "like" as const,
        source: "today" as const,
        traits: ["oversized-top", "straight-jean", "oversized-straight", "loafer"],
        pairs: pairKeysOf(look),
        at: `2026-11-${String((i % 28) + 1).padStart(2, "0")}T12:00:00.000Z`,
      })),
    });
    const n = lookTasteNudge(look, many);
    assert.ok(n <= 1.25);
    assert.ok(n >= 0.75);
  });

  it("old rows without pairs backfill from the pool, and a missing piece skips that row", () => {
    const lookA = [overA, straightA, loafer];
    const lookB = [overB, straightB, loafer];
    const pool = [overA, overB, straightA, straightB, loafer];
    const taste = normalizeTaste({
      feedback: [
        { id: "old_a", ids: lookA.map((p) => p.id), signal: "like", source: "today", traits: [], at: "2026-10-14T12:00:00.000Z" },
        { id: "old_b", ids: lookB.map((p) => p.id), signal: "like", source: "lookbook", traits: [], at: "2026-10-15T12:00:00.000Z" },
      ],
    });
    assert.equal(taste.feedback?.[0]?.pairs, undefined);
    assert.equal(lookPairNudge([overA, straightB, loafer], taste), 1);
    assert.ok(lookPairNudge([overA, straightB, loafer], taste, pool) > 1);
    const missing = normalizeTaste({
      feedback: [
        { id: "gone", ids: ["g_missing", "g_leg_a", "g_loafer"], signal: "like", source: "today", traits: [], at: "2026-10-14T12:00:00.000Z" },
        { id: "old_b", ids: lookB.map((p) => p.id), signal: "like", source: "lookbook", traits: [], at: "2026-10-15T12:00:00.000Z" },
      ],
    });
    assert.equal(lookPairNudge(lookB, missing, pool), 1);
  });

  it("pairs survive normalize, JSON and merge; swap rows carry none; Skip never writes pairs", () => {
    const look = [overA, straightA, loafer];
    const liked = recordFeedback(emptyTaste(), {
      id: "look_1",
      ids: look.map((p) => p.id),
      signal: "like",
      source: "today",
      traits: ["oversized-top"],
      pairs: pairKeysOf(look),
      at: "2026-10-14T12:00:00.000Z",
    });
    const round = mergeTaste(normalizeTaste(JSON.parse(JSON.stringify(liked))), undefined);
    assert.deepEqual(round?.feedback?.[0]?.pairs, liked.feedback?.[0]?.pairs);
    const old = normalizeTaste({
      feedback: [{ id: "old", ids: ["g_ox"], signal: "like", source: "today", traits: ["loafer"], at: "2026-10-14T12:00:00.000Z" }],
    });
    assert.equal(old.feedback?.[0]?.pairs, undefined);
    const swap = recordFeedback(emptyTaste(), {
      id: "g_loafer>g_boot",
      ids: ["g_loafer", "g_boot"],
      signal: "like",
      source: "swap",
      traits: [],
      pairs: pairKeysOf(look),
      at: "2026-10-14T12:00:00.000Z",
    });
    assert.equal(swap.feedback?.[0]?.pairs, undefined);
    const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
    const skip = store.slice(store.indexOf("skipDrop:"), store.indexOf("saveLook:"));
    assert.equal(skip.includes("recordFeedback"), false);
    assert.equal(skip.includes("pairKeysOf"), false);
    const wear = store.slice(store.indexOf("wearToday:"), store.indexOf("skipDrop:"));
    assert.equal(wear.includes("pairKeysOf"), false);
    const save = store.slice(store.indexOf("saveLook:"), store.indexOf("removeLook:"));
    assert.equal(save.includes("pairKeysOf"), false);
  });

  it("a liked pair still cannot fill every card of a book past the bottom cap", () => {
    const look = [overA, straightA, loafer];
    const taste = normalizeTaste({
      feedback: [
        { id: "a", ids: look.map((p) => p.id), signal: "like", source: "today", traits: [], pairs: pairKeysOf(look), at: "2026-10-14T12:00:00.000Z" },
        { id: "b", ids: look.map((p) => p.id), signal: "like", source: "lookbook", traits: [], pairs: pairKeysOf(look), at: "2026-10-15T12:00:00.000Z" },
      ],
    });
    assert.ok(lookPairNudge(look, taste) > 1);
    const src = readFileSync(new URL("./lookbook-book.ts", import.meta.url), "utf8");
    assert.equal(src.includes("(bottoms.get(bottom) ?? 0) >= 2"), true);
    const supply = readFileSync(new URL("./lookbook-supply.ts", import.meta.url), "utf8");
    assert.equal(supply.includes("bottomUses(look) >= 2"), true);
    const style = readFileSync(new URL("./style.ts", import.meta.url), "utf8");
    assert.equal(style.includes("pairPenalty"), true);
  });

  it("with no pair data lookTasteNudge matches the trait-only value", () => {
    const liked = recordFeedback(
      recordFeedback(emptyTaste(), {
        id: "look_1",
        ids: ["g_over_a", "g_leg_a", "g_loafer"],
        signal: "like",
        source: "today",
        traits: ["oversized-straight", "oversized-top", "straight-jean"],
        at: "2026-10-14T12:00:00.000Z",
      }),
      {
        id: "look_2",
        ids: ["g_over_a", "g_leg_a", "g_loafer"],
        signal: "like",
        source: "today",
        traits: ["oversized-straight", "oversized-top", "straight-jean"],
        at: "2026-10-15T12:00:00.000Z",
      },
    );
    const pieces = [overA, straightA, loafer];
    assert.equal(lookTasteNudge(pieces, liked), Math.min(1.25, 1.12 * 1.12 * 1.12 * 1.12));
  });
});
