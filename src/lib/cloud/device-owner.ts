/**
 * Which account owns the rack cached on this device. Pure helpers plus localStorage
 * read/write. A different owner with real pieces must not merge into the next account.
 */
import { mergeForSync } from "./commit.ts";
import { accountPool, type CloudMeta } from "./merge.ts";

export const LAST_KEY = "closet.cloud.last";
export const LOCAL_OWNER_KEY = "closet.local.owner";

export type LastSnap = { userId: string; ids: string[] };

export type LinkPlan = {
  action: "merge" | "replace";
  next: CloudMeta;
  /** True when local real pieces may be written to this account (today's merge/push). */
  adoptLocal: boolean;
};

function emptyMeta(): CloudMeta {
  return {
    garments: [],
    looks: [],
    journal: [],
    avoid: {},
    drop: null,
    refPhoto: false,
    v: 6,
  };
}

/** Real (non-demo) live pieces on the local rack. */
export function localRealCount(meta: CloudMeta): number {
  return accountPool(meta.garments).filter((g) => g.tombstone !== true).length;
}

/** Drop sample/demo pieces and looks that only those pieces held. */
export function stripDemo(meta: CloudMeta): CloudMeta {
  const garments = meta.garments.filter((g) => g.demo !== true);
  const live = new Set(garments.filter((g) => g.tombstone !== true).map((g) => g.id));
  const looks = meta.looks.filter(
    (look) => look.tombstone === true || look.garmentIds.every((id) => live.has(id)),
  );
  return { ...meta, garments, looks };
}

/**
 * Different local owner and a real local rack: replace the view with this user's cloud.
 * No marker: adopt as today. Same owner: merge as today.
 */
export function shouldReplaceLocalRack(
  localOwner: string | null,
  userId: string,
  realCount: number,
): boolean {
  if (!localOwner) return false;
  if (localOwner === userId) return false;
  return realCount > 0;
}

export function cloudOnlyMeta(cloud: CloudMeta | null): CloudMeta {
  if (!cloud) return emptyMeta();
  return {
    ...cloud,
    garments: cloud.garments.filter((g) => g.demo !== true),
    looks: cloud.looks,
    refPhoto: Boolean(cloud.refPhoto),
  };
}

/**
 * Plan the first link for an allowed signed-in user.
 * Demo pieces are stripped first and never adopted.
 */
export function planAccountLink(opts: {
  userId: string;
  localOwner: string | null;
  local: CloudMeta;
  cloud: CloudMeta | null;
  tombstones?: { garments: string[]; looks: string[] };
  base?: CloudMeta | null;
}): LinkPlan {
  const local = stripDemo(opts.local);
  const realCount = localRealCount(local);
  if (shouldReplaceLocalRack(opts.localOwner, opts.userId, realCount)) {
    return { action: "replace", next: cloudOnlyMeta(opts.cloud), adoptLocal: false };
  }
  const next = mergeForSync({
    local,
    cloud: opts.cloud,
    tombstones: opts.tombstones ?? { garments: [], looks: [] },
    base: opts.base ?? null,
  });
  return { action: "merge", next: stripDemo(next), adoptLocal: true };
}

/**
 * Whether the IndexedDB closet copy / selfie may be restored onto this device view.
 * A copy stamped for another owner, or a local-owner marker that is not the signed-in
 * user, must not come back after a reload.
 */
export function mayRestoreDeviceCopy(opts: {
  localOwner: string | null;
  copyOwner: string | null;
  signedInUserId: string | null;
}): boolean {
  if (opts.copyOwner && opts.localOwner && opts.copyOwner !== opts.localOwner) return false;
  if (opts.signedInUserId && opts.copyOwner && opts.copyOwner !== opts.signedInUserId) return false;
  if (opts.signedInUserId && opts.localOwner && opts.localOwner !== opts.signedInUserId) return false;
  return true;
}

export function readLocalOwner(storage?: Pick<Storage, "getItem"> | null): string | null {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return null;
  try {
    const marked = store.getItem(LOCAL_OWNER_KEY);
    if (marked && marked.trim()) return marked.trim();
    const raw = store.getItem(LAST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: unknown };
    return typeof parsed.userId === "string" && parsed.userId ? parsed.userId : null;
  } catch {
    return null;
  }
}

export function writeLocalOwner(
  userId: string,
  ids: string[],
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(LOCAL_OWNER_KEY, userId);
    const snap: LastSnap = { userId, ids };
    store.setItem(LAST_KEY, JSON.stringify(snap));
  } catch {
    /* private mode */
  }
}
