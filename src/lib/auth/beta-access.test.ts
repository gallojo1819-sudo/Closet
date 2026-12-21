import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  accessTier,
  betaAllowedEmails,
  callerAccessTier,
  ownerEmails,
  parseEmailList,
} from "./beta-access.ts";

describe("parseEmailList", () => {
  it("splits, trims, lowercases, and drops empties", () => {
    assert.deepEqual(parseEmailList("  Friend1@Example.com, friend2@example.com ,,"), [
      "friend1@example.com",
      "friend2@example.com",
    ]);
    assert.deepEqual(parseEmailList(undefined), []);
    assert.deepEqual(parseEmailList(""), []);
  });
});

describe("accessTier", () => {
  it("defaults the owner to joe@prereal.com, any case or spacing", () => {
    assert.deepEqual(ownerEmails({}), ["joe@prereal.com"]);
    assert.equal(accessTier("joe@prereal.com", {}), "owner");
    assert.equal(accessTier("  JOE@Prereal.COM  ", {}), "owner");
  });

  it("OWNER_EMAILS overrides the default owner list", () => {
    const env = { OWNER_EMAILS: "owner@example.com, other@example.com" };
    assert.equal(accessTier("owner@example.com", env), "owner");
    assert.equal(accessTier("joe@prereal.com", env), "denied");
  });

  it("an invited email is beta, any case or spacing", () => {
    const env = { BETA_ALLOWED_EMAILS: " Friend1@Example.com , friend2@example.com" };
    assert.deepEqual(betaAllowedEmails(env), ["friend1@example.com", "friend2@example.com"]);
    assert.equal(accessTier("friend1@example.com", env), "beta");
    assert.equal(accessTier("  FRIEND2@example.COM", env), "beta");
  });

  it("an uninvited signed-in email is denied", () => {
    assert.equal(accessTier("stranger@example.com", { BETA_ALLOWED_EMAILS: "friend@example.com" }), "denied");
  });

  it("an empty beta list allows only owners", () => {
    assert.equal(accessTier("friend@example.com", { BETA_ALLOWED_EMAILS: "" }), "denied");
    assert.equal(accessTier("joe@prereal.com", { BETA_ALLOWED_EMAILS: "" }), "owner");
  });

  it("a null or empty email is denied", () => {
    assert.equal(accessTier(null, {}), "denied");
    assert.equal(accessTier("", {}), "denied");
    assert.equal(accessTier("   ", {}), "denied");
  });

  it("the owner list wins when an email is on both lists", () => {
    const env = { OWNER_EMAILS: "joe@prereal.com", BETA_ALLOWED_EMAILS: "joe@prereal.com" };
    assert.equal(accessTier("joe@prereal.com", env), "owner");
  });

  it("the local-dev caller is owner even with no email", () => {
    assert.equal(callerAccessTier("dev-local", null, {}), "owner");
    assert.equal(callerAccessTier("u1", null, {}), "denied");
  });
});
