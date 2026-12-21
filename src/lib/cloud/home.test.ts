import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { allowSampleRack } from "./home.ts";

describe("sample rack", () => {
  it("signed-in never loads the sample rack", () => {
    assert.equal(allowSampleRack(true), false);
    assert.equal(allowSampleRack(false), true);
  });
});
