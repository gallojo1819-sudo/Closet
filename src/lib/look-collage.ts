/**
 * "Rack, jacket first": where each piece of a look sits on its collage and what the card says
 * under it. Pure: relative imports only, no React, no DOM, so detectors.test.ts can load it from
 * a tmpdir next to the real detectors file.
 */
import { PALETTE, paletteCss } from "./color.ts";
import { displayName } from "./piece-label.ts";
import { hasCleanCover } from "./plate.ts";
import { selectedOuter } from "./jacket-edit.ts";
import { slotOf } from "./style.ts";
import { wearSlot } from "./stylist/jackets.ts";
import type { Garment } from "./types.ts";

export type CollageSlot = "outer" | "top" | "top2" | "bottom" | "shoes" | "extra";

export type CollagePiece = { g: Garment; slot: CollageSlot; z: number };

/** Creative Director's stacking: the jacket is always above the top; the shoes sit above all. */
export const COLLAGE_Z: Record<CollageSlot, number> = {
  shoes: 5,
  outer: 4,
  top: 3,
  top2: 2,
  bottom: 1,
  extra: 0,
};

/**
 * Slot geometry as percentages of the lay (CD closet.html, verbatim). `top2` peeks out from
 * behind the top on the right. `tall` is the dress variant of the top slot.
 */
export const COLLAGE_GEOMETRY: Record<Exclude<CollageSlot, "extra"> | "tall" | "extra", { left: number; top: number; w: number }> = {
  outer: { left: 0, top: 0, w: 57 },
  top: { left: 43, top: 3.5, w: 51 },
  top2: { left: 50, top: 0, w: 44 },
  tall: { left: 43, top: 3.5, w: 51 },
  bottom: { left: 47, top: 43, w: 47 },
  shoes: { left: 5, top: 62, w: 35 },
  extra: { left: 66, top: 72, w: 28 },
};

function isOuter(g: Garment): boolean {
  return wearSlot(g) === "outer" || slotOf(g) === "outerwear";
}

function isMid(g: Garment): boolean {
  return !isOuter(g) && wearSlot(g) === "mid";
}

function isTopLike(g: Garment): boolean {
  if (isOuter(g)) return false;
  const slot = slotOf(g);
  return slot === "top" || slot === "dress" || wearSlot(g) === "mid" || wearSlot(g) === "top";
}

export function isDressPiece(g: Garment): boolean {
  return slotOf(g) === "dress" || g.category === "dress";
}

/**
 * Which slot each piece takes. The first outer is "outer"; the first top-like piece is "top"
 * (a mid layer over a shirt makes the shirt "top2"); the first bottom and shoe keep theirs.
 * Everything else is "extra". Order is stable: the pieces come back in the order given.
 */
export function collageSlots(pieces: Garment[]): CollagePiece[] {
  const taken = new Set<CollageSlot>();
  const assign: CollageSlot[] = pieces.map(() => "extra");
  const take = (i: number, slot: CollageSlot) => {
    if (taken.has(slot)) return false;
    taken.add(slot);
    assign[i] = slot;
    return true;
  };
  pieces.forEach((g, i) => {
    if (isOuter(g)) take(i, "outer");
  });
  // A mid layer (knit, half-zip, cardigan) is the top; the shirt under it peeks out as top2.
  const midAt = pieces.findIndex((g, i) => assign[i] === "extra" && isMid(g));
  if (midAt >= 0) take(midAt, "top");
  pieces.forEach((g, i) => {
    if (assign[i] !== "extra" || !isTopLike(g)) return;
    if (!taken.has("top")) take(i, "top");
    else if (!taken.has("top2") && !isDressPiece(g)) take(i, "top2");
  });
  pieces.forEach((g, i) => {
    if (assign[i] !== "extra") return;
    const slot = slotOf(g);
    if (slot === "bottom") take(i, "bottom");
    else if (slot === "footwear") take(i, "shoes");
  });
  return pieces.map((g, i) => ({ g, slot: assign[i]!, z: COLLAGE_Z[assign[i]!] }));
}

/** Tile height as a percent of the collage, whose box is 1 / 1.28 and whose tile is 4 / 5. */
const TILE_HEIGHT = 1.25 / 1.28;

/**
 * A knit over a collared shirt (K4 stays; the look is not banned). The two tops sit side by
 * side so each one is on the card, and the jacket stays the largest piece.
 */
const LAYERED_GEOMETRY = {
  outer: { left: 0, top: 0, w: 46 },
  top: { left: 42, top: 0, w: 30 },
  topBare: { left: 0, top: 0, w: 48 },
  top2: { left: 68, top: 4, w: 30 },
  top2Bare: { left: 46, top: 2, w: 48 },
} as const;

