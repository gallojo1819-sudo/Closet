/**
 * Pair-level taste keys. Pure: no React, no store, no network.
 * Exact garment pairs and reusable attribute pairs sit beside the trait tags.
 * A swap row is not a look verdict, so it carries no pair keys.
 */
import { cutFitOf, legOf, lengthOf } from "./cut-read.ts";
import { shoeFamily } from "./houses.ts";
import { oversizedOf } from "./stylist/oversized.ts";
import type { TasteFeedback, TasteMemory } from "./taste.ts";
import type { Garment } from "./types.ts";

export const PAIR_SIGNAL_MIN = 2;
export const PAIR_KEY_CAP = 24;
export const PAIR_KEY_LEN = 80;
/** Liked pairs draw a little more often. Never a veto, never a zero. */
export const PAIR_NUDGE_UP = 1.06;
/** Disliked pairs draw a little less often. A legal look stays in rotation. */
export const PAIR_NUDGE_DOWN = 0.94;
export const PAIR_NUDGE_MIN = 0.85;
export const PAIR_NUDGE_MAX = 1.15;

const EXACT_SLOTS: readonly (readonly [string, string])[] = [
  ["bottom", "top"],
  ["outer", "top"],
  ["bottom", "outer"],
  ["bottom", "shoes"],
  ["shoes", "top"],
];

type PairSlot = "top" | "bottom" | "outer" | "shoes";

function blob(g: Garment): string {
  return `${g.name} ${g.subtype} ${g.category} ${g.material} ${g.notes}`.toLowerCase();
}

function pairSlot(g: Garment): PairSlot | null {
  if (g.category === "footwear") return "shoes";
  if (g.category === "bottom") return "bottom";
  if (g.category === "outerwear") return "outer";
  if (g.category === "top" || g.category === "dress") return "top";
  const t = blob(g);
  if (/\b(sneakers?|loafers?|boots?|mules?|shoes?)\b/.test(t)) return "shoes";
  if (/\b(trousers?|jeans?|chinos?|pants?|shorts?)\b/.test(t)) return "bottom";
  if (/\b(jackets?|blazers?|coats?)\b/.test(t)) return "outer";
  return "top";
}

function bySlot(pieces: readonly Garment[]): Partial<Record<PairSlot, Garment>> {
  const out: Partial<Record<PairSlot, Garment>> = {};
  for (const g of pieces) {
    const slot = pairSlot(g);
    if (slot && !out[slot]) out[slot] = g;
  }
  return out;
}

function side(slot: string, id: string): string {
  return `${slot}:${id}`;
}

function exactKey(slotA: string, idA: string, slotB: string, idB: string): string {
  const a = side(slotA, idA);
  const b = side(slotB, idB);
  return a < b ? `xp:${a}|${b}` : `xp:${b}|${a}`;
}

