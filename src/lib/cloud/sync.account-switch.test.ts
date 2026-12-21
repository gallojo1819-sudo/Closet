import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../../scripts/ts-ext.mjs", import.meta.url), {
  parentURL: import.meta.url,
});

const { setSupabaseForTests } = await import("./client.ts");
const { resetCloudSyncForTests, setAccessCheckForTests, startCloudSync } = await import("./sync.ts");
const { patchAccount } = await import("./account.ts");
const { useCloset } = await import("../store.ts");
const { LOCAL_OWNER_KEY } = await import("./device-owner.ts");

function installDom(store: Map<string, string>) {
  const win = new Map<string, Set<(ev?: unknown) => void>>();
  const add = (type: string, fn: (ev?: unknown) => void) => {
    const set = win.get(type) ?? new Set();
    set.add(fn);
    win.set(type, set);
  };
  const windowFake = {
    addEventListener: (type: string, fn: (ev?: unknown) => void) => add(type, fn),
    removeEventListener: (type: string, fn: (ev?: unknown) => void) => {
      win.get(type)?.delete(fn);
    },
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
    location: { origin: "https://preview.example", pathname: "/", search: "" },
  };
  const documentFake = {
    visibilityState: "visible",
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  Object.defineProperty(globalThis, "window", { value: windowFake, configurable: true });
  Object.defineProperty(globalThis, "document", { value: documentFake, configurable: true });
}

function oxford(id: string, name: string) {
  return {
    id,
    name,
    category: "top",
    subtype: "oxford",
    colors: ["navy"],
    archived: false,
    demo: false,
    imageSrc: `sb:joe/${id}/o.jpg`,
    cutoutSrc: `sb:joe/${id}/c.jpg`,
  } as never;
}

async function waitUntil(pred: () => boolean, label: string) {
  const start = Date.now();
  while (!pred()) {
    if (Date.now() - start > 3000) throw new Error(label);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("startCloudSync account switch", () => {
  it("a different local owner and an empty cloud replaces the view and does not push local pieces", async () => {
    resetCloudSyncForTests();
    setAccessCheckForTests(async () => "beta");
    const store = new Map<string, string>();
    store.set(LOCAL_OWNER_KEY, "joe-user");
    installDom(store);
    const writes: unknown[] = [];
    const chain = {
      select() {
        return chain;
      },
      eq() {
        return chain;
      },
      maybeSingle: async () => ({ data: null, error: null }),
      insert() {
        writes.push("insert");
        return chain;
      },
      update() {
        writes.push("update");
        return chain;
      },
    };
    setSupabaseForTests({
      auth: {
        onAuthStateChange(cb: (event: string, session: unknown) => void) {
          queueMicrotask(() =>
            cb("INITIAL_SESSION", {
              user: { id: "tester-user", email: "friend@example.com" },
            }),
          );
          return { data: { subscription: { unsubscribe() {} } } };
        },
        startAutoRefresh: async () => {},
        stopAutoRefresh: async () => {},
        getSession: async () => ({ data: { session: { user: { id: "tester-user" } } } }),
      },
      from() {
        return chain;
      },
      rpc(_name: string, args: unknown) {
        writes.push(args);
        return Promise.resolve({ data: { ok: true, rev: 1, updated_at: "2026-12-21T00:00:00.000Z" }, error: null });
      },
      storage: {
        from() {
          return {
            list: async () => ({ data: [], error: null }),
            upload: async () => {
              writes.push("upload");
              return { error: null };
            },
            remove: async () => ({ error: null }),
            download: async () => ({ data: null, error: null }),
          };
        },
      },
    } as never);
    useCloset.setState({
      garments: [oxford("joe-1", "Navy oxford"), oxford("joe-2", "White oxford")],
      looks: [],
      journal: [],
      avoid: {},
      drop: null,
      refPhoto: "idb:me/ref",
      messages: [],
    });
    const stop = startCloudSync();
    try {
      await waitUntil(() => useCloset.getState().garments.length === 0, "local view was not replaced");
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(useCloset.getState().garments.length, 0);
      assert.equal(useCloset.getState().refPhoto, null);
      assert.equal(writes.length, 0, JSON.stringify(writes));
      assert.equal(store.get(LOCAL_OWNER_KEY), "tester-user");
    } finally {
      stop();
      setSupabaseForTests(null);
      patchAccount({ user: null, access: "unknown", pending: true });
      useCloset.setState({ garments: [], looks: [], journal: [], drop: null, avoid: {}, refPhoto: null });
    }
  });
});