function frameScale(
  laid: readonly { left: number; top: number; w: number; drawn: boolean }[],
): number {
  let right = 0;
  let bottom = 0;
  for (const p of laid) {
    if (!p.drawn) continue;
    right = Math.max(right, p.left + p.w);
    bottom = Math.max(bottom, p.top + p.w * TILE_HEIGHT);
  }
  const sx = right > 100 ? 100 / right : 1;
  const sy = bottom > 100 ? 100 / bottom : 1;
  return Math.min(sx, sy, 1);
}

/**
 * Where a piece is drawn. With no outer, the top moves into the outer's geometry (the big
 * upper-left piece). A dress takes the top slot made taller. At most one "extra" is drawn,
 * small at the lower right; more than one are only listed in the caption.
 * A second top is placed beside the first so a layered knit and shirt both stay in frame.
 */
export function collageLayout(
  pieces: Garment[],
): (CollagePiece & { left: number; top: number; w: number; tall: boolean; drawn: boolean })[] {
  const slots = collageSlots(pieces);
  const hasOuter = slots.some((p) => p.slot === "outer");
  const hasTop2 = slots.some((p) => p.slot === "top2");
  const extras = slots.filter((p) => p.slot === "extra").length;
  const laid = slots.map((p) => {
    const dress = p.slot === "top" && isDressPiece(p.g) && !hasTop2;
    let geo = COLLAGE_GEOMETRY[p.slot === "top" && !hasOuter ? "outer" : dress ? "tall" : p.slot];
    if (hasTop2) {
      if (p.slot === "outer") geo = LAYERED_GEOMETRY.outer;
      else if (p.slot === "top") geo = hasOuter ? LAYERED_GEOMETRY.top : LAYERED_GEOMETRY.topBare;
      else if (p.slot === "top2") geo = hasOuter ? LAYERED_GEOMETRY.top2 : LAYERED_GEOMETRY.top2Bare;
    }
    return { ...p, ...geo, tall: dress, drawn: p.slot !== "extra" || extras === 1 };
  });
  const scale = frameScale(laid);
  if (scale === 1) return laid;
  return laid.map((p) => ({ ...p, left: p.left * scale, top: p.top * scale, w: p.w * scale }));
}

/** Every drawn tile sits inside the collage box. */
export function layoutInFrame(pieces: Garment[]): boolean {
  return collageLayout(pieces)
    .filter((p) => p.drawn)
    .every((p) => p.left >= -0.01 && p.top >= -0.01 && p.left + p.w <= 100.01 && p.top + p.w * TILE_HEIGHT <= 100.01);
}

const TINT_BASE = "#f4efe6";
export const TINT_FALLBACK = "#ece5d8";