function norm(raw: string | undefined): string {
  return (raw ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function subtypeOf(g: Garment): string {
  return norm(g.subtype) || norm(g.category) || "piece";
}

/** A small fabric family from material and the rest of the piece text. */
export function fabricFamily(g: Garment): string | null {
  const t = blob(g);
  if (/\bwool\b|merino|cashmere|tweed/.test(t)) return "wool";
  if (/\blinen\b/.test(t)) return "linen";
  if (/\bdenim\b|\bjeans?\b/.test(t)) return "denim";
  if (/corduroy|\bcords?\b/.test(t)) return "corduroy";
  if (/\bsuede\b/.test(t)) return "suede";
  if (/\bleather\b/.test(t)) return "leather";
  if (/fleece/.test(t)) return "fleece";
  if (/nylon|polyester|technical|gore/.test(t)) return "synthetic";
  if (/knit|sweater|jersey/.test(t)) return "knit";
  if (/\bcotton\b|oxford|chino|poplin|twill/.test(t)) return "cotton";
  return null;
}

function formBucket(g: Garment): "casual" | "tailored" | null {
  const n = g.formality;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  if (n <= 2) return "casual";
  if (n >= 4) return "tailored";
  return null;
}

function silhouetteOf(top: Garment): string | null {
  if (oversizedOf(top)) return "oversized";
  const fit = cutFitOf(top);
  if (fit) return fit;
  return null;
}

function cutTop(top: Garment): string | null {
  return cutFitOf(top) ?? lengthOf(top) ?? null;
}

function push(keys: Set<string>, key: string): void {
  if (!key || key.length > PAIR_KEY_LEN) return;
  keys.add(key);
}

/**
 * Pair keys for one look. Deterministic, deduped, sorted. At most 24 keys,
 * each at most 80 characters. Unknown cut fields skip that attribute key.
 */
export function pairKeysOf(pieces: readonly Garment[]): string[] {
  const slots = bySlot(pieces);
  const keys = new Set<string>();
  for (const [slotA, slotB] of EXACT_SLOTS) {
    const a = slots[slotA as PairSlot];
    const b = slots[slotB as PairSlot];
    if (a && b) push(keys, exactKey(slotA, a.id, slotB, b.id));
  }
  const top = slots.top;
  const bottom = slots.bottom;
  const shoe = slots.shoes;
  const outer = slots.outer;
  if (top && bottom) {
    const cut = cutTop(top);
    const leg = legOf(bottom);
    if (cut && leg) push(keys, `ap:cut:${cut}×${leg}`);
  }
  if (top && shoe) {
    const sil = silhouetteOf(top);
    if (sil) push(keys, `ap:sil:${sil}×${shoeFamily(shoe)}`);
  }
  const catPairs: readonly (readonly [PairSlot, PairSlot])[] = [
    ["top", "bottom"],
    ["outer", "top"],
    ["outer", "bottom"],
    ["bottom", "shoes"],
    ["top", "shoes"],
  ];
  for (const [slotA, slotB] of catPairs) {
    const a = slots[slotA];
    const b = slots[slotB];
    if (!a || !b) continue;
    const left = `${slotA}:${subtypeOf(a)}`;
    const right = `${slotB}:${subtypeOf(b)}`;
    push(keys, left < right ? `ap:cat:${left}×${right}` : `ap:cat:${right}×${left}`);
  }
  const fabricPieces = [top, bottom, outer, shoe].filter((g): g is Garment => Boolean(g));
  for (let i = 0; i < fabricPieces.length; i += 1) {
    for (let j = i + 1; j < fabricPieces.length; j += 1) {
      const fa = fabricFamily(fabricPieces[i]!);
      const fb = fabricFamily(fabricPieces[j]!);
      if (!fa || !fb) continue;
      push(keys, fa < fb ? `ap:fab:${fa}×${fb}` : `ap:fab:${fb}×${fa}`);
    }
  }
  const formPieces = [top, bottom, outer, shoe].filter((g): g is Garment => Boolean(g));
  for (let i = 0; i < formPieces.length; i += 1) {
    for (let j = i + 1; j < formPieces.length; j += 1) {
      const a = formBucket(formPieces[i]!);
      const b = formBucket(formPieces[j]!);
      if (!a || !b || a === b) continue;
      push(keys, a < b ? `ap:form:${a}×${b}` : `ap:form:${b}×${a}`);
    }
  }
  return [...keys].sort().slice(0, PAIR_KEY_CAP);
}

export function sanitizePairs(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const key = item.trim().slice(0, PAIR_KEY_LEN);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= PAIR_KEY_CAP) break;
  }
  return out.length ? out : undefined;
}

function lookKey(row: Pick<TasteFeedback, "id" | "source">): string {
  return `${row.source}:${row.id}`;
}

function piecesFromRow(row: TasteFeedback, pool: ReadonlyMap<string, Garment>): Garment[] | null {
  const pieces: Garment[] = [];
  for (const id of row.ids) {
    const g = pool.get(id);
    if (!g) return null;
    pieces.push(g);
  }
  return pieces.length ? pieces : null;
}

function pairsOfRow(row: TasteFeedback, pool?: ReadonlyMap<string, Garment>): string[] {
  if (row.source === "swap") return [];
  if (row.pairs?.length) return row.pairs;
  if (!pool) return [];
  const pieces = piecesFromRow(row, pool);
  return pieces ? pairKeysOf(pieces) : [];
}

const NETS = new WeakMap<TasteMemory, Map<string, Map<string, number>>>();

function poolStamp(pool?: readonly Garment[]): string {
  if (!pool) return "";
  return pool.map((g) => g.id).join(",");
}

/**
 * Like/dislike nets per pair key. A key counts only after two signals from
 * two distinct looks. Cleared rows are ignored. Memoized per taste object.
 */
