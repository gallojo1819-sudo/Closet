/**
 * Uncertain brand suggestions. Device-only, not closet.v6. Skip hides the chip
 * and writes nothing on the garment. A skip is never a dislike.
 */

const KEY = "closet.brand-hint.v1";

export type BrandHint = { suggestion: string; hidden: boolean };

const memory = new Map<string, BrandHint>();
const listeners = new Set<() => void>();
const snapshots = new Map<string, BrandHint | null>();

function emit(): void {
  snapshots.clear();
  for (const fn of listeners) fn();
}

function readAll(): Record<string, BrandHint> {
  const out: Record<string, BrandHint> = {};
  for (const [id, hint] of memory) out[id] = hint;
  if (typeof localStorage === "undefined") return out;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as Record<string, BrandHint>;
    if (!parsed || typeof parsed !== "object") return out;
    for (const [id, hint] of Object.entries(parsed)) {
      if (!hint || typeof hint.suggestion !== "string") continue;
      out[id] = { suggestion: hint.suggestion, hidden: hint.hidden === true };
    }
  } catch {
    /* private mode */
  }
  return out;
}

function writeAll(all: Record<string, BrandHint>): void {
  memory.clear();
  for (const [id, hint] of Object.entries(all)) memory.set(id, hint);
  if (typeof localStorage === "undefined") {
    emit();
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
  emit();
}

export function subscribeBrandHints(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function brandHintFor(id: string): BrandHint | null {
  if (snapshots.has(id)) return snapshots.get(id) ?? null;
  const hint = readAll()[id];
  const next = !hint || hint.hidden || !hint.suggestion ? null : hint;
  snapshots.set(id, next);
  return next;
}

export function offerBrandHint(id: string, suggestion: string): void {
  const brand = suggestion.trim();
  if (!id || !brand) return;
  const all = readAll();
  const prev = all[id];
  if (prev?.hidden) return;
  all[id] = { suggestion: brand, hidden: false };
  writeAll(all);
}

/** Skip: hide the chip. The garment is unchanged. */
export function skipBrandHint(id: string): void {
  const all = readAll();
  const prev = all[id];
  all[id] = { suggestion: prev?.suggestion ?? "", hidden: true };
  writeAll(all);
}

export function clearBrandHint(id: string): void {
  const all = readAll();
  if (!(id in all)) return;
  delete all[id];
  writeAll(all);
}

/** Tests reset the in-memory map. Does not touch closet.v6. */
export function resetBrandHints(): void {
  memory.clear();
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* */
    }
  }
  emit();
}
