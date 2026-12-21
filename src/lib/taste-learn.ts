/**
 * Explicit like / dislike learning. Pure: no React, no store, no network.
 * A trait counts only after two signals. Skip never writes here.
 */
import { canonicalize } from "./color.ts";
import { sportCoatPiece } from "./outfit-rules.ts";
import { oversizedOf } from "./stylist/oversized.ts";
import type { TasteFeedback, TasteMemory } from "./taste.ts";
import { lookPairNudge, pairProfileLines, sanitizePairs } from "./taste-pairs.ts";
import { tuckOf } from "./tuck.ts";
import type { Garment } from "./types.ts";

export const TASTE_SIGNAL_MIN = 2;
/** Liked traits draw a little more often. Never a veto, never a zero. */
export const TASTE_NUDGE_UP = 1.12;
/** Disliked traits draw a little less often. A legal piece stays in rotation. */
export const TASTE_NUDGE_DOWN = 0.88;
export const TASTE_NUDGE_MIN = 0.75;
export const TASTE_NUDGE_MAX = 1.25;

export type ObservedWear = {
  worn?: "tucked" | "untucked" | "n/a";
  mix?: string;
};

const PHRASE: Record<string, string> = {
  "oversized-top": "oversized tops",
  "straight-jean": "straight jeans",
  "oversized-straight": "oversized tops with straight jeans",
  "high-low": "tailored + streetwear mixes",
  tucked: "tucked shirts",
  untucked: "untucked shirts",
  loafer: "loafers",
  "sport-coat": "sport coats",
  "chunky-boot": "chunky boots",
  boot: "boots",
  sneaker: "sneakers",
};

function blob(g: Garment): string {
  return `${g.name} ${g.subtype} ${g.category} ${g.material} ${g.notes}`.toLowerCase();
}

function slotOfLocal(g: Garment): string {
  if (g.category === "footwear") return "footwear";
  if (g.category === "bottom") return "bottom";
  if (g.category === "outerwear") return "outerwear";
  if (g.category === "dress") return "dress";
  return "top";
}

function isStraightJean(g: Garment): boolean {
  const t = blob(g);
  if (!/\bjeans?\b/.test(t)) return false;
  return !/skinny|slim|taper/.test(t);
}

function isLoafer(g: Garment): boolean {
  return /loafer/.test(blob(g));
}

function isChunkyBoot(g: Garment): boolean {
  const t = blob(g);
  return /\bboots?\b/.test(t) && /chunky|lug|combat|hiking/.test(t);
}

function isBoot(g: Garment): boolean {
  return /\bboots?\b/.test(blob(g));
}

function isSneaker(g: Garment): boolean {
  return /sneaker|runner|trainer/.test(blob(g));
}

export function isStreet(g: Garment): boolean {
  const t = blob(g);
  return isSneaker(g) || /hoodie|graphic|sweatshirt/.test(t);
}

export function isTailored(g: Garment): boolean {
  return g.formality >= 4 || sportCoatPiece(g) || /trouser|oxford|loafer/.test(blob(g));
}

function paletteOf(pieces: readonly Garment[]): string | null {
  const colors: string[] = [];
  for (const g of pieces) {
    for (const raw of g.colors ?? []) {
      const c = canonicalize(raw);
      if (c && !colors.includes(c)) colors.push(c);
    }
  }
  if (colors.length < 2) return colors[0] ? `palette:${colors[0]}` : null;
  return `palette:${colors.slice(0, 2).sort().join("+")}`;
}

/** Trait tags for one look. Observed tuck and mix win over the stored guess. */
export function traitsOf(pieces: readonly Garment[], observed?: ObservedWear): string[] {
  const tags = new Set<string>();
  const top = pieces.find((g) => slotOfLocal(g) === "top" || slotOfLocal(g) === "dress");
  const bottom = pieces.find((g) => slotOfLocal(g) === "bottom");
  const shoe = pieces.find((g) => slotOfLocal(g) === "footwear");
  const outer = pieces.find((g) => slotOfLocal(g) === "outerwear");

  if (top && oversizedOf(top)) tags.add("oversized-top");
  if (bottom && isStraightJean(bottom)) tags.add("straight-jean");
  if (top && oversizedOf(top) && bottom && isStraightJean(bottom)) tags.add("oversized-straight");

  const worn = observed?.worn;
  if (worn === "tucked") tags.add("tucked");
  else if (worn === "untucked") tags.add("untucked");
  else if (top && tuckOf(top) === "in") tags.add("tucked");
  else if (top && tuckOf(top) === "out") tags.add("untucked");

  if (shoe && isLoafer(shoe)) tags.add("loafer");
  if (shoe && isChunkyBoot(shoe)) tags.add("chunky-boot");
  else if (shoe && isBoot(shoe)) tags.add("boot");
  if (shoe && isSneaker(shoe)) tags.add("sneaker");
  if ((outer && sportCoatPiece(outer)) || pieces.some(sportCoatPiece)) tags.add("sport-coat");

  const mix = (observed?.mix ?? "").toLowerCase();
  if (mix.includes("high-low") || (pieces.some(isTailored) && pieces.some(isStreet))) tags.add("high-low");

  const palette = paletteOf(pieces);
  if (palette) tags.add(palette);

  return [...tags];
}

function keyOf(row: Pick<TasteFeedback, "id" | "source">): string {
  return `${row.source}:${row.id}`;
}

