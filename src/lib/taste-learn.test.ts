import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lookWeight } from "./draw.ts";
import { askStylistCore } from "./stylist-ask.ts";
import { isLegal } from "./stylist/legal.ts";
import { emptyTaste, learnFromAsk, mergeTaste, normalizeTaste, type TasteFeedback, type TasteMemory } from "./taste.ts";
import {
  activeFeedback,
  lookTasteNudge,
  recordFeedback,
  TASTE_NUDGE_MIN,
  tasteProfile,
  tasteProfileBlock,
  traitsOf,
} from "./taste-learn.ts";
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

const oversized = g({
  id: "g_over",
  name: "Navy oversized sweater",
  category: "top",
  subtype: "sweater",
  fit: "oversized",
  oversized: true,
});
const jeans = g({ id: "g_jean", name: "Indigo straight jeans", category: "bottom", subtype: "jean", material: "denim", colors: ["indigo"] });
const loafer = g({ id: "g_loafer", name: "Brown loafers", category: "footwear", subtype: "loafer", material: "leather", colors: ["brown"] });
const boot = g({ id: "g_boot", name: "Black chunky boots", category: "footwear", subtype: "boot", material: "leather", colors: ["black"] });
const oxford = g({ id: "g_ox", name: "Navy oxford", category: "top", subtype: "oxford" });
const chino = g({ id: "g_chino", name: "Khaki chinos", category: "bottom", subtype: "chino", colors: ["khaki"] });
const sneaker = g({ id: "g_sneak", name: "White sneakers", category: "footwear", subtype: "sneaker", colors: ["white"] });
const blazer = g({ id: "g_blazer", name: "Navy blazer", category: "outerwear", subtype: "blazer", formality: 4, material: "wool" });

function entry(partial: Partial<TasteFeedback> & Pick<TasteFeedback, "id" | "signal">): TasteFeedback {
  return {
    ids: ["g_over", "g_jean", "g_loafer"],
    source: "today",
    traits: ["oversized-straight", "oversized-top", "straight-jean"],
    at: "2026-10-14T12:00:00.000Z",
    ...partial,
  };
}

