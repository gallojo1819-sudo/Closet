import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { onboardingView, type OnboardingInput } from "./onboarding.ts";

function base(over: Partial<OnboardingInput> = {}): OnboardingInput {
  return {
    signedIn: true,
    access: "beta",
    hydrated: true,
    realCount: 0,
    dismissed: false,
    seen: false,
    openedCheck: false,
    openedToday: false,
    ...over,
  };
}

describe("onboarding card", () => {
  it("shows for an allowed signed-in user with 0, 1, or 2 pieces", () => {
    for (const n of [0, 1, 2]) {
      const view = onboardingView(base({ realCount: n }));
      assert.equal(view.show, true, String(n));
      assert.equal(view.step, 1);
      assert.equal(view.progress, `${n}/3 pieces added`);
      assert.equal(view.step2Locked, true);
    }
  });

  it("unlocks step 2 at 3 pieces", () => {
    const view = onboardingView(base({ realCount: 3, seen: true }));
    assert.equal(view.show, true);
    assert.equal(view.step, 2);
    assert.equal(view.step2Locked, false);
    assert.equal(view.progress, "3/3 pieces added");
  });

  it("hides when dismissed", () => {
    assert.equal(onboardingView(base({ dismissed: true })).show, false);
  });

  it("hides when signed out", () => {
    assert.equal(onboardingView(base({ signedIn: false })).show, false);
  });

  it("never shows for a populated owner closet that did not start onboarding", () => {
    const view = onboardingView(
      base({ access: "owner", realCount: 157, seen: false, openedToday: false }),
    );
    assert.equal(view.show, false);
  });

  it("auto-hides at 3+ pieces once Check My Fit or Today was opened", () => {
    assert.equal(onboardingView(base({ realCount: 3, seen: true, openedCheck: true })).show, false);
    assert.equal(onboardingView(base({ realCount: 4, seen: true, openedToday: true })).show, false);
  });
});