function cleanEntry(entry: TasteFeedback): TasteFeedback | null {
  if (!entry.id.trim()) return null;
  if (entry.signal !== "like" && entry.signal !== "dislike" && entry.signal !== "cleared") return null;
  if (entry.source !== "today" && entry.source !== "lookbook" && entry.source !== "check_fit" && entry.source !== "swap") return null;
  if (!entry.at) return null;
  const pairs = entry.source === "swap" ? undefined : sanitizePairs(entry.pairs);
  return {
    id: entry.id.trim().slice(0, 120),
    ids: entry.ids.filter(Boolean).slice(0, 8),
    signal: entry.signal,
    source: entry.source,
    traits: entry.traits.filter((t) => t.trim()).map((t) => t.trim().slice(0, 40)).slice(0, 16),
    at: entry.at,
    ...(pairs ? { pairs } : {}),
  };
}

/**
 * Write one explicit signal. The same signal on the same id + source again
 * writes a cleared tombstone so a later sync cannot resurrect the undo.
 * The opposite signal replaces it.
 */
export function recordFeedback(taste: TasteMemory, entry: TasteFeedback): TasteMemory {
  const clean = cleanEntry(entry);
  if (!clean) return taste;
  const current = [...(taste.feedback ?? [])];
  const prev = current.find((row) => keyOf(row) === keyOf(clean));
  const undo = Boolean(prev && (clean.signal === "like" || clean.signal === "dislike") && prev.signal === clean.signal);
  const row: TasteFeedback = undo ? { ...clean, signal: "cleared" } : clean;
  const next = [row, ...current.filter((item) => keyOf(item) !== keyOf(row))];
  next.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return { ...taste, feedback: next.slice(0, 200) };
}

function traitNets(taste: TasteMemory): Map<string, number> {
  const likes = new Map<string, number>();
  const dislikes = new Map<string, number>();
  for (const row of taste.feedback ?? []) {
    if (row.signal !== "like" && row.signal !== "dislike") continue;
    const bag = row.signal === "like" ? likes : dislikes;
    for (const trait of row.traits) bag.set(trait, (bag.get(trait) ?? 0) + 1);
  }
  const nets = new Map<string, number>();
  const traits = new Set([...likes.keys(), ...dislikes.keys()]);
  for (const trait of traits) {
    const like = likes.get(trait) ?? 0;
    const dislike = dislikes.get(trait) ?? 0;
    if (like + dislike < TASTE_SIGNAL_MIN) continue;
    const net = like - dislike;
    if (net !== 0) nets.set(trait, net);
  }
  return nets;
}

function phraseOf(trait: string): string {
  if (PHRASE[trait]) return PHRASE[trait]!;
  if (trait.startsWith("palette:")) {
    const colors = trait.slice("palette:".length).split("+").filter(Boolean);
    if (colors.length === 2) return `${colors[0]} and ${colors[1]}`;
    if (colors[0]) return colors[0];
  }
  return trait.replace(/-/g, " ");
}

/** Plain-English lines. No numbers, no scores. A trait needs two signals. */
export function tasteProfile(taste: TasteMemory | undefined, pool?: readonly Garment[]): string[] {
  if (!taste) return [];
  const nets = traitNets(taste);
  const lines: string[] = [];
  const preferCombo = nets.has("oversized-straight");
  const ranked = [...nets.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || a[0].localeCompare(b[0]));
  for (const [trait, net] of ranked) {
    if (preferCombo && (trait === "oversized-top" || trait === "straight-jean")) continue;
    const phrase = phraseOf(trait);
    lines.push(net > 0 ? `likes ${phrase}` : `dislikes ${phrase}`);
    if (lines.length >= 8) break;
  }
  for (const line of pairProfileLines(taste, pool)) {
    if (lines.length >= 8) break;
    if (!lines.includes(line)) lines.push(line);
  }
  return lines;
}

export function tasteProfileBlock(taste: TasteMemory | undefined, opts?: { photo?: boolean }): string {
  const lines = tasteProfile(taste);
  if (!lines.length) return "";
  const guard = opts?.photo
    ? "Hard misses and what the photo shows win over these."
    : "Hard rules and vetoes win over these.";
  return ["What you tend to like", guard, ...lines.map((line) => `- ${line}`)].join("\n");
}

function traitNudge(pieces: readonly Garment[], taste: TasteMemory): number {
  const nets = traitNets(taste);
  if (!nets.size) return 1;
  let n = 1;
  for (const trait of traitsOf(pieces)) {
    const net = nets.get(trait);
    if (!net) continue;
    n *= net > 0 ? TASTE_NUDGE_UP : TASTE_NUDGE_DOWN;
  }
  return n;
}

/** Bounded multiplier for a look that already passed the hard rules. Never 0. */
export function lookTasteNudge(pieces: readonly Garment[], taste: TasteMemory | undefined, pool?: readonly Garment[]): number {
  if (!taste) return 1;
  const traits = traitNudge(pieces, taste);
  const pairs = lookPairNudge(pieces, taste, pool);
  if (pairs === 1) {
    if (traits === 1) return 1;
    return Math.min(TASTE_NUDGE_MAX, Math.max(TASTE_NUDGE_MIN, traits));
  }
  return Math.min(TASTE_NUDGE_MAX, Math.max(TASTE_NUDGE_MIN, traits * pairs));
}

export function lookFeedbackId(ids: readonly string[]): string {
  return [...ids].sort().join("|");
}

export function swapFeedbackId(outId: string | undefined, inId: string): string {
  return `${outId ?? ""}>${inId}`;
}

export function activeFeedback(
  taste: TasteMemory | undefined,
  id: string,
  source: TasteFeedback["source"],
): "like" | "dislike" | null {
  const row = taste?.feedback?.find((item) => item.id === id && item.source === source);
  if (row?.signal === "like" || row?.signal === "dislike") return row.signal;
  return null;
}
