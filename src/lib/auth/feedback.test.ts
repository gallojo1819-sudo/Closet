import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BETA_CLOSED } from "./beta-access.ts";
import { SIGNED_OUT } from "./ai-quota.ts";
import { FEEDBACK_DAILY_CAP, handleSendFeedback, validateFeedback } from "./feedback.ts";

describe("sendFeedback validation", () => {
  it("refuses empty text", () => {
    assert.equal(validateFeedback({ text: "   " }).ok, false);
  });

  it("refuses text over 2000 characters", () => {
    assert.equal(validateFeedback({ text: "a".repeat(2001) }).ok, false);
    assert.equal(validateFeedback({ text: "a".repeat(2000) }).ok, true);
  });

  it("refuses a bad category and accepts a pill or none", () => {
    assert.equal(validateFeedback({ text: "hello", category: "stars" }).ok, false);
    const ok = validateFeedback({ text: "hello", category: "bug" });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.category, "bug");
    const none = validateFeedback({ text: "hello", category: null });
    assert.equal(none.ok, true);
    if (none.ok) assert.equal(none.category, null);
  });

  it("rate-limits 10 notes per user per day", async () => {
    const store = new Map<string, number>();
    const logs: string[] = [];
    const caller = { callerId: "u1", email: "friend@example.com", tier: "beta" as const };
    for (let i = 0; i < FEEDBACK_DAILY_CAP; i += 1) {
      const result = await handleSendFeedback({
        caller,
        input: { text: `note ${i}` },
        store,
        now: Date.UTC(2026, 11, 21, 12),
        log: (line) => logs.push(line),
      });
      assert.equal(result.ok, true);
    }
    const denied = await handleSendFeedback({
      caller,
      input: { text: "one more" },
      store,
      now: Date.UTC(2026, 11, 21, 13),
      log: (line) => logs.push(line),
    });
    assert.equal(denied.ok, false);
    assert.equal(logs.length, FEEDBACK_DAILY_CAP);
    const parsed = JSON.parse(logs[0]!) as { kind: string; text: string };
    assert.equal(parsed.kind, "closet_feedback");
    assert.equal(parsed.text, "note 0");
  });

  it("refuses a denied caller and a signed-out caller", async () => {
    const store = new Map<string, number>();
    const denied = await handleSendFeedback({
      caller: { callerId: "u2", email: "stranger@example.com", tier: "denied" },
      input: { text: "hello" },
      store,
      log: () => {
        throw new Error("denied must not log");
      },
    });
    assert.deepEqual(denied, { ok: false, error: BETA_CLOSED });
    const signedOut = await handleSendFeedback({
      caller: { callerId: null, email: null, tier: "signed_out" },
      input: { text: "hello" },
      store,
      log: () => {
        throw new Error("signed out must not log");
      },
    });
    assert.deepEqual(signedOut, { ok: false, error: SIGNED_OUT });
  });
});