/** Soft, deterministic tile tint from the piece's first colour: 18–24% of its swatch over paper. */
export function tileTint(g: Garment): string {
  const first = (g.colors ?? []).find((c) => c && c.trim());
  if (!first) return TINT_FALLBACK;
  const swatch = paletteCss(first);
  let h = 5;
  for (const ch of g.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pct = 18 + (h % 7);
  return `color-mix(in oklab, ${swatch} ${pct}%, ${TINT_BASE})`;
}

const COLOR_WORDS = new Set<string>([
  ...PALETTE.flatMap((c) => c.split(" ")),
  "light",
  "dark",
  "gray",
  "off-white",
  "off",
  "mid",
  "pale",
  "deep",
  "stone",
  "sand",
  "oatmeal",
  "ecru",
  "indigo",
  "blue",
  "green",
  "red",
  "orange",
  "yellow",
  "purple",
  "lavender",
  "sage",
  "taupe",
  "mocha",
  "espresso",
  "bone",
  "natural",
  "washed",
  "faded",
]);

/** The name without its brand and its colour words. "Cream half-zip" → "half-zip". */
export function plainName(g: Garment): string {
  let name = displayName(g);
  const brand = (g.brand ?? "").trim();
  if (brand) name = name.split(new RegExp(brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig")).join(" ");
  const words = name
    .split(/\s+/)
    .filter((w) => w && !COLOR_WORDS.has(w.toLowerCase().replace(/[(),.]/g, "")));
  return words.join(" ").replace(/\s+/g, " ").trim();
}

function capFirst(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/**
 * Short serif title, CD style: "Half-zip and suede jacket". The top's plain name and the
 * outer's (the bottom's when there is no outer), lowercased after the first word. Names only,
 * never a brand or a label.
 */
export function lookTitle(pieces: Garment[]): string {
  const slots = collageSlots(pieces);
  const by = (slot: CollageSlot) => slots.find((p) => p.slot === slot)?.g;
  const lead = by("top") ?? by("top2") ?? by("bottom") ?? by("shoes") ?? pieces[0];
  const second = by("outer") ?? (lead === by("top") || lead === by("top2") ? by("bottom") : undefined) ?? by("shoes");
  const a = lead ? plainName(lead).toLowerCase() || lead.name.toLowerCase() : "";
  const b = second && second !== lead ? plainName(second).toLowerCase() || second.name.toLowerCase() : "";
  if (!a) return capFirst(b);
  if (!b || a === b) return capFirst(a);
  return capFirst(`${a} and ${b}`);
}

/** The piece names in collage order (outer, top, top2, bottom, shoes, extras), joined with " · ". */
export function pieceLine(pieces: Garment[]): string {
  const order: CollageSlot[] = ["outer", "top", "top2", "bottom", "shoes", "extra"];
  return collageSlots(pieces)
    .slice()
    .sort((x, y) => order.indexOf(x.slot) - order.indexOf(y.slot))
    .map((p) => displayName(p.g))
    .join(" · ");
}

type Kind = [RegExp, string];

/** The word that makes an outer layer itself. First match wins; the colour goes in front. */
const OUTER_KINDS: Kind[] = [
  [/field/, "field"],
  [/chore/, "chore"],
  [/trucker|denim jacket/, "trucker"],
  [/bomber/, "bomber"],
  [/sport\s?coat/, "sport coat"],
  [/blazer/, "blazer"],
  [/overshirt/, "overshirt"],
  [/cardigan/, "cardigan"],
  [/\bvest\b|gilet/, "vest"],
  [/fleece/, "fleece"],
  [/parka/, "parka"],
  [/overcoat|topcoat|long coat/, "topcoat"],
  [/\bcoat\b/, "coat"],
  [/shearling|sherpa/, "shearling"],
  [/suede/, "suede jacket"],
  [/leather/, "leather jacket"],
  [/waxed/, "waxed jacket"],
  [/cord/, "cord jacket"],
  [/wool/, "wool jacket"],
  [/quilted/, "quilted jacket"],
  [/jacket/, "jacket"],
];

function kindText(g: Garment): string {
  return `${g.subtype} ${g.name} ${g.material}`.toLowerCase();
}

function kindOf(g: Garment, table: Kind[], fallback: string): string {
  const text = kindText(g);
  for (const [re, kind] of table) if (re.test(text)) return kind;
  return fallback;
}

/** The first colour as one word: "navy/brown" → "navy". Empty when the piece has none. */
function tone(g: Garment): string {
  const first = (g.colors ?? []).find((c) => c && c.trim()) ?? "";
  return first.split("/")[0]!.trim().toLowerCase();
}

function toned(g: Garment, kind: string, withSuede = false): string {
  const parts: string[] = [];
  const colour = tone(g);
  if (colour && !kind.includes(colour)) parts.push(colour);
  if (withSuede && /suede/.test(kindText(g)) && !kind.includes("suede")) parts.push("suede");
  parts.push(kind);
  return parts.join(" ");
}

/** The jacket as the idea title names it: its colour, suede when it is, its kind. "Olive field". */
export function outerLabel(g: Garment): string {
  return toned(g, kindOf(g, OUTER_KINDS, "jacket"), true);
}

/** The garment's own name, with a stored brand cut out. Colour and pattern words stay. */
function titleName(g: Garment): string {
  let name = displayName(g).replace(/\s+/g, " ").trim();
  const brand = (g.brand ?? "").trim();
  if (brand) name = name.split(new RegExp(brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "ig")).join(" ");
  return name.replace(/\s+/g, " ").trim();
}

/**
 * The card title is the garment names of the pieces in the look, in collage order.
 * Nothing is invented from material or from a piece that is not in the look: a wool
 * plaid jacket stays "navy brown plaid jacket", not "navy wool jacket".
 */
export function ideaTitle(pieces: Garment[]): string {
  const order: CollageSlot[] = ["outer", "top", "top2", "bottom", "shoes", "extra"];
  const names = collageSlots(pieces)
    .filter((p) => p.slot !== "extra")
    .slice()
    .sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot))
    .map((p) => titleName(p.g))
    .filter(Boolean);
  if (!names.length) {
    const first = pieces[0];
    const fallback = first ? titleName(first) : "";
    return fallback ? capFirst(fallback) : "";
  }
  const line = names.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/**
 * The name to paint when a plate has no image. Null when the piece has a clean cover.
 * A missing photo is named, never replaced with an invented picture.
 */
export function missingPlateName(g: Garment): string | null {
  if (hasCleanCover(g)) return null;
  return displayName(g).trim() || "Piece";
}

/** A short row's note. It counts looks on this row, not pieces in the closet. */
export function looksHereLine(count: number): string {
  return count === 1 ? "Only 1 look here." : `Only ${count} looks here.`;
}

const STRUCTURAL_ROW =
  /^(your usual|more from your closet|next in the rotation|another turn|one more turn|forgotten pieces)$/i;

/** Words that are not clothes. A title made only of these is not a claim about the row. */
const TITLE_STOP = new Set([
  "and",
  "with",
  "the",
  "your",
  "from",
  "for",
  "over",
  "into",
  "plus",
  "clean",
  "city",
  "soft",
  "dark",
  "light",
  "tone",
  "against",
  "plain",
  "boxy",
  "worn",
  "paris",
  "casual",
  "glossy",
  "outdoor",
  "retro",
  "one",
]);

/**
 * Part 1 renames the occasion chips to these five words. A row heading built from clothes
 * must not reuse them; the integrator keeps this guard when those chips land.
 */
const FAMILY_CHIPS = new Set(["streetwear", "preppy", "modern", "workwear", "tailored"]);

function rowTitleMatchesClothes(title: string, looks: readonly (readonly Garment[])[]): boolean {
  const words = title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !TITLE_STOP.has(w));
  if (!words.length) return true;
  const blob = looks
    .flat()
    .map((g) => `${g.name} ${g.subtype ?? ""} ${displayName(g)}`.toLowerCase())
    .join(" ");
  return words.some((w) => blob.includes(w));
}

function headingFromClothes(looks: readonly (readonly Garment[])[]): string {
  const names: string[] = [];
  const push = (name: string) => {
    const clean = name.replace(/\s+/g, " ").trim();
    if (!clean || names.some((n) => n.toLowerCase() === clean.toLowerCase())) return;
    names.push(clean);
  };
  for (const look of looks) {
    const lead = leadPiece(look);
    if (lead) push(titleName(lead));
    if (names.length >= 3) break;
  }
  for (const look of looks) {
    const bottom = collageSlots([...look]).find((p) => p.slot === "bottom")?.g;
    if (!bottom) continue;
    const name = titleName(bottom);
    if (!/patchwork|distress|fray/.test(name.toLowerCase())) continue;
    if (names.join(" ").toLowerCase().includes("patchwork") && /patchwork/i.test(name)) continue;
    push(name);
    break;
  }
  if (!names.length) return "";
  /* Three names at most. A distinctive bottom added after the leads keeps its place:
     the first lead stays, and the last two names stay with it. */
  if (names.length > 3) names.splice(1, names.length - 3);
  const line = names.join(", ");
  const heading = line.charAt(0).toUpperCase() + line.slice(1);
  if (!FAMILY_CHIPS.has(heading.trim().toLowerCase())) return heading;
  return `${heading} looks`;
}

/**
 * The row heading shown on the Lookbook. The stored title stays when it names clothes that
 * are actually in the row. A title that does not ("Clean city sportswear" over a chore jacket
 * and patchwork jeans) is replaced with the garment names. Which looks were generated is untouched.
 */
export function shownRowTitle(title: string, looks: readonly (readonly Garment[])[]): string {
  const stored = title.trim();
  if (!stored || STRUCTURAL_ROW.test(stored)) return stored;
  if (rowTitleMatchesClothes(stored, looks)) return stored;
  return headingFromClothes(looks) || stored;
}

/**
 * The piece an idea card leads with, as the card shows it: the outer layer (the collage's big
 * upper-left piece, the first word of ideaTitle and pieceLine), else the top (a mid layer over
 * a shirt leads), else the first piece. A week card leads with its top instead (weekLeadPiece
 * in look.ts: the stacked plate's first band). The Lookbook's one-lead-per-page rule
 * (ideas.ts) and its tests read these, so the rule and the cards cannot drift.
 */
export function leadPiece(pieces: readonly Garment[]): Garment | null {
  const slots = collageSlots([...pieces]);
  const by = (slot: CollageSlot) => slots.find((p) => p.slot === slot)?.g;
  /* A shirt worn as the jacket (no classified outer) leads, the same piece selectedOuter
     already calls the jacket. The shirt under it stays on the card and does not lead. */
  return by("outer") ?? selectedOuter(pieces).jacket ?? by("top") ?? by("top2") ?? pieces[0] ?? null;
}
