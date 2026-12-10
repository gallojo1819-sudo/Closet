/**
 * Rendered catalog photos. Its own database: never closet-images, closet.v6 or closet_meta.
 * A miss or no IndexedDB means the photo is rendered again.
 */

const DB_NAME = "closet-uniform-cache";
const STORE = "entries";
/** Newest-touched entries kept. Older renders fall off. */
const KEEP = 400;

type Row = { key: string; at: number; blob: Blob };

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  if (typeof indexedDB === "undefined") return (opening = Promise.resolve(null));
  opening = new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return opening;
}

export async function readUniform(key: string): Promise<Blob | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
    req.onsuccess = () => {
      const row = req.result as Row | undefined;
      resolve(row?.blob ?? null);
    };
    req.onerror = () => resolve(null);
  });
}

export async function writeUniform(key: string, blob: Blob): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.put({ key, at: Date.now(), blob } satisfies Row);
    const all = store.getAll();
    all.onsuccess = () => {
      const rows = ((all.result as Row[]) ?? []).slice().sort((a, b) => b.at - a.at);
      for (const row of rows.slice(KEEP)) store.delete(row.key);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
    tx.onabort = () => resolve();
  });
}
