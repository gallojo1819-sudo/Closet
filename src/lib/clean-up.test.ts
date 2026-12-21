/**
 * Opt-in clean-up. No paid call: print and judge are injected.
 * Toggle off makes zero image edits. A passing clean-up makes one, writes only :r,
 * and leaves the cover alone until Use this. A failed check is not offered.
 */
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AI_LIMITS,
  CLEANUP_MONTHLY_CAP,
  DAY_SECONDS,
  HOUR_SECONDS,
  limitMessage,
  runCleanupPrint,
  takeCleanupMonth,
  takeLocal,
  windowStart,
} from "./auth/ai-quota.ts";
import {
  CLEAN_UP_COST,
  CLEAN_UP_HIDDEN,
  CLEANUP_FIDELITY,
  cleanUpWanted,
  cleanupEditFields,
  coverChoiceOf,
  printsOnUpload,
  runCleanUp,
  setCleanUpWanted,
  shownCoverKey,
  photoChoicePatch,
  renderChoicePatch,
} from "./clean-up.ts";
import { imageKey } from "./images.ts";

const ID = "g_clean";

describe("clean-up upload", () => {
  it("with the toggle off, an upload makes no print call", async () => {
    setCleanUpWanted(false);
    assert.equal(cleanUpWanted(), false);
    assert.equal(printsOnUpload(false), 0);
    let calls = 0;
    if (printsOnUpload(cleanUpWanted()) === 1) calls += 1;
    assert.equal(calls, 0);
    const studio = readFileSync(new URL("../components/add/studio.tsx", import.meta.url), "utf8");
    const land = studio.slice(studio.indexOf("const landMatte"), studio.indexOf("const pullWornBox"));
    assert.match(land, /if \(cleanUpWanted\(\)\) enqueuePrint\(opts\.id, opts\.original\)/);
    assert.equal((land.match(/enqueuePrint\(/g) ?? []).length, 1);
    assert.match(studio, /const \[cleanPhotos, setCleanPhotos\] = useState\(false\)/);
    assert.match(studio, /data-clean-up-toggle/);
    assert.match(studio, /CLEAN_UP_COST/);
    assert.match(studio, /if \(cleanUpWanted\(\)\) enqueuePrint\(id, original\)/);
  });
});

describe("clean-up render", () => {
  it("one image edit, then original versus render, and nothing is written over :o or :c", async () => {
    const writes: string[] = [];
    let edits = 0;
    const pass = await runCleanUp({
      id: ID,
      original: "data:image/jpeg;base64,aa",
      print: async () => {
        edits += 1;
        return { ok: true, image: "data:image/jpeg;base64,render" };
      },
      judge: async () => JSON.stringify({ clean: true, why: "" }),
      guard: async () => true,
      saveRender: async (key) => {
        writes.push(key);
      },
    });
    assert.equal(edits, 1);
    assert.equal(pass.printCalls, 1);
    assert.equal(pass.offered, true);
    assert.deepEqual(writes, [imageKey(ID, "r")]);
    assert.equal(writes.some((key) => key.endsWith(":o") || key.endsWith(":c")), false);
    assert.deepEqual(renderChoicePatch(), { coverChoice: "render" });
    assert.equal("cutoutSrc" in renderChoicePatch(), false);
    assert.equal("imageSrc" in renderChoicePatch(), false);
    assert.deepEqual(photoChoicePatch(), { coverChoice: "photo" });
    assert.equal("cutoutSrc" in photoChoicePatch(), false);
    assert.equal(coverChoiceOf({}), "photo");
    assert.equal(coverChoiceOf({ coverChoice: "photo" }), "photo");
    assert.equal(
      shownCoverKey({ id: ID, cutoutSrc: imageKey(ID, "c"), coverChoice: "render" }),
      imageKey(ID, "r"),
    );
    assert.equal(shownCoverKey({ id: ID, cutoutSrc: imageKey(ID, "c") }), imageKey(ID, "c"));
  });

  it("a render that fails the check is not offered and is not saved", async () => {
    let edits = 0;
    let guarded = 0;
    const fail = await runCleanUp({
      id: ID,
      original: "data:image/jpeg;base64,aa",
      print: async () => {
        edits += 1;
        return { ok: true, image: "data:image/jpeg;base64,bad" };
      },
      judge: async () => JSON.stringify({ clean: false, why: "extra garment" }),
      guard: async () => {
        guarded += 1;
        return true;
      },
      saveRender: async () => {
        throw new Error("failed render must not be saved");
      },
    });
    assert.equal(edits, 1);
    assert.equal(fail.printCalls, 1);
    assert.equal(fail.offered, false);
    assert.equal(fail.writtenKey, null);
    assert.equal(guarded, 0);
    assert.equal(CLEAN_UP_HIDDEN.length > 0, true);
  });

  it("the print queue writes :r only and does not patch the garment", () => {
    const src = readFileSync(new URL("./print-queue.ts", import.meta.url), "utf8");
    const fn = src.slice(src.indexOf("export async function startCleanUp"), src.indexOf("export function queueCleanUp"));
    assert.match(fn, /cleanup: true/);
    assert.match(fn, /imageKey\(id, "r"\)/);
    assert.equal(fn.includes("updateGarment"), false);
    assert.equal(fn.includes('imageKey(id, "c")'), false);
    assert.equal(fn.includes('imageKey(id, "o")'), false);
    assert.match(fn, /await guardedPlatePatch\(\{/);
    assert.match(src, /judgeHeldPlate/);
  });
});

describe("clean-up cost and cap", () => {
  it("pins 1K low, the fidelity line, and the monthly cap Joe sets", () => {
    assert.equal(CLEAN_UP_COST, "about 5¢");
    assert.deepEqual(cleanupEditFields(), { resolution: "1k", quality: "low" });
    assert.match(CLEANUP_FIDELITY, /Keep the exact colour, pattern, knit, logos and text\./);
    assert.match(CLEANUP_FIDELITY, /Do not add or remove details\./);
    assert.match(CLEANUP_FIDELITY, /Neatly folded or flat-laid as a product image\./);
    assert.equal(CLEANUP_MONTHLY_CAP, 200);
    const ai = readFileSync(new URL("./ai.ts", import.meta.url), "utf8");
    const block = ai.slice(ai.indexOf("export const printGarment"), ai.indexOf("const CLASSIFY_PROMPT"));
    const gateAt = block.indexOf("callerGate(");
    const dayAt = block.indexOf("takeQuota(");
    const capAt = block.indexOf("takeCleanupMonthFor(");
    const editAt = block.indexOf("imagineEdit(");
    assert.ok(gateAt > 0 && dayAt > gateAt && capAt > dayAt && editAt > capAt);
    assert.match(block, /takeQuota\(callerId \?\? "", token, "cleanup", allowedTier\)/);
    assert.match(block, /cleanupEditFields\(\)/);
    assert.match(block, /CLEANUP_FIDELITY/);
    assert.equal(AI_LIMITS.cleanup.hour, 30);
    assert.equal(AI_LIMITS.cleanup.day, 60);
    const store = new Map<string, number>();
    const now = Date.UTC(2026, 11, 15);
    for (let i = 0; i < 3; i += 1) assert.deepEqual(takeCleanupMonth(store, "acct", now, 3), { ok: true });
    assert.deepEqual(takeCleanupMonth(store, "acct", now, 3), { ok: false });
    assert.deepEqual(takeCleanupMonth(store, "other", now, 3), { ok: true });
    assert.deepEqual(takeCleanupMonth(store, "acct", Date.UTC(2027, 0, 1), 3), { ok: true });
  });

  it("the 61st clean-up in a day is denied before any image edit", async () => {
    const store = new Map<string, number>();
    const start = windowStart(Date.UTC(2026, 11, 15, 12), DAY_SECONDS);
    let allowed = 0;
    for (let hour = 0; hour < 3; hour += 1) {
      for (let i = 0; i < 30; i += 1) {
        const now = start + hour * HOUR_SECONDS * 1000 + i * 1000;
        if (takeLocal(store, "acct", "cleanup", now).ok) allowed += 1;
      }
    }
    assert.equal(allowed, 60);
    const denied = takeLocal(store, "acct", "cleanup", start + 3 * HOUR_SECONDS * 1000);
    assert.equal(denied.ok, false);
    let edits = 0;
    let months = 0;
    const result = await runCleanupPrint({
      callerId: "acct",
      takeDay: async () => denied,
      takeMonth: () => {
        months += 1;
        return { ok: true };
      },
      edit: async () => {
        edits += 1;
        return { ok: true as const, image: "data:image/jpeg;base64,no" };
      },
    });
    assert.equal(edits, 0);
    assert.equal(months, 0);
    assert.equal(result.ok, false);
    if (!result.ok && "error" in result) {
      assert.equal(result.error, limitMessage(denied.ok ? 1 : denied.retryAfterSec));
    }
  });

  it("a denied cleanup quota makes no image edit", async () => {
    let edits = 0;
    const result = await runCleanupPrint({
      callerId: "acct",
      takeDay: async () => ({ ok: false, retryAfterSec: 120 }),
      takeMonth: () => {
        throw new Error("month runs only after the day bucket allows");
      },
      edit: async () => {
        edits += 1;
        return { ok: true as const, image: "data:image/jpeg;base64,no" };
      },
    });
    assert.equal(edits, 0);
    assert.deepEqual(result, { ok: false, error: limitMessage(120) });
  });


  it("names no provider in the clean-up copy and does not rewrite the closet wholesale", () => {
    const banned = /grok|xai|x\.ai|photoroom|openai|kling|\bfashn\b|fal\.ai/i;
    for (const rel of ["./clean-up.ts", "../components/closet/clean-up-panel.tsx", "../components/add/studio.tsx"]) {
      const src = readFileSync(new URL(rel, import.meta.url), "utf8");
      if (rel.endsWith("studio.tsx")) {
        const toggle = src.slice(src.indexOf("data-clean-up-toggle"), src.indexOf("Take photo"));
        assert.equal(banned.test(toggle), false, rel);
        assert.match(toggle, /CLEAN_UP_COST/);
      } else {
        assert.equal(banned.test(src), false, rel);
      }
      assert.equal(src.includes("closet.v6"), false, rel);
      assert.equal(src.includes("closet_meta"), false, rel);
      assert.equal(src.includes("putClosetMeta"), false, rel);
    }
    const queue = readFileSync(new URL("./print-queue.ts", import.meta.url), "utf8");
    const fn = queue.slice(queue.indexOf("export async function startCleanUp"), queue.indexOf("export function queueCleanUp"));
    assert.equal(fn.includes("closet.v6"), false);
    assert.equal(fn.includes("putClosetMeta"), false);
  });
});
