/**
 * The chapter key follows the engine version and the page filters.
 * A different reading is a different chapter. No network.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ENGINE_VERSION } from "./engine-store.ts";
import { bookCacheKey } from "./lookbook-book-cache.ts";

describe("book cache key", () => {
  it("a new temperature is a new key, and the engine version is on every key", () => {
    const cool = bookCacheKey("preppy:fall::157:0:58:false:false:", 0);
    const warm = bookCacheKey("preppy:fall::157:0:82:false:false:", 0);
    assert.notEqual(cool, warm);
    assert.equal(cool.startsWith(`${ENGINE_VERSION}:`), true);
    assert.equal(warm.startsWith(`${ENGINE_VERSION}:`), true);
    assert.equal(bookCacheKey("preppy:fall::157:0:58:false:false:", 0), cool);
  });
});
