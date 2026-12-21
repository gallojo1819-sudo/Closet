import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BETA_CLOSED } from "./beta-access.ts";
import { callerGate, setTakeQuotaForTests } from "./closet-caller.ts";
import { SIGNED_OUT } from "./ai-quota.ts";

describe("callerGate invite check", () => {
  it("a denied email is refused before takeQuota", async () => {
    let takes = 0;
    setTakeQuotaForTests(async () => {
      takes += 1;
      return { ok: true };
    });
    try {
      const denied = await callerGate(
        { callerId: "u-denied", callerEmail: "stranger@example.com", sbToken: "tok" },
        "askStylist",
      );
      assert.deepEqual(denied, { ok: false, error: BETA_CLOSED });
      assert.equal(takes, 0);

      const signedOut = await callerGate({ callerId: null, callerEmail: null, sbToken: null }, "askStylist");
      assert.deepEqual(signedOut, { ok: false, error: SIGNED_OUT });
      assert.equal(takes, 0);

      const owner = await callerGate(
        { callerId: "u-owner", callerEmail: "joe@prereal.com", sbToken: "tok" },
        "askStylist",
      );
      assert.deepEqual(owner, { ok: true });
      assert.equal(takes, 1);
    } finally {
      setTakeQuotaForTests(null);
    }
  });

  it("callerGate checks the invite before takeQuota in source", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./closet-caller.ts", import.meta.url), "utf8");
    const gate = src.slice(src.indexOf("export async function callerGate"));
    const deniedAt = gate.indexOf("BETA_CLOSED");
    const takeAt = gate.indexOf("takeQuota");
    assert.ok(deniedAt > 0 && takeAt > deniedAt);
  });
});
