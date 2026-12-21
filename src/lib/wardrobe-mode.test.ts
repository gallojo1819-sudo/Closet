import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clearOtherWardrobeModes,
  hasWardrobeChoice,
  readWardrobeMode,
  WARDROBE_KEY_PREFIX,
  wardrobeOwner,
  wardrobeStorageKey,
  writeWardrobeMode,
  type WardrobeStorage,
} from "./wardrobe-mode.ts";

function memory(init?: Record<string, string>): WardrobeStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(init ?? {}));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    key: (index) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
}

describe("wardrobe mode", () => {
  it("missing, invalid, empty, and thrown storage read mens", () => {
    const store = memory();
    assert.equal(readWardrobeMode("owner-a", store), "mens");
    assert.equal(hasWardrobeChoice("owner-a", store), false);
    store.setItem(wardrobeStorageKey("owner-a"), "nope");
    assert.equal(readWardrobeMode("owner-a", store), "mens");
    assert.equal(readWardrobeMode("owner-a", null), "mens");
    const broken: WardrobeStorage = {
      getItem: () => {
        throw new Error("private");
      },
      setItem: () => {
        throw new Error("private");
      },
      removeItem: () => {
        throw new Error("private");
      },
    };
    assert.equal(readWardrobeMode("owner-a", broken), "mens");
  });

  it("writes only this owner's key and keeps mens as a real choice", () => {
    const store = memory({ "closet.v6": "{\"garments\":[]}", closet_meta: "1", "closet-images": "1" });
    writeWardrobeMode("owner-a", "mens", store);
    assert.equal(store.data.get(wardrobeStorageKey("owner-a")), "mens");
    assert.equal(hasWardrobeChoice("owner-a", store), true);
    assert.equal(readWardrobeMode("owner-a", store), "mens");
    writeWardrobeMode("owner-a", "womens", store);
    assert.equal(readWardrobeMode("owner-a", store), "womens");
    assert.equal(store.data.get("closet.v6"), "{\"garments\":[]}");
    assert.equal(store.data.get("closet_meta"), "1");
    assert.deepEqual(
      [...store.data.keys()].filter((key) => key.startsWith(WARDROBE_KEY_PREFIX)),
      [wardrobeStorageKey("owner-a")],
    );
  });

  it("does not carry one account's mode to another", () => {
    const store = memory();
    writeWardrobeMode(wardrobeOwner("user-1"), "womens", store);
    writeWardrobeMode(wardrobeOwner("user-2"), "both", store);
    assert.equal(readWardrobeMode(wardrobeOwner("user-1"), store), "womens");
    assert.equal(readWardrobeMode(wardrobeOwner("user-2"), store), "both");
    assert.equal(readWardrobeMode(wardrobeOwner("user-3"), store), "mens");
    clearOtherWardrobeModes("user-1", store);
    assert.equal(readWardrobeMode(wardrobeOwner("user-1"), store), "womens");
    assert.equal(hasWardrobeChoice(wardrobeOwner("user-2"), store), false);
    assert.equal(wardrobeOwner("  "), "local");
    assert.equal(wardrobeOwner(null), "local");
  });

  it("the account switch and onboarding picker are in the shell", () => {
    const account = readFileSync(new URL("../components/shell/account-chip.tsx", import.meta.url), "utf8");
    const card = readFileSync(new URL("../components/shell/onboarding-card.tsx", import.meta.url), "utf8");
    const choices = readFileSync(new URL("../components/shell/wardrobe-choices.tsx", import.meta.url), "utf8");
    assert.match(choices, /How do you dress\?/);
    assert.match(choices, /You can change this anytime\./);
    assert.match(choices, /Men's/);
    assert.match(choices, /Women's/);
    assert.match(choices, /Both/);
    assert.match(choices, /aria-pressed/);
    assert.match(account, /WardrobeChoices/);
    assert.match(card, /hasWardrobeChoice/);
    assert.match(card, /WardrobeChoices/);
    assert.equal(/score|rating|%|shop|price/i.test(choices), false);
  });
});