describe("taste learn", () => {
  it("traitsOf reads oversized, tuck, palette, loafer and a high-low mix", () => {
    const tags = traitsOf([oversized, jeans, loafer], { worn: "untucked" });
    assert.ok(tags.includes("oversized-top"));
    assert.ok(tags.includes("straight-jean"));
    assert.ok(tags.includes("oversized-straight"));
    assert.ok(tags.includes("untucked"));
    assert.ok(tags.includes("loafer"));
    const mix = traitsOf([oxford, jeans, sneaker, blazer]);
    assert.ok(mix.includes("high-low"));
    assert.ok(mix.includes("sport-coat"));
    assert.ok(traitsOf([boot]).includes("chunky-boot"));
  });

  it("recordFeedback toggles the same signal off and swaps the opposite one", () => {
    const first = recordFeedback(emptyTaste(), entry({ id: "look_1", signal: "like" }));
    assert.equal(first.feedback?.length, 1);
    assert.equal(first.feedback?.[0]?.signal, "like");
    const undone = recordFeedback(first, entry({ id: "look_1", signal: "like", at: "2026-10-14T13:00:00.000Z" }));
    assert.equal(undone.feedback?.length, 1);
    assert.equal(undone.feedback?.[0]?.signal, "cleared");
    const liked = recordFeedback(emptyTaste(), entry({ id: "look_1", signal: "like" }));
    const flipped = recordFeedback(liked, entry({ id: "look_1", signal: "dislike", at: "2026-10-14T14:00:00.000Z" }));
    assert.equal(flipped.feedback?.length, 1);
    assert.equal(flipped.feedback?.[0]?.signal, "dislike");
  });

  it("tasteProfile waits for two signals and never prints a number or a score", () => {
    const one = recordFeedback(emptyTaste(), entry({ id: "look_1", signal: "like" }));
    assert.deepEqual(tasteProfile(one), []);
    const two = recordFeedback(one, entry({ id: "look_2", signal: "like", at: "2026-10-15T12:00:00.000Z" }));
    const lines = tasteProfile(two);
    assert.ok(lines.some((line) => /likes oversized tops with straight jeans/.test(line)));
    for (const line of lines) {
      assert.equal(/\d/.test(line), false);
      assert.equal(/score|rating|star/i.test(line), false);
    }
    const boots: TasteMemory = normalizeTaste({
      feedback: [
        entry({ id: "b1", signal: "dislike", traits: ["chunky-boot"], source: "lookbook" }),
        entry({ id: "b2", signal: "dislike", traits: ["chunky-boot"], source: "lookbook", at: "2026-10-16T12:00:00.000Z" }),
      ],
    });
    assert.ok(tasteProfile(boots).includes("dislikes chunky boots"));
    const mixTaste = normalizeTaste({
      feedback: [
        entry({ id: "m1", signal: "like", traits: ["high-low"], source: "check_fit" }),
        entry({ id: "m2", signal: "like", traits: ["high-low"], source: "check_fit", at: "2026-10-16T12:00:00.000Z" }),
      ],
    });
    assert.ok(tasteProfile(mixTaste).includes("likes tailored + streetwear mixes"));
    const block = tasteProfileBlock(two);
    assert.match(block, /What you tend to like/);
    assert.equal(/\d/.test(block.replace(/What you tend to like/g, "")), false);
  });

  it("undo survives mergeTaste and cleared rows never count toward the two-signal minimum", () => {
    const liked = recordFeedback(emptyTaste(), entry({ id: "look_1", signal: "like", at: "2026-10-14T12:00:00.000Z" }));
    const undone = recordFeedback(liked, entry({ id: "look_1", signal: "like", at: "2026-10-14T13:00:00.000Z" }));
    const mergedLike = mergeTaste(undone, liked);
    assert.equal(activeFeedback(mergedLike, "look_1", "today"), null);
    assert.equal(mergedLike?.feedback?.[0]?.signal, "cleared");

    const disliked = recordFeedback(emptyTaste(), entry({ id: "look_d", signal: "dislike", source: "lookbook", at: "2026-10-14T12:00:00.000Z" }));
    const undoneDislike = recordFeedback(disliked, entry({ id: "look_d", signal: "dislike", source: "lookbook", at: "2026-10-14T14:00:00.000Z" }));
    const mergedDislike = mergeTaste(undoneDislike, disliked);
    assert.equal(activeFeedback(mergedDislike, "look_d", "lookbook"), null);

    const afterUndo = recordFeedback(undone, entry({ id: "look_1", signal: "dislike", at: "2026-10-14T15:00:00.000Z" }));
    const mergedFlip = mergeTaste(afterUndo, liked);
    assert.equal(activeFeedback(mergedFlip, "look_1", "today"), "dislike");

    const oneLike = recordFeedback(emptyTaste(), entry({ id: "look_2", signal: "like", at: "2026-10-15T12:00:00.000Z" }));
    const withCleared = normalizeTaste({
      ...oneLike,
      feedback: [
        ...(oneLike.feedback ?? []),
        entry({ id: "look_3", signal: "cleared", at: "2026-10-15T13:00:00.000Z" }),
      ],
    });
    assert.deepEqual(tasteProfile(withCleared), []);
    assert.equal(lookTasteNudge([oversized, jeans, loafer], withCleared), 1);
  });

  it("the generation nudge stays bounded, never zeros a legal look, and leaves hard rules alone", () => {
    const liked = recordFeedback(
      recordFeedback(emptyTaste(), entry({ id: "look_1", signal: "like" })),
      entry({ id: "look_2", signal: "like", at: "2026-10-15T12:00:00.000Z" }),
    );
    const pieces = [oversized, jeans, loafer];
    const plain = lookWeight(pieces, { today: "2026-10-14" });
    const nudged = lookWeight(pieces, { today: "2026-10-14", taste: liked });
    assert.ok(nudged > plain);
    assert.ok(lookTasteNudge(pieces, liked) <= 1.25);
    const disliked = normalizeTaste({
      feedback: [
        entry({ id: "d1", signal: "dislike", traits: ["loafer"] }),
        entry({ id: "d2", signal: "dislike", traits: ["loafer"], at: "2026-10-15T12:00:00.000Z" }),
      ],
    });
    const down = lookTasteNudge([oxford, chino, loafer], disliked);
    assert.ok(down < 1);
    assert.ok(down >= TASTE_NUDGE_MIN);
    assert.ok(lookWeight([oxford, chino, loafer], { today: "2026-10-14", taste: disliked }) > 0);
    const linen = g({ id: "g_lin", name: "Pink linen shirt", category: "top", subtype: "shirt", material: "linen", colors: ["pink"] });
    const flannel = g({ id: "g_flan", name: "Grey flannel trousers", category: "bottom", subtype: "trouser", material: "flannel", colors: ["grey"] });
    assert.equal(isLegal([linen, flannel, loafer], { occasion: "weekend", season: "fall" }), false);
    const draw = readFileSync(new URL("./draw.ts", import.meta.url), "utf8");
    assert.equal(draw.includes("lookTasteNudge"), true);
    const store = readFileSync(new URL("./store.ts", import.meta.url), "utf8");
    const skip = store.slice(store.indexOf("skipDrop:"), store.indexOf("saveLook:"));
    assert.equal(skip.includes("recordFeedback"), false);
    assert.equal(skip.includes("feedback"), false);
    const wear = store.slice(store.indexOf("wearToday:"), store.indexOf("skipDrop:"));
    assert.equal(wear.includes("recordFeedback"), false);
    const save = store.slice(store.indexOf("saveLook:"), store.indexOf("removeLook:"));
    assert.equal(save.includes("recordFeedback"), false);
    const today = readFileSync(new URL("../routes/index.tsx", import.meta.url), "utf8");
    const skipBtn = today.slice(today.indexOf("skipDrop()"), today.indexOf("skipDrop()") + 80);
    assert.equal(skipBtn.includes("TasteButtons"), false);
    const book = readFileSync(new URL("../routes/lookbook.tsx", import.meta.url), "utf8");
    const redress = book.slice(book.indexOf("data-redress"), book.indexOf("data-redress") + 400);
    assert.equal(redress.includes("recordFeedback"), false);
    const typed = learnFromAsk(emptyTaste(), { text: "no", garments: [oxford, chino, loafer], previousIds: ["g_ox", "g_chino", "g_loafer"], now: Date.now() });
    assert.equal((typed.feedback ?? []).length, 0);
  });

  it("stylist text chat receives tasteProfile lines next to notes", async () => {
    const liked = normalizeTaste({
      feedback: [
        entry({ id: "a", signal: "like", traits: ["loafer"] }),
        entry({ id: "b", signal: "like", traits: ["loafer"], at: "2026-10-15T12:00:00.000Z" }),
      ],
    });
    let system = "";
    const chat = async ({ messages }: { messages: { role: string; content: string }[] }) => {
      system = messages.find((m) => m.role === "system")?.content ?? "";
      return { ok: true, text: "Weekday.\nNavy oxford\nKhaki chinos\nBrown loafers\nLOOK: g_ox,g_chino,g_loafer", error: "" };
    };
    await askStylistCore(
      { prompt: "What should I wear today?", garments: [oxford, chino, loafer], taste: liked },
      { chat, loadNotes: async () => [] },
    );
    assert.match(system, /What you tend to like/);
    assert.match(system, /likes loafers/);
    assert.equal(/\bscore\b/i.test(system), false);
    const ask = readFileSync(new URL("./stylist-ask.ts", import.meta.url), "utf8");
    assert.equal(ask.includes("tasteProfileBlock"), true);
  });
});