export function pairNets(taste: TasteMemory, pool?: readonly Garment[]): Map<string, number> {
  const stamp = poolStamp(pool);
  let byPool = NETS.get(taste);
  if (byPool) {
    const hit = byPool.get(stamp);
    if (hit) return hit;
  } else {
    byPool = new Map();
    NETS.set(taste, byPool);
  }
  const map = pool ? new Map(pool.map((g) => [g.id, g])) : undefined;
  const likes = new Map<string, Set<string>>();
  const dislikes = new Map<string, Set<string>>();
  for (const row of taste.feedback ?? []) {
    if (row.signal !== "like" && row.signal !== "dislike") continue;
    const bag = row.signal === "like" ? likes : dislikes;
    const id = lookKey(row);
    for (const key of pairsOfRow(row, map)) {
      let set = bag.get(key);
      if (!set) {
        set = new Set();
        bag.set(key, set);
      }
      set.add(id);
    }
  }
  const nets = new Map<string, number>();
  const keys = new Set([...likes.keys(), ...dislikes.keys()]);
  for (const key of keys) {
    const likeLooks = likes.get(key) ?? new Set<string>();
    const dislikeLooks = dislikes.get(key) ?? new Set<string>();
    const like = likeLooks.size;
    const dislike = dislikeLooks.size;
    if (like + dislike < PAIR_SIGNAL_MIN) continue;
    const looks = new Set([...likeLooks, ...dislikeLooks]);
    if (looks.size < 2) continue;
    const net = like - dislike;
    if (net !== 0) nets.set(key, net);
  }
  byPool.set(stamp, nets);
  return nets;
}

/** Bounded pair multiplier. Exact-pair keys weigh the same as attribute keys. */
export function lookPairNudge(pieces: readonly Garment[], taste: TasteMemory | undefined, pool?: readonly Garment[]): number {
  if (!taste) return 1;
  const nets = pairNets(taste, pool);
  if (!nets.size) return 1;
  let n = 1;
  for (const key of pairKeysOf(pieces)) {
    const net = nets.get(key);
    if (!net) continue;
    n *= net > 0 ? PAIR_NUDGE_UP : PAIR_NUDGE_DOWN;
  }
  return Math.min(PAIR_NUDGE_MAX, Math.max(PAIR_NUDGE_MIN, n));
}

const CUT_PHRASE: Record<string, string> = {
  oversized: "oversized tops",
  fitted: "fitted tops",
  regular: "regular tops",
  boxy: "boxy tops",
  cropped: "cropped tops",
  long: "long tops",
  straight: "straight legs",
  slim: "slim legs",
  tapered: "tapered legs",
  wide: "wide legs",
};

/** Plain-English lines for attribute pairs that reached the threshold. Exact ids stay hidden. */
export function pairProfileLines(taste: TasteMemory | undefined, pool?: readonly Garment[]): string[] {
  if (!taste) return [];
  const nets = pairNets(taste, pool);
  const ranked = [...nets.entries()]
    .filter(([key]) => key.startsWith("ap:"))
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0]));
  const lines: string[] = [];
  for (const [key, net] of ranked) {
    const phrase = attributePhrase(key);
    if (!phrase) continue;
    lines.push(net > 0 ? `likes ${phrase}` : `dislikes ${phrase}`);
    if (lines.length >= 4) break;
  }
  return lines;
}

function attributePhrase(key: string): string | null {
  if (key.startsWith("ap:cut:")) {
    const [top, leg] = key.slice("ap:cut:".length).split("×");
    if (!top || !leg) return null;
    return `${CUT_PHRASE[top] ?? `${top} tops`} with ${CUT_PHRASE[leg] ?? `${leg} legs`}`;
  }
  if (key.startsWith("ap:sil:")) {
    const [sil, shoe] = key.slice("ap:sil:".length).split("×");
    if (!sil || !shoe) return null;
    return `${sil} tops with ${shoe.replace(/_/g, " ")}`;
  }
  if (key.startsWith("ap:cat:")) {
    const [a, b] = key.slice("ap:cat:".length).split("×");
    if (!a || !b) return null;
    const left = a.split(":")[1] ?? a;
    const right = b.split(":")[1] ?? b;
    return `${left} with ${right}`;
  }
  if (key.startsWith("ap:fab:")) {
    const [a, b] = key.slice("ap:fab:".length).split("×");
    if (!a || !b) return null;
    return `${a} with ${b}`;
  }
  if (key.startsWith("ap:form:")) {
    return "casual and tailored mixes";
  }
  return null;
}
