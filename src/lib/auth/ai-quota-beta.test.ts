import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  AI_FN_BUCKET,
  AI_LIMITS,
  BETA_LIMITS,
  SIGNED_OUT,
  betaLimitMessage,
  isGateMessage,
  limitsForTier,
  readBetaLimits,
  type AiBucket,
} from "./ai-quota.ts";
import { BETA_CLOSED } from "./beta-access.ts";

const BUCKETS: AiBucket[] = ["chat", "vision", "image", "search", "lens", "outfit_check", "tryon", "cleanup"];

describe("beta AI caps", () => {
  it("owner limits equal today's defaults", () => {
    assert.deepEqual(limitsForTier("owner"), AI_LIMITS);
    assert.equal(AI_LIMITS.chat.hour, 60);
    assert.equal(AI_LIMITS.chat.day, 300);
    assert.equal(AI_LIMITS.vision.hour, 300);
    assert.equal(AI_LIMITS.vision.day, 1500);
    assert.equal(AI_LIMITS.image.hour, 150);
    assert.equal(AI_LIMITS.image.day, 600);
    assert.equal(AI_LIMITS.search.hour, 100);
    assert.equal(AI_LIMITS.search.day, 400);
    assert.equal(AI_LIMITS.lens.hour, 40);
    assert.equal(AI_LIMITS.lens.day, 80);
    assert.equal(AI_LIMITS.tryon.hour, 30);
    assert.equal(AI_LIMITS.tryon.day, 90);
    assert.equal(AI_LIMITS.outfit_check.hour, 20);
    assert.equal(AI_LIMITS.outfit_check.day, 20);
    assert.equal(AI_LIMITS.cleanup.hour, 30);
    assert.equal(AI_LIMITS.cleanup.day, 60);
  });

  it("beta limits are tighter on every bucket", () => {
    const beta = limitsForTier("beta");
    assert.deepEqual(beta, BETA_LIMITS);
    assert.deepEqual(beta.chat, { hour: 30, day: 100 });
    assert.deepEqual(beta.vision, { hour: 120, day: 400 });
    assert.deepEqual(beta.image, { hour: 40, day: 120 });
    assert.deepEqual(beta.search, { hour: 30, day: 80 });
    assert.deepEqual(beta.lens, { hour: 8, day: 12 });
    assert.deepEqual(beta.tryon, { hour: 5, day: 15 });
    assert.deepEqual(beta.outfit_check, { hour: 10, day: 15 });
    assert.deepEqual(beta.cleanup, { hour: 10, day: 20 });
    for (const bucket of BUCKETS) {
      assert.ok(beta[bucket].hour < AI_LIMITS[bucket].hour, bucket);
      assert.ok(beta[bucket].day < AI_LIMITS[bucket].day, bucket);
    }
  });

  it("AI_BETA_LIMIT env overrides apply", () => {
    const prevHour = process.env.AI_BETA_LIMIT_CHAT_HOUR;
    const prevDay = process.env.AI_BETA_LIMIT_CHAT_DAY;
    process.env.AI_BETA_LIMIT_CHAT_HOUR = "7";
    process.env.AI_BETA_LIMIT_CHAT_DAY = "11";
    try {
      const next = readBetaLimits();
      assert.equal(next.chat.hour, 7);
      assert.equal(next.chat.day, 11);
      assert.equal(next.vision.hour, 120);
    } finally {
      if (prevHour === undefined) delete process.env.AI_BETA_LIMIT_CHAT_HOUR;
      else process.env.AI_BETA_LIMIT_CHAT_HOUR = prevHour;
      if (prevDay === undefined) delete process.env.AI_BETA_LIMIT_CHAT_DAY;
      else process.env.AI_BETA_LIMIT_CHAT_DAY = prevDay;
    }
  });

  it("the beta cap message is friendly, and both it and BETA_CLOSED are gate messages", () => {
    assert.equal(betaLimitMessage(30), "You've hit today's beta limit for this. Try again in a minute.");
    assert.equal(betaLimitMessage(700), "You've hit today's beta limit for this. Try again in 12 min.");
    assert.equal(betaLimitMessage(8000), "You've hit today's beta limit for this. Try again in 3 hr.");
    assert.equal(isGateMessage(betaLimitMessage(700)), true);
    assert.equal(isGateMessage(BETA_CLOSED), true);
    assert.equal(isGateMessage(SIGNED_OUT), true);
    assert.equal(AI_FN_BUCKET.judgeSingleGarment, "vision");
  });
});
