import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../../scripts/ts-ext.mjs", import.meta.url), {
  parentURL: import.meta.url,
});

function installMemoryIdb() {
  const rows = new Map<string, Blob>();
  const store = {
    put(value: Blob, key: string) {
      rows.set(key, value);
      return {};
    },
    get(key: string) {
      const req: { result?: Blob; onsuccess?: () => void; onerror?: () => void } = {};
      queueMicrotask(() => {
        req.result = rows.get(key);
        req.onsuccess?.();
      });
      return req;
    },
    delete(key: string) {
      rows.delete(key);
      return {};
    },
    getAllKeys() {
      const req: { result?: string[]; onsuccess?: () => void; onerror?: () => void } = {};
      queueMicrotask(() => {
        req.result = [...rows.keys()];
        req.onsuccess?.();
      });
      return req;
    },
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore() {
      return store;
    },
    transaction() {
      const tx: {
        objectStore: () => typeof store;
        oncomplete?: () => void;
        onerror?: () => void;
        error: null;
      } = {
        objectStore: () => store,
        error: null,
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open() {
        const req: {
          result: typeof db;
          onupgradeneeded?: () => void;
          onsuccess?: () => void;
          onerror?: () => void;
        } = { result: db };
        queueMicrotask(() => {
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
    },
  });
}

installMemoryIdb();

const { setSupabaseForTests } = await import("./client.ts");
const { resetCloudSyncForTests, setAccessCheckForTests, startCloudSync } = await import("./sync.ts");
const { getAccount, patchAccount } = await import("./account.ts");
const { useCloset } = await import("../store.ts");
const { LOCAL_OWNER_KEY } = await import("./device-owner.ts");
const { putClosetMeta, putImage, refImageKey, getImage, getClosetMeta } = await import("../images.ts");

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

  it("TOKEN_REFRESHED for the same owner keeps access owner", async () => {
    resetCloudSyncForTests();
    setAccessCheckForTests(async () => "owner");
    const store = new Map<string, string>();
    installDom(store);
    const authCb: { fire: ((event: string, session: unknown) => void) | null } = { fire: null };
    const chain = {
      select() {
        return chain;
      },
      eq() {
        return chain;
      },
      maybeSingle: async () => ({ data: null, error: null }),
      insert() {
        return chain;
      },
      update() {
        return chain;
      },
    };
    setSupabaseForTests({
      auth: {
        onAuthStateChange(cb: (event: string, session: unknown) => void) {
          authCb.fire = cb;
          queueMicrotask(() =>
            cb("INITIAL_SESSION", {
              user: { id: "joe-user", email: "joe@prereal.com" },
            }),
          );
          return { data: { subscription: { unsubscribe() {} } } };
        },
        startAutoRefresh: async () => {},
        stopAutoRefresh: async () => {},
        getSession: async () => ({ data: { session: { user: { id: "joe-user" } } } }),
      },
      from() {
        return chain;
      },
      rpc() {
        return Promise.resolve({ data: { ok: true, rev: 1, updated_at: "2026-12-21T00:00:00.000Z" }, error: null });
      },
      storage: {
        from() {
          return {
            list: async () => ({ data: [], error: null }),
            upload: async () => ({ error: null }),
            remove: async () => ({ error: null }),
            download: async () => ({ data: null, error: null }),
          };
        },
      },
    } as never);
    useCloset.setState({ garments: [], looks: [], journal: [], drop: null, avoid: {} });
    const stop = startCloudSync();
    try {
      await waitUntil(() => getAccount().access === "owner", "owner access did not resolve");
      authCb.fire?.("TOKEN_REFRESHED", { user: { id: "joe-user", email: "joe@prereal.com" } });
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(getAccount().access, "owner");
    } finally {
      stop();
      setSupabaseForTests(null);
      patchAccount({ user: null, access: "unknown", pending: true });
    }
  });

  it("reload after a switch does not restore the previous owner's IndexedDB closet or selfie", async () => {
    resetCloudSyncForTests();
    setAccessCheckForTests(async () => "beta");
    const store = new Map<string, string>();
    store.set(LOCAL_OWNER_KEY, "tester-user");
    store.set("closet.v6", JSON.stringify({ state: { garments: [] }, version: 0 }));
    installDom(store);
    await putClosetMeta({
      garments: [oxford("joe-1", "Navy oxford")],
      looks: [],
      journal: [],
      avoid: {},
      drop: null,
      refPhoto: refImageKey(),
      refPhotoBackup: null,
      owner: "joe-user",
    });
    await putImage(refImageKey(), new Blob(["joe-selfie"], { type: "image/jpeg" }));
    useCloset.setState({
      garments: [],
      looks: [],
      journal: [],
      avoid: {},
      drop: null,
      refPhoto: null,
      refPhotoBackup: null,
    });
    await useCloset.getState().restoreFromIdbMeta();
    await useCloset.getState().restoreRefPhoto();
    assert.equal(useCloset.getState().garments.length, 0);
    assert.equal(useCloset.getState().refPhoto, null);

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
    const stop = startCloudSync();
    try {
      await waitUntil(() => getAccount().access === "beta", "tester access did not resolve");
      await new Promise((resolve) => setTimeout(resolve, 80));
      assert.equal(useCloset.getState().garments.length, 0);
      assert.equal(useCloset.getState().refPhoto, null);
      assert.equal(writes.length, 0, JSON.stringify(writes));
    } finally {
      stop();
      setSupabaseForTests(null);
      patchAccount({ user: null, access: "unknown", pending: true });
      useCloset.setState({ garments: [], looks: [], journal: [], drop: null, avoid: {}, refPhoto: null });
    }
  });

  it("account switch overwrites the IndexedDB copy and drops the previous selfie blob", async () => {
    resetCloudSyncForTests();
    setAccessCheckForTests(async () => "beta");
    const store = new Map<string, string>();
    store.set(LOCAL_OWNER_KEY, "joe-user");
    installDom(store);
    await putClosetMeta({
      garments: [oxford("joe-1", "Navy oxford")],
      looks: [],
      owner: "joe-user",
    });
    await putImage(refImageKey(), new Blob(["joe-selfie"], { type: "image/jpeg" }));
    const chain = {
      select() {
        return chain;
      },
      eq() {
        return chain;
      },
      maybeSingle: async () => ({ data: null, error: null }),
      insert() {
        return chain;
      },
      update() {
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
      rpc() {
        return Promise.resolve({ data: { ok: true, rev: 1, updated_at: "2026-12-21T00:00:00.000Z" }, error: null });
      },
      storage: {
        from() {
          return {
            list: async () => ({ data: [], error: null }),
            upload: async () => ({ error: null }),
            remove: async () => ({ error: null }),
            download: async () => ({ data: null, error: null }),
          };
        },
      },
    } as never);
    useCloset.setState({
      garments: [oxford("joe-1", "Navy oxford")],
      looks: [],
      refPhoto: refImageKey(),
    });
    const stop = startCloudSync();
    try {
      await waitUntil(() => useCloset.getState().garments.length === 0, "switch did not clear the rack");
      await new Promise((resolve) => setTimeout(resolve, 40));
      assert.equal(await getClosetMeta(), null);
      assert.equal(await getImage(refImageKey()), null);
    } finally {
      stop();
      setSupabaseForTests(null);
      patchAccount({ user: null, access: "unknown", pending: true });
      useCloset.setState({ garments: [], looks: [], journal: [], drop: null, avoid: {}, refPhoto: null });
    }
  });
});
