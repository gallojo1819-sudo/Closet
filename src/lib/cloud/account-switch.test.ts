import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mergeForSync } from "./commit.ts";
import {
  mayRestoreDeviceCopy,
  planAccountLink,
  readLocalOwner,
  shouldReplaceLocalRack,
  writeLocalOwner,
  LOCAL_OWNER_KEY,
  LAST_KEY,
} from "./device-owner.ts";
import type { CloudMeta } from "./merge.ts";

function meta(ids: string[], extra: Partial<CloudMeta> = {}): CloudMeta {
  return {
    garments: ids.map((id) => ({ id, demo: false, name: id })),
    looks: [],
    journal: [],
    avoid: {},
    drop: null,
    refPhoto: false,
    v: 6,
    ...extra,
  };
}

describe("account switch on a shared device", () => {
  it("a different local owner and an empty cloud does not adopt or push local pieces", () => {
    const local = meta(["joe-1", "joe-2"]);
    const plan = planAccountLink({
      userId: "tester",
      localOwner: "joe",
      local,
      cloud: null,
    });
    assert.equal(plan.action, "replace");
    assert.equal(plan.adoptLocal, false);
    assert.deepEqual(
      plan.next.garments.map((g) => g.id),
      [],
    );
    assert.equal(plan.next.refPhoto, false);
  });

  it("the same owner keeps today's merge, including empty-cloud local pieces", () => {
    const local = meta(["joe-1"]);
    const plan = planAccountLink({
      userId: "joe",
      localOwner: "joe",
      local,
      cloud: null,
    });
    assert.equal(plan.action, "merge");
    assert.equal(plan.adoptLocal, true);
    assert.deepEqual(
      plan.next.garments.map((g) => g.id),
      ["joe-1"],
    );
    const merged = mergeForSync({
      local,
      cloud: null,
      tombstones: { garments: [], looks: [] },
      base: null,
    });
    assert.deepEqual(
      merged.garments.map((g) => g.id),
      plan.next.garments.map((g) => g.id),
    );
  });

  it("no owner marker adopts local pieces as today", () => {
    const local = meta(["phone-1"]);
    assert.equal(shouldReplaceLocalRack(null, "tester", 1), false);
    const plan = planAccountLink({
      userId: "tester",
      localOwner: null,
      local,
      cloud: null,
    });
    assert.equal(plan.action, "merge");
    assert.equal(plan.adoptLocal, true);
    assert.deepEqual(
      plan.next.garments.map((g) => g.id),
      ["phone-1"],
    );
  });

  it("demo pieces are never adopted", () => {
    const local = meta([]);
    local.garments = [{ id: "demo-1", demo: true, name: "Sample oxford" }];
    const plan = planAccountLink({
      userId: "tester",
      localOwner: null,
      local,
      cloud: null,
    });
    assert.equal(plan.next.garments.length, 0);
  });

  it("closet.cloud.last is the owner marker when closet.local.owner is absent", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    store.set(LAST_KEY, JSON.stringify({ userId: "joe", ids: ["joe-1"] }));
    assert.equal(readLocalOwner(storage), "joe");
    writeLocalOwner("tester", [], storage);
    assert.equal(store.get(LOCAL_OWNER_KEY), "tester");
    assert.equal(readLocalOwner(storage), "tester");
  });

  it("does not restore an IndexedDB copy stamped for another owner", () => {
    assert.equal(
      mayRestoreDeviceCopy({ localOwner: "tester", copyOwner: "joe", signedInUserId: "tester" }),
      false,
    );
    assert.equal(
      mayRestoreDeviceCopy({ localOwner: "joe", copyOwner: "joe", signedInUserId: "joe" }),
      true,
    );
    assert.equal(
      mayRestoreDeviceCopy({ localOwner: null, copyOwner: null, signedInUserId: null }),
      true,
    );
  });
});
