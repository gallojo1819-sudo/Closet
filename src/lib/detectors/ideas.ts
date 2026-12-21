/**
 * Idea rows: the Lookbook rows as rendered. Every row is a theme (a cell), every card starts
 * from a different hero piece of that theme, and within a row no two cards share a top, bottom,
 * shoe or jacket. Across the screen no piece is on more than SCREEN_CAP cards. Freshness (days
 * idle, not suggested lately, not yet on this screen) weighs about as much as fit (the cell's
 * grade). A "Forgotten pieces" row closes the screen, built only from pieces not worn or
 * suggested in a while. Summer themes (linen, camp collar, resort, short-sleeve polo: SUMMER_ONLY
 * in cells.ts) show in summer only. A jacket theme (jacketTheme in cells.ts) puts a jacket on every
 * card, so a row with fewer than ROW_MIN jackets shrinks or hides. The engine's stored rows
 * (visibleDetectors, the snapshot) are untouched: this is display, as storedRows was. With a
 * Rotation (rotation.ts) in the context, heroes come in least-recently-shown order and the
 * partners of each hero are drawn by rotation weight (draw.ts: a weighted draw without
 * replacement, seeded by the day, the row and the closet), looks seen this session are refused,
 * and the week row (weekRotationRow) is built the same way from the plain rules: the style
 * rules are pass/fail guardrails only (passesRules). Nothing ranks a card. Lists never
 * shrink: when the unseen looks run out a row is filled from the whole closet, least-recently-
 * shown first (fillRow), the week row to its cap and every row to ROW_MIN; the section always
 * shows STORY_ROWS rows, plain rows (FILL_TITLES) after the themes, a short plain row rather
 * than none when the page cap leaves too few pieces. Weekday admits any long-sleeve top here
 * (isLongSleeveTop in lookbook.ts); the engine's gate is unchanged. Under rotation, look-alike
 * pieces (twinKey: the same slot, colour, material and kind, as four pairs of white leather
 * sneakers stored apart) count as one piece for the row and page caps and take one turn.
 * Colours spread: a family already a third of the page ranks its pieces after the rest, and
 * brown suede jackets past a third of the page's jackets are swapped (spreadJackets). Pure:
 * relative imports only, no React, no DOM.
 */
import { cellKit, isSummerOnlyPiece, maxDisjoint, rankedWays, ROW_MAX, storedRows, visibleDetectors, type Cell, type Way } from "./cells.ts";
import { usualFromCloset } from "./usual.ts";
import { layerUp, loaferUp, patternJacket, tailorUp, type LayerTally } from "./layer-pass.ts";
import { detectorColor } from "./palette.ts";
import type { PaletteColor } from "../color.ts";
import { liveIdsKey } from "../daily-pick.ts";
import { drawKey, drawSeed, rngFromSalt, type Rng } from "../draw.ts";
import { looseColor, nameLeadColor } from "../garment-color.ts";
import { readGarment } from "../garment-read.ts";
import { leadPiece } from "../look-collage.ts";
import { weekLeadPiece } from "../look.ts";
import { lookFitsOccasion, lookHasColor } from "../lookbook.ts";
import { livePool } from "../rack.ts";
import { rotationLookKey, rotationRank, type Rotation } from "../rotation.ts";
import { lookFitsSeason, pieceFitsSeason, type Season } from "../season.ts";
import {
  bootPiece,
  coldLayer,
  knitOverShirtOk,
  leatherLoafer,
  shoeClimate,
  shoeWeight,
  sneakerPiece,
  suedeShoe,
} from "../outfit-rules.ts";
import { daysIdle, isBrownSuedeOuter, slotOf } from "../style.ts";
import {
  defaultFamilySlot,
  garmentForFamily,
  isCleanPleatedWool,
  isCollaredShirt,
  isFineKnit,
  isHoodie,
  isSweatshirt,
  isStyleFamily,
  isZipLayer,
  lookFitsFamily,
  pieceCanJoin,
  type StyleFamily,
} from "../style-family.ts";
import { jacketChoices, lastResortNote, selectedOuter, type JacketContext } from "../jacket-edit.ts";
import type { JacketGateConditions } from "../jacket-weather.ts";
import { countsAsOuter, jacketInfo, jacketRequired, jacketSeason, wearSlot } from "../stylist/jackets.ts";
import { colorClash, hardSeasonFail, isLegal, passesRules, relaxTiers, ruleHits } from "../stylist/legal.ts";
import { oversizedOf } from "../stylist/oversized.ts";
import { applyAtlas, pieceVetoIds, type TasteMemory } from "../taste.ts";
import { lookTasteNudge } from "../taste-learn.ts";
import type { Garment, Occasion } from "../types.ts";
import { todayNY } from "../utils.ts";

/** Most cards one piece is on across one screen (every row and the week row). */
export const SCREEN_CAP = 2;
/**
 * The page cap a plain row owed to the section may use when the strict cap leaves it short.
 * Same as SCREEN_CAP: a twin group is on two cards at most, and a short row ships short.
 */
export const RELAXED_CAP = SCREEN_CAP;
/** A row shrinks to this before it gives up its theme. */
export const ROW_MIN = 3;
export const FORGOTTEN_ID = "forgotten";
export const FORGOTTEN_TITLE = "Forgotten pieces";
/** A piece is forgotten after this many days unworn and unsuggested. */
export const FORGOTTEN_DAYS = 30;
/** Days since a suggestion after which a piece counts as fully unseen. */
const UNSEEN_DAYS = 14;
const IDLE_DAYS = 90;
/** Themed rows one screen shows, as visibleDetectors' cap. */
export const THEME_ROWS = 4;
/** Candidates per slot a hero may try; cheap checks one hero, then one row, may spend. */
const BEAM = 8;

/** An oversized top under a regular counting jacket fails JKT-LAY-9. Skip it before it spends a try. */
function regularCountingJacket(g: Garment): boolean {
  if (oversizedOf(g)) return false;
  const info = jacketInfo(g);
  return Boolean(info.countsAsJacket && info.class && info.class !== "mid");
}
const HERO_TRIES = 400;
const ROW_TRIES = 8000;
/**
 * A plain row's budget: its heroes may each need a wide retry when the day asks for a jacket.
 * 32000 so a pairable hero late in the draw (the brown suede mules on out/fall, Oct 9 2026's
 * seed) still gets its retry: at 16000 the row closed one card short of its six shoe groups.
 */
const WIDE_ROW_TRIES = 32000;
/** A plain (unthemed) hero that fails the beam retries over every open partner, this many tries. */
const WIDE_TRIES = 2400;
/** One pairability check for a piece that failed as a hero: every partner, no row or page cap. */
const PAIR_TRIES = 8000;
/** Heroes not yet known to pair that a plain row may try: bounds a first page in a new scope. */
const UNKNOWN_HEROES = 96;
/** Wide retries a plain row spends on heroes whose pairability is still unknown (the search cap hit). */
const UNKNOWN_WIDE = 4;
/** Rows the idea section always shows under rotation: the themes, the forgotten row, then plain rows from the whole closet. */
export const STORY_ROWS = 4;
export const FILL_ID = "more";
/** Titles of the plain rows that fill the section to STORY_ROWS, in order. */
export const FILL_TITLES = ["More from your closet", "Next in the rotation", "Another turn", "One more turn"] as const;
/** The rotation rows' occasion gate: weekday takes any long-sleeve top. */
const WIDE = { wideWeekdayTops: true } as const;
/** Brown suede jackets past this share of a page's jackets are swapped for the next jacket. */
export const SUEDE_SHARE = 1 / 3;
/** A colour family at this share of the page's pieces ranks its pieces after the rest. */
export const FAMILY_SHARE = 1 / 3;
/** Pieces on the page before a family share is judged. */
const FAMILY_MIN = 6;
/** Pushes a partner behind every rank; ranks are bounded by the closet size. */
const FAMILY_PENALTY = 1e6;

type SlotName = "top" | "bottom" | "shoe" | "layer";

export type ColorFamily = "blue" | "white" | "brown" | "green" | "red" | "pink" | "grey";

const FAMILY: Record<PaletteColor, ColorFamily> = {
  navy: "blue",
  "light blue": "blue",
  cream: "white",
  white: "white",
  ivory: "white",
  khaki: "brown",
  beige: "brown",
  tan: "brown",
  camel: "brown",
  brown: "brown",
  chocolate: "brown",
  gold: "brown",
  olive: "green",
  forest: "green",
  maroon: "red",
  burgundy: "red",
  wine: "red",
  rust: "red",
  pink: "pink",
  blush: "pink",
  grey: "grey",
  charcoal: "grey",
  black: "grey",
};

const FAMILY_OF = new WeakMap<Garment, ColorFamily | null>();

/** The piece's colour family: the colour its name leads with, else its first tagged colour. */
export function colorFamily(g: Garment): ColorFamily | null {
  const hit = FAMILY_OF.get(g);
  if (hit !== undefined) return hit;
  const color = nameLeadColor(g.name) ?? looseColor(g.colors?.[0]);
  const fam = color ? FAMILY[color] : null;
  FAMILY_OF.set(g, fam);
  return fam;
}

/** Share of the counted pieces (cards' pieces, as pieceCounts) in each colour family. */
export function familyShares(counts: ReadonlyMap<string, number>, byId: ReadonlyMap<string, Garment>): Map<ColorFamily, number> {
  let total = 0;
  const per = new Map<ColorFamily, number>();
  for (const [id, n] of counts) {
    const g = byId.get(id);
    if (!g) continue;
    total += n;
    const fam = colorFamily(g);
    if (fam) per.set(fam, (per.get(fam) ?? 0) + n);
  }
  const out = new Map<ColorFamily, number>();
  if (total) for (const [fam, n] of per) out.set(fam, n / total);
  return out;
}

/**
 * Look-alike pieces: the slot, the colour the name leads with (else the first tagged colour),
 * the material and the last word of the name. Four pairs of "white leather sneakers" stored as
 * four garments, or a brown suede bomber and a brown suede field jacket, are one piece to the
 * eye, so the row and page caps and the rotation treat them as one.
 */
export function twinKey(g: Garment): string {
  const view = readGarment(g);
  const words = (view.name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const noun = (words.at(-1) ?? "").replace(/(?<!s)s$/, "");
  const color = nameLeadColor(view.name) ?? looseColor(view.colors?.[0]) ?? (view.colors?.[0] ?? "").trim().toLowerCase();
  const material = (view.material ?? "").trim().toLowerCase() || words.at(-2) || "";
  return `${slotOf(view)}|${color}|${material}|${noun}`;
}

/**
 * The photo a piece was added from (fileHash: the fingerprint of the source file, see rack.ts).
 * Two garments made from one photo are one piece stored twice, whatever their name or material
 * fields say; a piece with no hash stands on its own.
 */
function materialBlank(g: Garment): boolean {
  return !(g.material ?? "").trim();
}

/** Lowercase, punctuation to spaces, one space between words, a trailing plural s dropped. */
function normalizedName(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length) words[words.length - 1] = words[words.length - 1]!.replace(/(?<!s)s$/, "");
  return words.join(" ");
}

/** Full name plus subtype. A blank material joins a filled piece only when both match. */
function lookAlikeKey(g: Garment): string {
  const subtype = (g.subtype ?? "").trim().toLowerCase().replace(/(?<!s)s$/, "");
  return `${normalizedName(g.name)}|${subtype}`;
}

function photoKey(g: Garment): string | null {
  const hash = (g.fileHash ?? "").trim();
  return hash ? `${slotOf(g)}|${hash}` : null;
}

export type Twins = {
  key: (g: Garment) => string;
  /** The pieces that share a key with `g`, `g` among them. */
  of: (g: Garment) => readonly Garment[];
};

/**
 * The twin groups of a pool: built once per page, read by every row. twinKey groups first;
 * then groups whose members share a photo (photoKey) are merged into one (only ever more
 * grouping, never a split). A name alone never merges: two shirts both stored as "brown blue
 * plaid shirt" (a regular collar, warmth 3, and a button-down, warmth 2) are two shirts, so
 * each gets its own cards under the caps and its own turn of the rotation.
 */
export function twinGroups(pool: readonly Garment[]): Twins {
  const alias = new Map<string, string>();
  const find = (key: string): string => {
    let out = key;
    while (alias.has(out)) out = alias.get(out)!;
    return out;
  };
  const byPhoto = new Map<string, string>();
  for (const g of pool) {
    const photo = photoKey(g);
    if (!photo) continue;
    const key = find(twinKey(g));
    const have = byPhoto.get(photo);
    if (have === undefined) byPhoto.set(photo, key);
    else if (find(have) !== key) alias.set(key, find(have));
  }
  /* A blank joins one filled piece with the same full name and subtype. It does not pull the other filled pieces into that group. */
  const alike = new Map<string, Garment[]>();
  for (const g of pool) {
    const key = lookAlikeKey(g);
    const list = alike.get(key);
    if (list) list.push(g);
    else alike.set(key, [g]);
  }
  for (const group of alike.values()) {
    const filled = group.filter((g) => !materialBlank(g));
    const blanks = group.filter(materialBlank);
    if (!filled.length || !blanks.length) continue;
    const root = find(twinKey(filled[0]!));
    for (const blank of blanks) {
      const key = find(twinKey(blank));
      if (key !== root) alias.set(key, root);
    }
  }
  const keys = new Map<string, string>();
  const groups = new Map<string, Garment[]>();
  for (const g of pool) {
    const key = find(twinKey(g));
    keys.set(g.id, key);
    const group = groups.get(key);
    if (group) group.push(g);
    else groups.set(key, [g]);
  }
  const key = (g: Garment) => keys.get(g.id) ?? twinKey(g);
  return { key, of: (g) => groups.get(key(g)) ?? [g] };
}

/** No grouping: every piece its own twin. What the rows use when no rotation is in play. */
export function soloTwins(): Twins {
  return { key: (g) => g.id, of: (g) => [g] };
}

/** Cards per twin key across the looks: what the page cap is really checked against. */
export function twinCounts(looks: readonly (readonly Garment[])[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const look of looks) for (const g of look) counts.set(twinKey(g), (counts.get(twinKey(g)) ?? 0) + 1);
  return counts;
}

/** Look keys still in this cycle. A later swap must not rebuild one. A reset's held keys are separate: the rows are dressed first, then breakHeld retouches any card that rebuilt one. */
function shownLooks(rotation?: Rotation): Set<string> | null {
  return rotation?.looks.length ? new Set(rotation.looks) : null;
}

/**
 * A card whose look a reset just cleared is retouched: one piece is swapped for
 * the first legal alternative that is not itself a shown look. The search is
 * left alone, so the rows stay the ones the cycle would have dressed.
 */
function breakHeld(
  rows: Garment[][][],
  d: Dresser,
  rotation: Rotation | undefined,
  twins: Twins,
  waived?: Map<string, string[]>,
  /** Twin keys already on the page outside `rows` (the week row). */
  outside?: ReadonlyMap<string, number>,
): void {
  const blocked = new Set([...(rotation?.looks ?? []), ...(rotation?.hold ?? [])]);
  if (!blocked.size) return;
  const pools = [d.bottoms, d.tops, d.shoes, d.layers];
  const pageUses = (key: string, except: Garment): number => {
    let n = outside?.get(key) ?? 0;
    for (const row of rows) for (const card of row) for (const piece of card) {
      if (piece.id === except.id) continue;
      if (twins.key(piece) === key) n += 1;
    }
    return n;
  };
  for (const looks of rows) {
    for (let i = looks.length - 1; i >= 0; i -= 1) {
      const look = looks[i]!;
      if (!blocked.has(rotationLookKey(look.map((g) => g.id)))) continue;
      const relax = waived?.get(lookKey(look)) ?? [];
      let next: Garment[] | undefined;
      for (const piece of look) {
        const core = look.filter((g) => g.id !== piece.id);
        const rowUsed = new Set(looks.flat().map((g) => twins.key(g)));
        rowUsed.delete(twins.key(piece));
        for (const pool of pools) {
          for (const candidate of pool) {
            if (candidate.id === piece.id || rowUsed.has(twins.key(candidate))) continue;
            if (pageUses(twins.key(candidate), piece) >= SCREEN_CAP) continue;
            const swapped = [...core, candidate];
            const key = rotationLookKey(swapped.map((g) => g.id));
            if (blocked.has(key) || !d.finalOk(swapped, relax)) continue;
            next = swapped;
            break;
          }
          if (next) break;
        }
        if (next) break;
      }
      if (!next) {
        looks.splice(i, 1);
        continue;
      }
      blocked.add(rotationLookKey(next.map((g) => g.id)));
      if (waived) {
        const prev = waived.get(lookKey(look));
        if (prev) waived.set(lookKey(next), prev);
      }
      looks[i] = next;
    }
  }
}

function repeatsShown(shown: Set<string> | null | undefined, pieces: readonly { id: string }[]): boolean {
  return Boolean(shown?.has(rotationLookKey(pieces.map((g) => g.id))));
}

/** Cards the twins of `g` are on, by the id counts. */
function twinCount(counts: ReadonlyMap<string, number>, twins: Twins, g: Garment): number {
  let n = 0;
  for (const t of twins.of(g)) n += counts.get(t.id) ?? 0;
  return n;
}

export type IdeaContext = {
  occasion: Occasion | string;
  season: Season | string;
  color?: string | null;
  weatherF?: number;
  /** Today's measured high, rain and wind. The season argument stays the preview season. */
  conditions?: JacketGateConditions;
  /** 0 is the best row; a Re-dress salt re-orders the heroes and their partners. */
  salt?: number;
  /** Piece ids already on the screen before the rows (the week row), one entry per card. */
  onScreen?: readonly string[];
  /** Last day each piece was suggested: a drop, a journal entry, a saved look. Absent = never. */
  suggested?: ReadonlyMap<string, string>;
  today?: string;
  /** Session rotation: least-recently-shown pieces lead; looks seen this cycle are refused. */
  rotation?: Rotation;
  /** Pieces that pair with nothing here (weekRotationRow's unpairable): never tried as heroes. */
  stuck?: ReadonlySet<string>;
  /**
   * Ids of the pieces that lead a card already on the page (the week row's `leads`: each card's
   * leadPiece). A piece leads one card a page, so no idea row card leads with them.
   */
  leadIds?: readonly string[];
  /** The piece the "Wear what's sitting" note names. Dressed first when it pairs. */
  pin?: string | null;
  /** Week-row cards already on the page, so the sneaker cap is the whole page. */
  shoePrior?: { cards: number; sneakers: number };
  /** False draws the page without the scarce-partner hold. The default draws with it. */
  partnerHold?: boolean;
  /** Experiment. Absent or false is today's path. */
  experiment?: boolean;
  /** Absent or "mens" keeps today's week row. */
  wardrobe?: "mens" | "womens" | "both";
};

/** Weather and the page's layer tally, shared by every row of one build. */
export type DressPass = {
  occasion: Occasion | string;
  season: Season;
  weatherF?: number;
  conditions?: JacketGateConditions;
  layerTally: LayerTally;
  /** Set once a Weekday or Out card carries a blazer. */
  tailorPlaced?: { placed: number };
  pin?: string;
  /** The family's signature fall shape is being seated: the shape boost applies whatever the chapter. */
  shapeSeat?: boolean;
};

/** A hero or partner with its draw key: the larger the key, the sooner it is tried. */
type Keyed = { g: Garment; slot: SlotName; key: number };

function finiteTemp(n: unknown): number | undefined {
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function daysBetween(from: string, to: string): number {
  const ms = Date.parse(to) - Date.parse(from);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.round(ms / 86_400_000));
}

/**
 * Last day each piece was put in front of the user: today's drop, the wear journal, and the
 * saved looks (the week the Lookbook keeps). Nothing is written; this only reads the store.
 */
export function lastSuggested(input: {
  drop?: { date: string; garmentIds: readonly string[] } | null;
  journal?: readonly { date: string; garmentIds: readonly string[] }[];
  looks?: readonly { createdAt: string; garmentIds: readonly string[] }[];
}): Map<string, string> {
  const out = new Map<string, string>();
  const note = (day: string, ids: readonly string[]) => {
    const iso = day.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    for (const id of ids) {
      const have = out.get(id);
      if (!have || have < iso) out.set(id, iso);
    }
  };
  if (input.drop) note(input.drop.date, input.drop.garmentIds);
  for (const row of input.journal ?? []) note(row.date, row.garmentIds);
  for (const look of input.looks ?? []) note(look.createdAt, look.garmentIds);
  return out;
}

/** 0..1 before the on-screen penalty: half days idle, half days since a suggestion. */
export function freshness(
  g: Garment,
  ctx: { today: string; suggested?: ReadonlyMap<string, string> },
  onScreen = 0,
): number {
  const idle = Math.min(daysIdle(g, ctx.today), IDLE_DAYS) / IDLE_DAYS;
  const last = ctx.suggested?.get(g.id);
  const unseen = last ? Math.min(daysBetween(last, ctx.today), UNSEEN_DAYS) / UNSEEN_DAYS : 1;
  return 0.5 * idle + 0.5 * unseen - 0.75 * onScreen;
}

/** Pieces not worn and not suggested for FORGOTTEN_DAYS. Accessories never count. */
export function forgottenIds(
  garments: Garment[],
  ctx: { today?: string; suggested?: ReadonlyMap<string, string> } = {},
): Set<string> {
  const today = ctx.today ?? todayNY();
  const out = new Set<string>();
  for (const g of livePool(garments)) {
    const slot = slotOf(g);
    if (slot !== "top" && slot !== "dress" && slot !== "bottom" && slot !== "footwear" && slot !== "outerwear") continue;
    if (daysIdle(g, today) < FORGOTTEN_DAYS) continue;
    const last = ctx.suggested?.get(g.id);
    if (last && daysBetween(last, today) < FORGOTTEN_DAYS) continue;
    out.add(g.id);
  }
  return out;
}

/** A theme piece: core grade in its slot, or an anchor hit for that slot. */
function isTheme(cell: Cell, g: Garment, slot: SlotName): boolean {
  if (cellKit.grade(cell, g, slot) === "core") return true;
  if (!cell.anchors?.any[slot]?.length) return false;
  const probe = { [slot]: g } as unknown as { top: Garment; bottom: Garment; shoe: Garment; layer?: Garment };
  return cellKit.anchorHits(cell, probe) > 0;
}

/** The theme pieces of a look for a cell. Every idea card has at least one. */
export function themePieces(cellId: string, look: Garment[]): Garment[] {
  const cell = cellKit.cells().find((row) => row.id === cellId || row.key === cellId);
  if (!cell) return [];
  return look.filter((g) => {
    const slot = slotNameOf(g, cell);
    return slot ? isTheme(cell, g, slot) : false;
  });
}

function slotNameOf(g: Garment, cell: Cell): SlotName | null {
  const s = slotOf(g);
  if (s === "bottom") return "bottom";
  if (s === "footwear") return "shoe";
  if (cellKit.slotRole(g, cell) === "top") return "top";
  if (cellKit.layerRole(g, cell)) return "layer";
  return null;
}

/** Every piece of every card counted: the screen's cap is checked against this. */
export function pieceCounts(looks: readonly (readonly { id: string }[])[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const look of looks) for (const g of look) counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
  return counts;
}

/** Cards in order, dropping any that would put a piece on more than `cap` cards. */
export function capScreenLooks<T extends { garmentIds: readonly string[] }>(looks: readonly T[], cap = SCREEN_CAP): T[] {
  const counts = new Map<string, number>();
  const out: T[] = [];
  for (const look of looks) {
    if (look.garmentIds.some((id) => (counts.get(id) ?? 0) >= cap)) continue;
    for (const id of look.garmentIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    out.push(look);
  }
  return out;
}

/**
 * Pieces (other than jackets) that sit on more than one card of the row, by id. Empty for a
 * good row. Look-alikes are checked with twinCounts.
 */
export function rowRepeats(looks: readonly Garment[][], jackets = false): Garment[] {
  const seen = new Map<string, Garment>();
  const out = new Map<string, Garment>();
  for (const look of looks) {
    for (const g of look) {
      const outer = wearSlot(g) === "outer" || slotOf(g) === "outerwear";
      if (outer !== jackets) continue;
      if (seen.has(g.id)) out.set(g.id, g);
      else seen.set(g.id, g);
    }
  }
  return [...out.values()];
}

type Dresser = {
  tops: Garment[];
  bottoms: Garment[];
  shoes: Garment[];
  layers: Garment[];
  /** A core (top, bottom, shoe) that may still take a layer. */
  coreOk: (core: Garment[]) => boolean;
  /** A finished look: the cheap gates, the colour filter, then the rules; `relax` names the soft rules a tier waives. */
  finalOk: (pieces: Garment[], relax?: readonly string[]) => boolean;
  /** The lowest relax tier the finished look passes under (0 strict), -1 when none: one rule check (cellKit.ruleTier). */
  tierOf: (pieces: Garment[]) => number;
  /** A bare core may ship (no jacket owed by the weather or the theme). */
  bareOk: (core: Garment[]) => boolean;
  theme: (g: Garment, slot: SlotName) => boolean;
  /** A plain dresser: a hero that fails the beam is retried over every open partner. */
  wide?: boolean;
  /**
   * A layer the core search can pass over. Keys are already drawn and the try is already
   * charged, so the page's budget and the winning card stay put. A winter jacket season
   * fails JKT-COV-2 for a light outer with no mid, and for any non-heavy outer whose
   * warmth with the top is under 6. This search never builds a mid.
   */
  skipLayer?: (layer: Garment, core: readonly Garment[]) => boolean;
};

type Budget = { tries: number; hero: number };

/** A card's identity for the waiver record: its ids, sorted. */
function lookKey(look: readonly Garment[]): string {
  return look.map((g) => g.id).sort().join('|');
}

function orderBy(list: Keyed[]): Garment[] {
  return list.sort((a, b) => b.key - a.key || a.g.id.localeCompare(b.g.id)).map((row) => row.g);
}

/**
 * One card from one hero: the partners per slot in draw order (the largest keys first), first
 * rule-passing look wins. A layer not yet on screen comes before a bare core; a bare core
 * before a layer already on screen.
 */
function dressHero(
  hero: Keyed,
  d: Dresser,
  key: (g: Garment, slot: SlotName) => number,
  open: (g: Garment) => boolean,
  countOf: (g: Garment) => number,
  budget: Budget,
  beam = BEAM,
  relax: readonly string[] = [],
): Garment[] | null {
  const pick = (list: Garment[], slot: SlotName): Garment[] =>
    hero.slot === slot
      ? [hero.g]
      : orderBy(list.filter((g) => g.id !== hero.g.id && open(g)).map((g) => ({ g, slot, key: key(g, slot) }))).slice(
          0,
          beam,
        );
  const tops = pick(d.tops, "top");
  const bottoms = pick(d.bottoms, "bottom");
  const shoes = pick(d.shoes, "shoe");
  const layers = pick(d.layers, "layer");
  const freshLayers = layers.filter((g) => countOf(g) === 0);
  const shownLayers = layers.filter((g) => countOf(g) > 0);
  for (const top of tops) {
    for (const bottom of bottoms) {
      for (const shoe of shoes) {
        if (budget.tries <= 0 || budget.hero <= 0) return null;
        budget.tries -= 1;
        budget.hero -= 1;
        const core = [top, bottom, shoe];
        if (!d.coreOk(core)) continue;
        const layered = (list: Garment[]): Garment[] | null => {
          for (const layer of list) {
            if (oversizedOf(top) && regularCountingJacket(layer)) continue;
            if (budget.tries <= 0 || budget.hero <= 0) return null;
            budget.tries -= 1;
            budget.hero -= 1;
            /* The try is spent either way. A layer that cannot pass is not sent through the rules. */
            if (d.skipLayer?.(layer, core)) continue;
            const pieces = [...core, layer];
            if (d.finalOk(pieces, relax)) return pieces;
          }
          return null;
        };
        const fresh = layered(freshLayers);
        if (fresh) return fresh;
        if (hero.slot !== "layer" && d.bareOk(core) && d.finalOk(core, relax)) return core;
        const shown = layered(shownLayers);
        if (shown) return shown;
      }
    }
  }
  return null;
}

type RowOpts = {
  salt: number;
  /** The seed of this row's draws (drawSeed: the day, the row, the closet, the Re-dress salt). */
  stream?: number;
  fresh: (g: Garment, onScreen: number) => number;
  rotation?: Rotation;
  /** Cards at most; ROW_MAX unless the caller says. */
  max?: number;
  /** Never a hero: known to pair with nothing here. */
  skip?: ReadonlySet<string>;
  /** Cards already in the row (a fill pass): their pieces stay distinct, their counts stand. */
  seed?: readonly Garment[][];
  /** The page's look-alike groups; built from the dresser's pools when the caller has none. */
  twins?: Twins;
  /** Cards a piece (with its twins) may be on across the page; SCREEN_CAP unless a relaxed pass says. */
  cap?: number;
  /**
   * For a plain dresser: whether a hero pairs with anything here at all. A hero not yet known
   * gets the cheap verdict first, then the beam; a failure is checked (a few full searches per
   * page) and costs the row nothing. After UNKNOWN_HEROES unknowns, only heroes known to pair
   * are tried, so a first page in a new scope stays quick and still fills.
   */
  pairable?: Pairable;
  /**
   * Twin keys of the pieces that lead a card somewhere on this page (leadPiece: the outer
   * layer, else the top, as the card shows it). A piece leads one card a page: a jacket that
   * leads already is closed to the row (a jacket always leads its card); a top that leads
   * already may still sit under a jacket but not lead a bare card. Mutated as cards land, so
   * callers that may discard a row hand in a copy and commit it with the row.
   */
  led?: Set<string>;
  /** Partners tried per slot. A family pool is thin, so the usual eight misses legal pieces. */
  beam?: number;
  /** Which piece a card of this row leads with; leadPiece (the idea card) unless the caller says. */
  leadOf?: (pieces: readonly Garment[]) => Garment | null;
  /** Filled per card landed, by lookKey: the soft rules waived for it (empty for a strict card). */
  waived?: Map<string, string[]>;
  /** Layering, the blazer stack and the pinned piece. Absent on a row that does not dress. */
  pass?: DressPass;
  /** Overrides the row's search budget. The week row asks for more than an idea row. */
  tries?: number;
  /** Dressed first after any pin (coverRow's retry): its own draw stream, as a pin. */
  first?: string;
  /** Filled with the owed heroes (not yet shown this cycle) the row tried and could not dress. */
  missed?: Garment[];
  /**
   * Partners an owed piece cannot dress without, keyed by twin. A hero that does not own the
   * key ranks them last, so they stay open for the piece that needs them.
   */
  hold?: Map<string, Set<string>>;
  /** Owed pieces that dress alone. The row tries them before it spends their partners. */
  urgent?: Set<string>;
  /** False skips the scarce-partner hold. The default applies it on a later page of a cycle. */
  partnerHold?: boolean;
};

type Pairable = {
  /** Cached answer, no search. */
  known: (g: Garment) => boolean | undefined;
  /** The cached verdict itself (its tier, cost and whether it was the cheap verdict), or undefined. */
  verdict: (g: Garment) => PairVerdict | undefined;
  /** The relax tier a known-pairable piece needs (0: none), undefined when unknown or unpairable. */
  tier: (g: Garment) => number | undefined;
  /** The cheap verdict only: false when no core passes the cheap rules, else undefined. */
  cheap: (g: Garment) => false | undefined;
  /** Cached answer, or a search when this page still may run one. */
  check: (g: Garment) => boolean | undefined;
  /** A hero that dressed pairs here. */
  note: (g: Garment, ok: boolean) => void;
};

/**
 * Hero-first cards for one theme. Pieces distinct within the row, counts bumped as it goes.
 * With a rotation, heroes come least-recently-shown first and the partners are drawn by
 * rotation weight (the least-recently-shown weigh most; a piece never shown weighs double),
 * and a look seen this cycle is refused. Without one, heroes and partners are drawn by
 * freshness (days idle, days since a suggestion). Nothing is ranked by fit.
 */
function heroRow(d: Dresser, counts: Map<string, number>, opts: RowOpts): Garment[][] {
  const { salt, fresh, rotation } = opts;
  const max = opts.max ?? ROW_MAX;
  const rng: Rng = rngFromSalt(opts.stream ?? (salt >>> 0) + 1);
  const pools: [Garment[], SlotName][] = [
    [d.tops, "top"],
    [d.bottoms, "bottom"],
    [d.shoes, "shoe"],
    [d.layers, "layer"],
  ];
  const byId = new Map<string, Garment>();
  for (const [list] of pools) for (const g of list) byId.set(g.id, g);
  const twins = opts.twins ?? (rotation ? twinGroups([...byId.values()]) : soloTwins());
  /* A piece's cards on the page are its twins' cards too: one white sneaker, however many pairs. */
  const countOf = (g: Garment) => twinCount(counts, twins, g);
  const rowUsed = new Set<string>();
  const looks: Garment[][] = opts.seed ? opts.seed.map((look) => [...look]) : [];
  for (const look of looks) for (const g of look) rowUsed.add(twins.key(g));
  const cap = opts.cap ?? SCREEN_CAP;
  const open = (g: Garment) => !rowUsed.has(twins.key(g)) && countOf(g) < cap;
  const rank = rotation ? twinRank(rotationRank(rotation), twins, byId.size) : null;
  /* The rotation weight of a piece: the longest unshown weigh most, a piece never shown double. */
  const span = Math.max(1, byId.size);
  const rotationWeight = (g: Garment): number => {
    const r = rank ? rank(g) : -1;
    if (r < 0) return 2;
    return 1 + (span - Math.min(r, span)) / span;
  };
  /* A partner whose colour family already holds FAMILY_SHARE of the page goes behind the rest.
     The crowded families are read once per hero: the counts move only when a card lands. */
  let hot = new Set<ColorFamily>();
  const crowdedFamilies = (): Set<ColorFamily> => {
    let total = 0;
    for (const n of counts.values()) total += n;
    const out = new Set<ColorFamily>();
    if (total < FAMILY_MIN) return out;
    for (const [fam, share] of familyShares(counts, byId)) if (share >= FAMILY_SHARE) out.add(fam);
    return out;
  };
  const crowded = (g: Garment): number => {
    const fam = colorFamily(g);
    return fam && hot.has(fam) ? FAMILY_PENALTY : 0;
  };
  /* A relaxed pass (cap past SCREEN_CAP) still takes pieces under the strict cap first. */
  const over = (g: Garment) => (cap > SCREEN_CAP && countOf(g) >= SCREEN_CAP ? FAMILY_PENALTY : 0);
  /* Heroes: the rotation queue's order (least-recently-shown first), else a freshness draw. */
  const heroKey = rank
    ? (g: Garment) => -rank(g) - over(g)
    : (g: Garment) => drawKey(1 + Math.max(0, fresh(g, countOf(g))), rng) - over(g);
  /* Partners: one draw key each (Efraimidis–Spirakis) by rotation weight, else by freshness; a
     crowded colour family and a piece past the strict cap go behind every other, in tiers.
     At 45°F or under, or on a wet day, a boot weighs double and a sneaker half. */
  const climate = shoeClimate(opts.pass?.weatherF, opts.pass?.conditions?.highF, opts.pass?.conditions?.wet === true);
  const partnerKey = (g: Garment): number =>
    drawKey((rank ? rotationWeight(g) : 1 + Math.max(0, fresh(g, countOf(g)))) * shoeWeight(g, climate), rng) -
    crowded(g) -
    over(g);
  const seen = shownLooks(rotation);
  /* Owed: neither the piece nor a look-alike has been shown since the cycle last reset. */
  const shownKeys = new Set((rotation?.shown ?? []).map((id) => (byId.get(id) ? twins.key(byId.get(id)!) : id)));
  const owed = (g: Garment) => Boolean(rotation) && !shownKeys.has(twins.key(g));
  /* A piece leads one card a page (RowOpts.led). A led jacket is closed as hero and partner;
     a led top is closed as a bare card's lead only. The finished look is checked whatever the
     path, so the rule holds for every card this row lands. */
  const led = opts.led;
  const leadOf = opts.leadOf ?? leadPiece;
  const isLed = (g: Garment) => Boolean(led?.size && led.has(twins.key(g)));
  const leadOk = (pieces: Garment[]) => {
    const lead = leadOf(pieces);
    return !lead || !isLed(lead);
  };
  const dd: Dresser = {
    ...d,
    finalOk: (pieces, relax) =>
      d.finalOk(pieces, relax) && (!seen || !seen.has(rotationLookKey(pieces.map((g) => g.id)))) && leadOk(pieces),
  };
  const tiers = relaxTiers();
  const heroes: Keyed[] = [];
  for (const [list, slot] of pools) {
    for (const g of list) if (!opts.skip?.has(g.id) && d.theme(g, slot)) heroes.push({ g, slot, key: heroKey(g) });
  }
  heroes.sort((a, b) => b.key - a.key || a.g.id.localeCompare(b.g.id));
  if (opts.pass?.pin) {
    const pin = opts.pass.pin;
    const at = heroes.findIndex((h) => h.g.id === pin);
    if (at > 0) {
      const [hero] = heroes.splice(at, 1);
      if (hero) heroes.unshift(hero);
    }
  }
  if (opts.first && opts.first !== opts.pass?.pin) {
    const at = heroes.findIndex((h) => h.g.id === opts.first);
    const to = opts.pass?.pin && heroes[0]?.g.id === opts.pass.pin ? 1 : 0;
    if (at > to) {
      const [hero] = heroes.splice(at, 1);
      if (hero) heroes.splice(to, 0, hero);
    }
  }
  /* A piece that cannot dress without a held partner is tried before the row spends that partner. */
  if ((opts.hold && opts.hold.size) || opts.urgent?.size) {
    const owners = new Set<string>(opts.urgent ?? []);
    if (opts.hold) for (const ids of opts.hold.values()) for (const id of ids) owners.add(id);
    const front: Keyed[] = [];
    const rest: Keyed[] = [];
    const pinned = new Set<string>();
    if (opts.pass?.pin) pinned.add(opts.pass.pin);
    if (opts.first) pinned.add(opts.first);
    for (const hero of heroes) {
      if (pinned.has(hero.g.id) || !owners.has(hero.g.id)) rest.push(hero);
      else front.push(hero);
    }
    heroes.splice(0, heroes.length, ...rest.filter((h) => pinned.has(h.g.id)), ...front, ...rest.filter((h) => !pinned.has(h.g.id)));
  }
  const budget: Budget = { tries: opts.tries ?? (d.wide ? WIDE_ROW_TRIES : ROW_TRIES), hero: HERO_TRIES };
  let unknownTried = 0;
  let unknownWide = 0;
  const needLayer = !d.bareOk([]);
  /* A jacket that leads a card already cannot sit on another (it would lead it too). */
  const openHere = (g: Garment) => open(g) && !(isLed(g) && isOuterPiece(g));
  for (const hero of heroes) {
    if (looks.length >= max || budget.tries <= 0) break;
    if (!openHere(hero.g)) continue;
    /* A partner slot with nothing open (the page cap, the row): no search, no pairability check. */
    if (
      (hero.slot !== "top" && !d.tops.some(openHere)) ||
      (hero.slot !== "bottom" && !d.bottoms.some(openHere)) ||
      (hero.slot !== "shoe" && !d.shoes.some(openHere)) ||
      (hero.slot !== "layer" && needLayer && !d.layers.some(openHere))
    )
      continue;
    /*
     * A hero the cheap verdict ruled out is never tried. Any other hero counts as an unknown
     * (UNKNOWN_HEROES) whether its verdict is still open or came from an earlier page's search
     * or row, so a page tries the same heroes and spends the same budget warm or cold; a hero a
     * search found unpairable is charged as that search was and skipped.
     */
    const verdict = opts.pairable?.verdict(hero.g);
    const holds = opts.hold ? [...opts.hold.values()].some((owners) => owners.has(hero.g.id)) : false;
    if (verdict?.cheap && !holds) continue;
    if (opts.pairable) {
      if (unknownTried >= UNKNOWN_HEROES) continue;
      unknownTried += 1;
      if (!verdict && !holds && opts.pairable.cheap(hero.g) === false) continue;
      /* A hero a search found unpairable takes the same path it took when its verdict was open
         (the strict attempt draws the same partner keys from the stream, the check charges the
         search's cost, the budget comes back), so the stream and the budget read the same. */
    }
    budget.hero = HERO_TRIES;
    const before = budget.tries;
    if (rank) hot = crowdedFamilies();
    /* One key per partner per hero: the draw is made once, the beam and the wide retry read it.
       The pinned hero draws from its own stream, so a miss leaves every later hero's draw put. */
    const pinned = hero.g.id === opts.pass?.pin || hero.g.id === opts.first;
    const pinRng = pinned ? rngFromSalt((opts.stream ?? salt) ^ 0x51ed) : null;
    const keys = new Map<string, number>();
    const keyOf = (g: Garment) => {
      let k = keys.get(g.id);
      if (k === undefined) {
        const weight = (rank ? rotationWeight(g) : 1 + Math.max(0, fresh(g, countOf(g)))) * shoeWeight(g, climate);
        k = pinRng ? drawKey(weight, pinRng) - crowded(g) - over(g) : partnerKey(g);
        k += modernShapeBoost(hero.g, hero.slot, g, opts.pass?.shapeSeat ? "modern" : opts.pass?.occasion);
        const owners = opts.hold?.get(twins.key(g));
        if (owners && !owners.has(hero.g.id)) k -= 1e15;
        keys.set(g.id, k);
      }
      return k;
    };
    /*
     * Strict first, whatever the cache knows, so a page draws the same rows whether or not an
     * earlier page already judged the hero. A wide row then retries a pairable hero under the
     * relax tier its full search found (0: none), and the card records the waived ids.
     */
    let look = dressHero(hero, dd, keyOf, openHere, countOf, budget, opts.beam ?? BEAM);
    let waivedHere: readonly string[] = [];
    /* null: the hero dressed without a check; undefined: checked, the page's searches were spent. */
    let pairs: boolean | undefined | null = null;
    if (!look && dd.wide && budget.tries > 0) {
      pairs = opts.pairable ? opts.pairable.check(hero.g) : true;
      const retry = pairs === true || (pairs === undefined && unknownWide < UNKNOWN_WIDE);
      if (pairs === undefined && retry) unknownWide += 1;
      if (retry) {
        /* Every open partner, strict first, then up the ladder one tier at a time (from the tier
           the hero's own verdict needs), so a partner that pairs only under a waiver, a jacket
           say, still completes the card, under the lowest tier that passes it. */
        const from = opts.pairable?.tier(hero.g) ?? 0;
        for (let t = from; !look && t < tiers.length && budget.tries > 0; t += 1) {
          budget.hero = WIDE_TRIES;
          waivedHere = tiers[t] ?? [];
          look = dressHero(hero, dd, keyOf, openHere, countOf, budget, Number.POSITIVE_INFINITY, waivedHere);
        }
      }
      /* Unpairable, or still unknown and not retried: the row keeps its budget for heroes that can dress. */
      if (!look && pairs !== true) budget.tries = before;
    }
    if (!look) {
      if (opts.missed && owed(hero.g)) opts.missed.push(hero.g);
      continue;
    }
    if (opts.pass) {
      const inLook = new Set(look.map((g) => twins.key(g)));
      const openLayer = (g: Garment) => openHere(g) && !inLook.has(twins.key(g));
      const layered = layerUp({
        look,
        tops: d.tops,
        keyOf,
        open: openLayer,
        finalOk: (pieces, relax) => dd.finalOk(pieces, relax),
        relax: waivedHere,
        tally: opts.pass.layerTally,
        enabled:
          ((opts.pass.occasion === "preppy" || opts.pass.occasion === "tailored") &&
            knitOverShirtOk(opts.pass.season, opts.pass.weatherF, opts.pass.conditions?.highF)) ||
          ((opts.pass.occasion === "weekday" || opts.pass.occasion === "out" || opts.pass.occasion === "weekend") &&
            coldLayer(opts.pass.season, opts.pass.weatherF, opts.pass.conditions?.highF)),
      });
      const covered = tailorUp({
        look: layered,
        layers: d.layers,
        keyOf,
        open: (g) => openLayer(g) && !layered.some((p) => twins.key(p) === twins.key(g)),
        finalOk: (pieces, relax) => dd.finalOk(pieces, relax),
        relax: waivedHere,
        tally: opts.pass.tailorPlaced ?? { placed: 1 },
        occasion: opts.pass.occasion,
      });
      const dry = opts.pass.conditions?.wet !== true;
      const casualDay = opts.pass.occasion === "weekday" || opts.pass.occasion === "weekend";
      const modernDay = opts.pass.occasion === "modern";
      if (dry && (casualDay || modernDay)) {
        const openNow = (have: readonly Garment[]) => (g: Garment) =>
          openLayer(g) && !have.some((p) => twins.key(p) === twins.key(g));
        const accept = (pieces: Garment[], relax?: readonly string[]) => dd.finalOk(pieces, relax);
        const shoed = loaferUp({
          look: covered,
          shoes: d.shoes,
          keyOf,
          open: openNow(covered),
          finalOk: accept,
          relax: waivedHere,
        });
        look = patternJacket({
          look: shoed,
          layers: d.layers,
          keyOf,
          open: openNow(shoed),
          finalOk: accept,
          relax: waivedHere,
        });
      } else {
        look = covered;
      }
    }
    if (opts.waived) opts.waived.set(lookKey(look), [...waivedHere]);
    /* A hero dressed while its verdict was open stays open: the next call takes the same path. */
    if (pairs !== undefined) opts.pairable?.note(hero.g, true);
    looks.push(look);
    for (const g of look) {
      rowUsed.add(twins.key(g));
      counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
    }
    const lead = leadOf(look);
    if (led && lead) led.add(twins.key(lead));
  }
  return looks;
}

/** The twin keys of the pieces that lead these cards (leadPiece), added to `led`. */
function noteLeads(looks: readonly (readonly Garment[])[], twins: Twins, led: Set<string>): void {
  for (const look of looks) {
    const lead = leadPiece(look);
    if (lead) led.add(twins.key(lead));
  }
}

/**
 * Least-recently-shown over twin groups: a group ranks by its latest-shown member, so four
 * pairs of the same sneaker take one turn, and within the group the member shown longest ago
 * leads. Ranks are -1 (never queued) or a queue index; the member term stays under one.
 */
function twinRank(rank: (id: string) => number, twins: Twins, span: number): (g: Garment) => number {
  const scale = span + 2;
  const memo = new Map<string, number>();
  return (g) => {
    const hit = memo.get(g.id);
    if (hit !== undefined) return hit;
    let latest = -1;
    for (const t of twins.of(g)) latest = Math.max(latest, rank(t.id));
    const out = latest + (rank(g.id) + 1) / scale;
    memo.set(g.id, out);
    return out;
  };
}

/** The rotation with no refused looks: the fill pass may show a look seen this cycle. */
function unseen(r: Rotation): Rotation {
  return r.looks.length ? { ...r, looks: [] } : r;
}

/**
 * heroRow, then when the row is short of `min` and the cycle refuses looks, the same row again
 * with the seen looks allowed: least-recently-shown pieces from the whole closet fill it to
 * `min` rather than leave it short. Without a rotation a row is what heroRow found.
 */
function clonePass(pass: DressPass | undefined): DressPass | undefined {
  if (!pass) return undefined;
  return {
    ...pass,
    layerTally: { ...pass.layerTally },
    ...(pass.tailorPlaced ? { tailorPlaced: { ...pass.tailorPlaced } } : {}),
  };
}

/** One fill, on copies of the page counts, leads and tallies. Nothing is written back. */
function drawFilled(
  d: Dresser,
  base: Map<string, number>,
  opts: RowOpts,
  min: number,
): { looks: Garment[][]; counts: Map<string, number>; led?: Set<string>; pass?: DressPass } {
  const counts = new Map(base);
  const led = opts.led ? new Set(opts.led) : undefined;
  const pass = clonePass(opts.pass);
  const local: RowOpts = { ...opts, ...(led ? { led } : {}), ...(pass ? { pass } : {}) };
  let looks = coverRow(d, counts, local);
  if (looks.length < min && local.rotation?.looks.length) {
    looks = heroRow(d, counts, {
      ...local,
      rotation: unseen(local.rotation),
      seed: looks,
      max: Math.max(min, looks.length),
    });
  }
  return { looks, counts, ...(local.led ? { led: local.led } : {}), ...(local.pass ? { pass: local.pass } : {}) };
}

function commitFilled(
  counts: Map<string, number>,
  opts: RowOpts,
  drawn: { counts: Map<string, number>; led?: Set<string>; pass?: DressPass },
): void {
  counts.clear();
  for (const [k, v] of drawn.counts) counts.set(k, v);
  if (opts.led && drawn.led) {
    opts.led.clear();
    for (const k of drawn.led) opts.led.add(k);
  }
  if (opts.pass && drawn.pass) {
    Object.assign(opts.pass.layerTally, drawn.pass.layerTally);
    if (opts.pass.tailorPlaced && drawn.pass.tailorPlaced) Object.assign(opts.pass.tailorPlaced, drawn.pass.tailorPlaced);
  }
}

function fillRow(d: Dresser, counts: Map<string, number>, opts: RowOpts, min: number): Garment[][] {
  /* Outside fall an owed piece can be one the season will never show. Holding its partners
     shortens a later page, so summer and winter draw once, with no hold. */
  const holdSeason = !opts.pass?.season || opts.pass.season === "fall";
  const skipHold = !holdSeason || opts.partnerHold === false || Boolean(opts.hold) || Boolean(opts.urgent) || !cycleOwes(opts, counts);
  if (skipHold) {
    const looks = coverRow(d, counts, opts);
    if (looks.length >= min || !opts.rotation?.looks.length) return looks;
    return heroRow(d, counts, { ...opts, rotation: unseen(opts.rotation), seed: looks, max: Math.max(min, looks.length) });
  }
  /* The hold keeps a narrow piece's partners. Keep that draw only when the row is not shorter. */
  const held = drawFilled(d, counts, { ...opts, ...scarcePartners(d, counts, opts) }, min);
  const open = drawFilled(d, counts, opts, min);
  const keep = held.looks.length >= open.looks.length ? held : open;
  commitFilled(counts, opts, keep);
  return keep.looks;
}

/**
 * heroRow with the cycle's coverage promise kept during selection, not after it. Heroes are
 * tried least-recently-shown first, but a piece with few legal partners loses them to an
 * earlier hero of the same row and waits pages for its turn. When the row tried such an owed
 * piece (not shown this cycle) and could not dress it, the row is drawn again with that piece
 * dressed first (the pin path: its own draw stream, every other draw unchanged). The retry is
 * kept only when it lands as many cards and shows more owed pieces; otherwise the first draw
 * stands. Both draws run on copies of the page state, and only the kept one is committed.
 * A cycle's first page owes nothing yet, so it draws once, as before.
 */
function coverRow(d: Dresser, counts: Map<string, number>, opts: RowOpts): Garment[][] {
  /* Nothing is overdue on a cycle's first page: every piece it has shown is still on this screen. */
  const rotation = opts.rotation;
  if (!rotation || rotation.shown.every((id) => counts.has(id)) || !opts.pass || opts.seed?.length) return heroRow(d, counts, opts);
  const attempt = (first?: string) => {
    const c = new Map(counts);
    const led = opts.led ? new Set(opts.led) : undefined;
    const pass: DressPass = {
      ...opts.pass!,
      layerTally: { ...opts.pass!.layerTally },
      ...(opts.pass!.tailorPlaced ? { tailorPlaced: { ...opts.pass!.tailorPlaced } } : {}),
    };
    const missed: Garment[] = [];
    const looks = heroRow(d, c, { ...opts, led, pass, missed, ...(first ? { first } : {}) });
    return { looks, counts: c, led, pass, missed };
  };
  /* Owed pieces a draw shows, by look-alike group: four pairs of one sneaker are one turn. */
  const byId = new Map([...d.tops, ...d.bottoms, ...d.shoes, ...d.layers].map((g) => [g.id, g]));
  const keyOf = (g: Garment) => (opts.twins ? opts.twins.key(g) : g.id);
  const shownKeys = new Set(rotation.shown.map((id) => (byId.get(id) ? keyOf(byId.get(id)!) : id)));
  const owedShown = (looks: Garment[][]) => new Set(looks.flat().filter((g) => !shownKeys.has(keyOf(g))).map(keyOf)).size;
  let best = attempt();
  const tried = new Set<string>();
  /* Blocked, not unpairable: the piece dresses alone on the page as it stood before the row. */
  const dressesAlone = (g: Garment) =>
    heroRow({ ...d, theme: (p) => p.id === g.id }, new Map(counts), {
      ...opts,
      max: 1,
      led: opts.led ? new Set(opts.led) : undefined,
      pass: { ...opts.pass!, layerTally: { ...opts.pass!.layerTally }, ...(opts.pass!.tailorPlaced ? { tailorPlaced: { ...opts.pass!.tailorPlaced } } : {}) },
      pairable: undefined,
      waived: undefined,
      missed: undefined,
    }).length > 0;
  let probes = 0;
  let swapped = false;
  for (let round = 0; round < COVER_RETRIES && probes < COVER_PROBES; ) {
    const miss = best.missed.find((g) => !tried.has(g.id) && !best.looks.some((look) => look.some((p) => p.id === g.id)));
    if (!miss) break;
    tried.add(miss.id);
    probes += 1;
    if (!dressesAlone(miss)) continue;
    round += 1;
    const again = attempt(miss.id);
    /* More owed pieces wins; at the same count the longer-owed piece (tried first) takes the turn, once per row. */
    const gain = owedShown(again.looks) - owedShown(best.looks);
    if (again.looks.length >= best.looks.length && (gain > 0 || (gain === 0 && !swapped))) {
      swapped = true;
      best = { ...again, missed: [...again.missed, ...best.missed] };
    }
  }
  counts.clear();
  for (const [k, v] of best.counts) counts.set(k, v);
  if (opts.led && best.led) {
    opts.led.clear();
    for (const k of best.led) opts.led.add(k);
  }
  Object.assign(opts.pass.layerTally, best.pass.layerTally);
  if (opts.pass.tailorPlaced && best.pass.tailorPlaced) Object.assign(opts.pass.tailorPlaced, best.pass.tailorPlaced);
  return best.looks;
}

/** Owed pieces a row redraws for, at most, and blocked-or-unpairable probes. */
const COVER_RETRIES = 6;
const COVER_PROBES = 12;

/** A later page of a cycle: something already shown is not on this screen yet. */
function cycleOwes(opts: RowOpts, counts: Map<string, number>): boolean {
  const rotation = opts.rotation;
  if (!rotation || !opts.pass) return false;
  return !rotation.shown.every((id) => counts.has(id));
}

/**
 * Partners an owed piece cannot replace. Before the row draws, each such piece is dressed
 * alone and then again without that look's partners. When the second dress fails, those
 * partners are held for it: every other hero ranks them last.
 */
function scarcePartners(d: Dresser, counts: Map<string, number>, opts: RowOpts): { hold: Map<string, Set<string>>; urgent: Set<string> } {
  const out = new Map<string, Set<string>>();
  const urgent = new Set<string>();
  const rotation = opts.rotation;
  if (!rotation) return { hold: out, urgent };
  const twins = opts.twins;
  const keyOf = (g: Garment) => (twins ? twins.key(g) : g.id);
  const byId = new Map([...d.tops, ...d.bottoms, ...d.shoes, ...d.layers].map((g) => [g.id, g]));
  const shownKeys = new Set(rotation.shown.map((id) => (byId.get(id) ? keyOf(byId.get(id)!) : id)));
  const rank = rotationRank(rotation);
  const season = opts.pass?.season;
  const heroes = [...d.tops, ...d.bottoms, ...d.shoes, ...d.layers].filter(
    (g) => !shownKeys.has(keyOf(g)) && !opts.skip?.has(g.id) && (!season || pieceInSeason(g, season)),
  );
  heroes.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  let probes = 0;
  const soloPass = (): DressPass | undefined =>
    opts.pass
      ? { ...opts.pass, layerTally: { ...opts.pass.layerTally }, ...(opts.pass.tailorPlaced ? { tailorPlaced: { ...opts.pass.tailorPlaced } } : {}) }
      : undefined;
  for (const g of heroes) {
    if (probes >= 24) break;
    const ownerKey = keyOf(g);
    if (seen.has(ownerKey)) continue;
    seen.add(ownerKey);
    probes += 1;
    const soloOpts: RowOpts = {
      ...opts,
      max: 1,
      hold: undefined,
      urgent: undefined,
      pairable: undefined,
      waived: undefined,
      missed: undefined,
      led: opts.led ? new Set(opts.led) : undefined,
      pass: soloPass(),
    };
    const solo = heroRow({ ...d, theme: (p) => p.id === g.id }, new Map(counts), soloOpts);
    const look = solo[0];
    if (!look) continue;
    const pieceIsOuter = isOuterPiece(g) || g.category === "outerwear";
    if (pieceIsOuter) for (const t of twins ? twins.of(g) : [g]) urgent.add(t.id);
    const partners = look.filter((p) => keyOf(p) !== ownerKey);
    if (!partners.length) continue;
    const ban = new Set(partners.map(keyOf));
    const strip = (list: Garment[]) => list.filter((p) => keyOf(p) === ownerKey || !ban.has(keyOf(p)));
    const alt = heroRow(
      {
        ...d,
        tops: strip(d.tops),
        bottoms: strip(d.bottoms),
        shoes: strip(d.shoes),
        layers: strip(d.layers),
        theme: (p) => p.id === g.id,
      },
      new Map(counts),
      soloOpts,
    );
    if (alt.length) continue;
    for (const t of twins ? twins.of(g) : [g]) urgent.add(t.id);
    const owners = new Set((twins ? twins.of(g) : [g]).map((t) => t.id));
    for (const p of partners) {
      const key = keyOf(p);
      const have = out.get(key);
      if (have) for (const id of owners) have.add(id);
      else out.set(key, new Set(owners));
    }
  }
  return { hold: out, urgent };
}

/** The chapters whose fall page owes the signature shape. */
const SHAPE_CHAPTERS = new Set(["weekday", "weekend", "modern"]);

/** A collarless fine knit: no shirt collar and no collared sweater. */
const isCollarlessKnit = (g: Garment) =>
  slotOf(g) === "top" && isFineKnit(g) && !isCollaredShirt(g) && !/\bcollar/i.test(`${g.name ?? ""} ${g.subtype ?? ""}`);
const isLoafer = (g: Garment) => /\bloafer/i.test(`${g.name ?? ""} ${g.subtype ?? ""}`);
const isPatternedJacket = (g: Garment) => {
  const blob = `${g.name ?? ""} ${g.subtype ?? ""} ${g.material ?? ""}`;
  return (isOuterPiece(g) || g.category === "outerwear") && !/\bblazer\b|\bsport\s*coat\b/i.test(blob) && /plaid|check|herringbone|tweed/i.test(blob);
};

/**
 * The signature fall shape, by attributes only: a collarless fine knit, clean pleated wool
 * trousers, a suede loafer and a patterned casual jacket (not a blazer).
 */
export function isFallShape(look: readonly Garment[]): boolean {
  return (
    look.some(isCollarlessKnit) &&
    look.some(isCleanPleatedWool) &&
    look.some((g) => suedeShoe(g) && isLoafer(g)) &&
    look.some(isPatternedJacket)
  );
}

/**
 * Seats the signature shape as the week row's first card when the page owes it: a fall
 * Weekday, Weekend or Modern page whose cycle has not shown it yet (no rotation: every page).
 * Each collarless fine knit is tried, least-recently-shown first (else in the row's draw
 * order), with the shape boost on its partners; the first that dresses into the full shape
 * is kept and charged to the page. The rules still accept or refuse every card; when none
 * passes nothing is seated and the row draws as before.
 */
function seatShape(
  d: Dresser,
  counts: Map<string, number>,
  opts: RowOpts,
  at: { occasion: string; season: Season; cap: number },
): Garment[] | null {
  if (at.season !== "fall" || at.cap < 1 || !opts.pass || !SHAPE_CHAPTERS.has(at.occasion)) return null;
  const rotation = opts.rotation;
  if (rotation) {
    const byId = new Map([...d.tops, ...d.bottoms, ...d.shoes, ...d.layers].map((g) => [g.id, g]));
    const shown = rotation.looks.some((key) => isFallShape(key.split("|").map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g))));
    if (shown) return null;
  }
  const rank = rotation ? rotationRank(rotation) : null;
  const rng = rngFromSalt(((opts.stream ?? opts.salt) ^ 0x5ea7) >>> 0);
  const knits = d.tops
    .filter((g) => !opts.skip?.has(g.id) && isCollarlessKnit(g))
    .map((g) => ({ g, key: (rank ? -rank(g.id) : 0) + drawKey(1, rng) / 2 }))
    .sort((a, b) => b.key - a.key || a.g.id.localeCompare(b.g.id))
    .map((x) => x.g);
  for (const knit of knits.slice(0, SEAT_TRIES)) {
    const c = new Map(counts);
    const led = opts.led ? new Set(opts.led) : undefined;
    const pass: DressPass = {
      ...opts.pass,
      shapeSeat: true,
      layerTally: { ...opts.pass.layerTally },
      ...(opts.pass.tailorPlaced ? { tailorPlaced: { ...opts.pass.tailorPlaced } } : {}),
    };
    const [look] = heroRow({ ...d, tops: [knit], theme: (g, slot) => slot === "top" && g.id === knit.id }, c, {
      ...opts,
      max: 1,
      led,
      pass,
      stream: ((opts.stream ?? opts.salt) ^ 0x5ea7) >>> 0,
      pairable: undefined,
    });
    if (!look || !isFallShape(look)) continue;
    counts.clear();
    for (const [k, v] of c) counts.set(k, v);
    if (opts.led && led) for (const k of led) opts.led.add(k);
    Object.assign(opts.pass.layerTally, pass.layerTally);
    if (opts.pass.tailorPlaced && pass.tailorPlaced) Object.assign(opts.pass.tailorPlaced, pass.tailorPlaced);
    return look;
  }
  return null;
}

/** Fine knits the seat tries, at most. */
const SEAT_TRIES = 6;

/**
 * Brown suede jackets past SUEDE_SHARE of the page's jackets (the cards counted so far, this row
 * included): the latest such card takes the next-least-recently-shown jacket that is not brown
 * suede, not in the row (twins included), under the page cap and legal with the card's core.
 * Stops when the share is met or no other jacket fits. Counts are kept current.
 */
function spreadJackets(
  looks: Garment[][],
  d: Dresser,
  counts: Map<string, number>,
  byId: ReadonlyMap<string, Garment>,
  rotation: Rotation | undefined,
  twins: Twins,
  /** The page's lead keys: when the jacket leads the card (leadOf), the one swapped in must not lead another. */
  led?: Set<string>,
  leadOf: (pieces: readonly Garment[]) => Garment | null = leadPiece,
  /** Looks this Re-dress has already shown. A swap that rebuilds one is refused. */
  shown?: Set<string> | null,
): void {
  let total = 0;
  let suede = 0;
  for (const [id, n] of counts) {
    const g = byId.get(id);
    if (!g || !isOuterPiece(g)) continue;
    total += n;
    if (isBrownSuedeOuter(g)) suede += n;
  }
  const rank = rotation ? twinRank(rotationRank(rotation), twins, byId.size) : null;
  const rowUsed = new Set(looks.flat().map((g) => twins.key(g)));
  for (let i = looks.length - 1; i >= 0 && suede > total * SUEDE_SHARE; i -= 1) {
    const look = looks[i]!;
    const old = look.find(isOuterPiece);
    if (!old || !isBrownSuedeOuter(old)) continue;
    const core = look.filter((g) => g.id !== old.id);
    const options = d.layers
      .filter(
        (g) =>
          isOuterPiece(g) &&
          !isBrownSuedeOuter(g) &&
          !rowUsed.has(twins.key(g)) &&
          !led?.has(twins.key(g)) &&
          twinCount(counts, twins, g) < SCREEN_CAP,
      )
      .sort((a, b) => (rank ? rank(a) - rank(b) : 0) || a.id.localeCompare(b.id));
    const next = options.find((g) => {
      const swapped = [...core, g];
      if (repeatsShown(shown, swapped) || !d.finalOk(swapped)) return false;
      /* The swap must not hand the card a lead that leads another card (no-op where the top leads). */
      const lead = leadOf(swapped);
      return !lead || lead.id === leadOf(look)?.id || !led?.has(twins.key(lead));
    });
    if (!next) continue;
    const was = leadOf(look);
    looks[i] = [...core, next];
    rowUsed.delete(twins.key(old));
    rowUsed.add(twins.key(next));
    const now = leadOf(looks[i]!);
    if (led && was && now && was.id !== now.id) {
      led.delete(twins.key(was));
      led.add(twins.key(now));
    }
    counts.set(old.id, Math.max(0, (counts.get(old.id) ?? 1) - 1));
    counts.set(next.id, (counts.get(next.id) ?? 0) + 1);
    suede -= 1;
  }
}

/**
 * Sneaker cards past 40% of the page take the next legal boot, then a leather loafer.
 * On a wet day a suede shoe is swapped the same way. Stops when the share is met or
 * nothing legal is left. Counts and leads stay current.
 */
function spreadShoes(
  rows: Garment[][][],
  d: Dresser,
  counts: Map<string, number>,
  twins: Twins,
  led: Set<string>,
  leadOf: (pieces: readonly Garment[]) => Garment | null,
  prior: { cards: number; sneakers: number },
  wet: boolean,
  waived?: Map<string, string[]>,
  /** Which rows may lose a card that cannot be swapped. Themed rows stay whole. */
  dropRow: (index: number) => boolean = () => true,
  /** Looks this Re-dress has already shown. A swap that rebuilds one is refused. */
  shown?: Set<string> | null,
): void {
  const byId = (a: Garment, b: Garment) => a.id.localeCompare(b.id);
  const boots = d.shoes.filter((g) => bootPiece(g)).sort(byId);
  const loafers = d.shoes.filter((g) => leatherLoafer(g)).sort(byId);
  const rest = d.shoes
    .filter((g) => !sneakerPiece(g) && !bootPiece(g) && !leatherLoafer(g))
    .sort(byId);
  const options = [...boots, ...loafers, ...rest].filter((g) => !(wet && suedeShoe(g)));
  let sneakers = prior.sneakers;
  let total = prior.cards;
  const flat: { row: number; i: number }[] = [];
  rows.forEach((looks, row) => {
    looks.forEach((look, i) => {
      total += 1;
      if (look.some(sneakerPiece)) sneakers += 1;
      flat.push({ row, i });
    });
  });
  if (total === 0) return;
  const over = () => sneakers / total > 0.4;
  const suedeLeft = () => wet && rows.some((looks) => looks.some((look) => look.some(suedeShoe)));
  if (!over() && !suedeLeft()) return;
  for (let n = flat.length - 1; n >= 0 && (over() || suedeLeft()); n -= 1) {
    const spot = flat[n]!;
    const looks = rows[spot.row]!;
    const look = looks[spot.i]!;
    const sneaker = look.find(sneakerPiece);
    const suede = wet ? look.find(suedeShoe) : undefined;
    const old = over() && sneaker ? sneaker : suede;
    if (!old) continue;
    const rowUsed = new Set(looks.flat().map((g) => twins.key(g)));
    rowUsed.delete(twins.key(old));
    const core = look.filter((g) => g.id !== old.id);
    const baseRelax = waived?.get(lookKey(look)) ?? [];
    const fits = (g: Garment, wider: readonly string[]): boolean => {
      if (rowUsed.has(twins.key(g)) || twinCount(counts, twins, g) >= SCREEN_CAP) return false;
      const swapped = [...core, g];
      if (repeatsShown(shown, swapped) || !d.finalOk(swapped, wider)) return false;
      const lead = leadOf(swapped);
      const was = leadOf(look);
      return !lead || lead.id === was?.id || !led.has(twins.key(lead));
    };
    /* A suede shoe that fails the card's own tier can still take a leather shoe under the next
       tier of the ladder. The card stays. */
    let relax = baseRelax;
    let next = options.find((g) => fits(g, baseRelax));
    if (!next && wet && suede) {
      for (const tier of relaxTiers()) {
        const wider = [...new Set([...baseRelax, ...tier])];
        const hit = options.find((g) => fits(g, wider));
        if (!hit) continue;
        next = hit;
        relax = wider;
        break;
      }
    }
    /* Every loafer and boot is already on two cards. A leather sneaker still under the cap
       keeps the card, and only when the page stays at or under 40% sneakers. */
    if (!next && wet && suede && (sneakers + (sneakerPiece(old) ? 0 : 1)) / total <= 0.4) {
      const leatherSneakers = d.shoes.filter(
        (g) => sneakerPiece(g) && !suedeShoe(g) && /leather/i.test(`${g.material ?? ""} ${g.name ?? ""}`),
      );
      const hit = leatherSneakers.find((g) => fits(g, baseRelax));
      if (hit) next = hit;
      else {
        for (const tier of relaxTiers()) {
          const wider = [...new Set([...baseRelax, ...tier])];
          const found = leatherSneakers.find((g) => fits(g, wider));
          if (!found) continue;
          next = found;
          relax = wider;
          break;
        }
      }
    }
    if (!next) continue;
    const was = leadOf(look);
    const swapped = [...core, next];
    looks[spot.i] = swapped;
    if (waived && (relax.length || baseRelax.length)) waived.set(lookKey(swapped), relax);
    if (sneakerPiece(old) && !sneakerPiece(next)) sneakers -= 1;
    else if (!sneakerPiece(old) && sneakerPiece(next)) sneakers += 1;
    counts.set(old.id, Math.max(0, (counts.get(old.id) ?? 1) - 1));
    counts.set(next.id, (counts.get(next.id) ?? 0) + 1);
    const now = leadOf(swapped);
    if (was && now && was.id !== now.id) {
      led.delete(twins.key(was));
      led.add(twins.key(now));
    }
  }
  const drop = (want: (look: Garment[]) => boolean, whileOver: () => boolean) => {
    for (let r = rows.length - 1; r >= 0 && whileOver(); r -= 1) {
      if (!dropRow(r)) continue;
      const looks = rows[r]!;
      for (let i = looks.length - 1; i >= 0 && whileOver() && looks.length > 1; i -= 1) {
        const look = looks[i]!;
        if (!want(look)) continue;
        looks.splice(i, 1);
        for (const g of look) counts.set(g.id, Math.max(0, (counts.get(g.id) ?? 1) - 1));
        if (look.some(sneakerPiece)) sneakers -= 1;
        total -= 1;
      }
    }
  };
  /* A sneaker card that nothing legal can replace is left off, so the page stays at or under 40%. */
  drop((look) => look.some(sneakerPiece), over);
  if (wet) drop((look) => look.some(suedeShoe), () => rows.some((looks) => looks.some((look) => look.some(suedeShoe))));
}

/** Shoes a refill may use after a drop: no sneaker, and no suede on a wet day. */
function refillShoes(shoes: readonly Garment[], wet: boolean): Garment[] {
  return shoes.filter((g) => !sneakerPiece(g) && !(wet && suedeShoe(g)));
}

/** The dresser's list for the slot `piece` is worn in. */
function slotPool(d: Dresser, piece: Garment): Garment[] {
  if (isOuterPiece(piece)) return d.layers;
  const slot = slotOf(piece);
  if (slot === "bottom") return d.bottoms;
  if (slot === "footwear") return d.shoes;
  return d.tops;
}

/**
 * A wet page can seat one twin on a third card when a strict jacket is chosen past the cap.
 * Swap that piece for another in the same slot that is still under the cap. The card stays.
 * Dry pages are not walked: a dry third copy is left as the row built it.
 */
function swapOverCap(
  rows: Garment[][][],
  d: Dresser,
  counts: Map<string, number>,
  twins: Twins,
  led: Set<string>,
  leadOf: (pieces: readonly Garment[]) => Garment | null,
  onScreen: readonly string[],
  byId: Map<string, Garment>,
  waived?: Map<string, string[]>,
): void {
  const screen = new Map<string, number>();
  const add = (key: string) => screen.set(key, (screen.get(key) ?? 0) + 1);
  for (const id of onScreen) {
    const g = byId.get(id);
    if (g) add(twins.key(g));
  }
  const tiers = relaxTiers();
  const laterHas = (key: string, rowIndex: number, cardIndex: number): boolean => {
    for (let r = rowIndex; r < rows.length; r += 1) {
      const start = r === rowIndex ? cardIndex + 1 : 0;
      for (let j = start; j < rows[r]!.length; j += 1) {
        if (rows[r]![j]!.some((g) => twins.key(g) === key)) return true;
      }
    }
    return false;
  };
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r]!;
    for (let i = 0; i < row.length; i += 1) {
      let look = row[i]!;
      for (let guard = 0; guard < 4; guard += 1) {
        const keys = [...new Set(look.map((g) => twins.key(g)))];
        /* A piece with one seat left, which a later card also wears, gives that seat up when
           another piece can sit here. The later card keeps it, and neither card is dropped. */
        const hot = new Set(
          keys.filter((key) => {
            const seen = screen.get(key) ?? 0;
            return seen >= SCREEN_CAP || (seen === SCREEN_CAP - 1 && laterHas(key, r, i));
          }),
        );
        if (!hot.size) break;
        const piece = look.find((g) => hot.has(twins.key(g)));
        if (!piece) break;
        const baseRelax = waived?.get(lookKey(look)) ?? [];
        const rowUsed = new Set(row.flat().map((g) => twins.key(g)));
        rowUsed.delete(twins.key(piece));
        const candidates = slotPool(d, piece)
          .filter((g) => g.id !== piece.id && !rowUsed.has(twins.key(g)) && (screen.get(twins.key(g)) ?? 0) < SCREEN_CAP && !suedeShoe(g))
          .sort((a, b) => a.id.localeCompare(b.id));
        const core = look.filter((g) => g.id !== piece.id);
        const wasLead = leadOf(look);
        let swapped: Garment[] | undefined;
        let relax: string[] = [...baseRelax];
        const take = (wider: readonly string[]): boolean => {
          for (const g of candidates) {
            const next = [...core, g];
            if (!d.finalOk(next, wider)) continue;
            const lead = leadOf(next);
            if (lead && lead.id !== wasLead?.id && led.has(twins.key(lead))) continue;
            swapped = next;
            relax = [...wider];
            return true;
          }
          return false;
        };
        if (!take(baseRelax)) {
          for (const tier of tiers) {
            if (take([...new Set([...baseRelax, ...tier])])) break;
          }
        }
        /* The only legal replacement already leads another card. Move that card onto a
           different jacket, then this card can take the freed one. Both cards stay. */
        if (!swapped) {
          const wider = [...new Set([...baseRelax, ...tiers.at(-1)!])];
          const blocked = candidates.filter((g) => {
            if (!d.finalOk([...core, g], wider)) return false;
            const lead = leadOf([...core, g]);
            return Boolean(lead && lead.id !== wasLead?.id && led.has(twins.key(lead)));
          });
          for (const candidate of blocked) {
            let freed = false;
            for (const other of rows) {
              if (freed) break;
              for (let j = 0; j < other.length; j += 1) {
                const card = other[j]!;
                if (card === look) continue;
                const lead = leadOf(card);
                if (!lead || twins.key(lead) !== twins.key(candidate)) continue;
                const jacket = card.find((g) => isOuterPiece(g)) ?? lead;
                const otherCore = card.filter((g) => g.id !== jacket.id);
                const otherUsed = new Set(other.flat().map((g) => twins.key(g)));
                otherUsed.delete(twins.key(jacket));
                const otherRelax = waived?.get(lookKey(card)) ?? [];
                const alt = d.layers
                  .filter((g) => g.id !== jacket.id && g.id !== candidate.id && !otherUsed.has(twins.key(g)) && (screen.get(twins.key(g)) ?? 0) < SCREEN_CAP && !suedeShoe(g))
                  .sort((a, b) => a.id.localeCompare(b.id))
                  .find((g) => {
                    const next = [...otherCore, g];
                    if (!d.finalOk(next, otherRelax) && !d.finalOk(next, wider)) return false;
                    const newLead = leadOf(next);
                    return !newLead || !led.has(twins.key(newLead)) || twins.key(newLead) === twins.key(jacket);
                  });
                if (!alt) continue;
                const next = [...otherCore, alt];
                other[j] = next;
                if (waived && otherRelax.length) waived.set(lookKey(next), otherRelax);
                counts.set(jacket.id, Math.max(0, (counts.get(jacket.id) ?? 1) - 1));
                counts.set(alt.id, (counts.get(alt.id) ?? 0) + 1);
                screen.set(twins.key(jacket), Math.max(0, (screen.get(twins.key(jacket)) ?? 1) - 1));
                add(twins.key(alt));
                led.delete(twins.key(lead));
                const newLead = leadOf(next);
                if (newLead) led.add(twins.key(newLead));
                freed = true;
                break;
              }
            }
            if (freed && take(wider)) break;
          }
        }
        if (!swapped) break;
        row[i] = swapped;
        look = swapped;
        if (waived && (relax.length || baseRelax.length)) waived.set(lookKey(swapped), relax);
        counts.set(piece.id, Math.max(0, (counts.get(piece.id) ?? 1) - 1));
        const nowPiece = swapped.find((g) => !core.some((c) => c.id === g.id));
        if (nowPiece) counts.set(nowPiece.id, (counts.get(nowPiece.id) ?? 0) + 1);
        if (wasLead) led.delete(twins.key(wasLead));
        const nowLead = leadOf(swapped);
        if (nowLead) led.add(twins.key(nowLead));
      }
      for (const g of look) add(twins.key(g));
    }
  }
}

/**
 * A toggle or denim jacket over pleats is seated only when no strict jacket fits this core.
 * A strict jacket already on another card still fits. The other pieces stay.
 */
export function preferStrictJackets(
  looks: Garment[][],
  live: readonly Garment[],
  pool: readonly Garment[],
  occasion: Occasion,
  season: Season,
  weatherF: number | undefined,
  conditions: JacketGateConditions | undefined,
  book?: {
    counts?: Map<string, number>;
    led?: Set<string>;
    twins?: Twins;
    leadOf?: (pieces: readonly Garment[]) => Garment | null;
    waived?: Map<string, string[]>;
    /** When the caller counts the finished looks itself, only read the cap. */
    track?: boolean;
    /** Looks this Re-dress has already shown. A swap that rebuilds one is refused. */
    shown?: Set<string> | null;
  },
): void {
  const ctx: JacketContext = {
    occasion,
    season,
    ...(weatherF !== undefined ? { weatherF, measured: true } : {}),
    ...(conditions?.highF !== undefined ? { highF: conditions.highF } : {}),
    ...(conditions?.wet !== undefined ? { wet: conditions.wet } : {}),
    ...(conditions?.windy !== undefined ? { windy: conditions.windy } : {}),
  };
  const byId = new Map(live.map((g) => [g.id, g]));
  const keyOf = (g: Garment) => (book?.twins ? book.twins.key(g) : g.id);
  const leadOf = book?.leadOf ?? leadPiece;
  /* A top (or any non-jacket) already in the row cannot come back as the jacket. A jacket may. */
  const wornUnder = (candidate: Garment, jacketId: string): boolean => {
    const key = keyOf(candidate);
    for (const row of looks) {
      const hit = row.filter((g) => keyOf(g) === key);
      if (!hit.length) continue;
      const outer = selectedOuter(row).jacket;
      if (hit.every((g) => g.id === outer?.id || g.id === jacketId)) continue;
      return true;
    }
    return false;
  };
  for (let i = 0; i < looks.length; i += 1) {
    const look = looks[i]!;
    if (!lastResortNote(look)) continue;
    const jacket = selectedOuter(look).jacket;
    if (!jacket) continue;
    const core = look.filter((g) => g.id !== jacket.id);
    const legalCtx = {
      occasion,
      season,
      pool: [...pool],
      ...(weatherF !== undefined ? { weatherF } : {}),
      ...(conditions ? { conditions } : {}),
    };
    const beforeSoft = new Set(ruleHits(look, legalCtx).soft);
    const choices = jacketChoices(core, pool, ctx).filter((row) => row.tier === "strict");
    const rank = (id: string) => {
      const count = book?.counts?.get(id) ?? 0;
      const garment = byId.get(id);
      const leads = garment && book?.led && book.twins ? book.led.has(book.twins.key(garment)) : false;
      return (leads ? 100 : 0) + count;
    };
    choices.sort((a, b) => rank(a.id) - rank(b.id) || (a.id < b.id ? -1 : 1));
    let next: Garment | undefined;
    let replaced: Garment[] | undefined;
    const accept = (candidate: Garment, busy: boolean) => {
      if (candidate.id === jacket.id || wornUnder(candidate, jacket.id)) return false;
      /* A full cap ranks this jacket later. It does not take the jacket off the list. */
      const leads = book?.led && book.twins ? book.led.has(book.twins.key(candidate)) : false;
      if (!busy && leads) return false;
      const pieces = [...core, candidate];
      if (repeatsShown(book?.shown, pieces)) return false;
      if (!lookFitsSeason(pieces, season as Season)) return false;
      if (!isLegal(pieces, legalCtx)) return false;
      const hits = ruleHits(pieces, legalCtx);
      if (hits.hard.length || hits.soft.some((id) => !beforeSoft.has(id))) return false;
      next = candidate;
      replaced = pieces;
      return true;
    };
    for (const choice of choices) {
      const candidate = byId.get(choice.id);
      if (candidate && accept(candidate, false)) break;
    }
    if (!next) {
      for (const choice of choices) {
        const candidate = byId.get(choice.id);
        if (candidate && accept(candidate, true)) break;
      }
    }
    if (!next || !replaced) continue;
    const was = book?.led && book.twins ? leadOf(look) : null;
    looks[i] = replaced;
    if (book?.waived) {
      const prev = book.waived.get(lookKey(look));
      if (prev) book.waived.set(lookKey(replaced), prev);
    }
    if (book?.counts && book.track !== false) {
      book.counts.set(jacket.id, Math.max(0, (book.counts.get(jacket.id) ?? 1) - 1));
      book.counts.set(next.id, (book.counts.get(next.id) ?? 0) + 1);
    }
    if (book?.led && book.twins) {
      if (was) book.led.delete(book.twins.key(was));
      const now = leadOf(replaced);
      if (now) book.led.add(book.twins.key(now));
    }
  }
}

function cellDresser(
  cell: Cell,
  live: Garment[],
  occasion: Occasion,
  season: Season,
  weatherF: number | undefined,
  color: string | null,
  pool: Garment[],
  conditions?: JacketGateConditions,
  experiment?: boolean,
): Dresser {
  const needJacket = jacketNeed(occasion, season, weatherF, conditions);
  const skipLayer = isStyleFamily(occasion) ? undefined : hopelessWinterOuter(season, weatherF, conditions);
  /* A family page in warm weather uses the same jacket gate as a weekday: no outer. */
  const warmFamily = isStyleFamily(occasion) && !needJacket;
  /* A jacket theme: only a jacket may be the layer, and no card goes without one. */
  const jacket = cellKit.jacketTheme(cell);
  const owed = cellKit.layerOwed(cell);
  const colorOk = (pieces: Garment[]) => !color || detectorColor(pieces, color, cell.key).passed;
  return {
    tops: live.filter((g) => cellKit.slotRole(g, cell) === "top"),
    bottoms: live.filter((g) => slotOf(g) === "bottom" && cellKit.grade(cell, g, "bottom") !== "no"),
    shoes: live.filter((g) => slotOf(g) === "footwear" && cellKit.grade(cell, g, "shoe") !== "no"),
    layers: warmFamily ? [] : live.filter((g) => cellKit.layerRole(g, cell) && (!jacket || isOuterPiece(g))),
    coreOk: (core) => cellKit.seasonFits(core, season) && cellKit.passesCheap(cell, core, occasion, season, pool, owed, true, undefined, experiment),
    finalOk: (pieces, relax) =>
      cellKit.seasonFits(pieces, season) &&
      cellKit.passesCheap(cell, pieces, occasion, season, pool, 0, true, undefined, experiment) &&
      colorOk(pieces) &&
      cellKit.legalOk(pieces, occasion, season, weatherF, relax, conditions, experiment),
    tierOf: (pieces) =>
      cellKit.seasonFits(pieces, season) && cellKit.passesCheap(cell, pieces, occasion, season, pool, 0, true, undefined, experiment) && colorOk(pieces)
        ? cellKit.ruleTier(pieces, occasion, season, weatherF, conditions, experiment)
        : -1,
    bareOk: () => warmFamily || (!needJacket && !jacket),
    theme: (g, slot) => isTheme(cell, g, slot),
    ...(skipLayer ? { skipLayer } : {}),
  };
}

/** The forgotten row has no cell: the shared hard rules, the occasion and season gates, then isLegal. */
const PLAIN_CELL = { key: "", tuck: "", ban: [], fails: [] } as unknown as Cell;

/**
 * Outers this search cannot pass on a winter jacket season. The core has no mid, so a light
 * counting outer fails JKT-COV-2, and so does any non-heavy outer whose warmth plus the top
 * is under 6. The caller still draws their keys and still charges the try.
 */
function hopelessWinterOuter(
  season: string,
  weatherF: number | undefined,
  conditions?: JacketGateConditions,
): ((layer: Garment, core: readonly Garment[]) => boolean) | undefined {
  const high = typeof conditions?.highF === "number" && Number.isFinite(conditions.highF) ? conditions.highF : weatherF;
  if (jacketSeason(season, high) !== "winter") return undefined;
  return (layer, core) => {
    if (!countsAsOuter(layer)) return false;
    const weight = jacketInfo(layer).weight;
    if (weight === "heavy") return false;
    if (weight === "light") return true;
    const top = core.find((g) => isTopPiece(g));
    return (top?.warmth ?? 0) + (layer.warmth ?? 0) < 6;
  };
}

/**
 * A bare collared shirt under a blazer in the cold fails warmth. Preppy and Tailored
 * drop that card rather than show it.
 */
function coldBlazerFail(pieces: readonly Garment[], occasion: string, season: string, weatherF: number | undefined): boolean {
  if (occasion !== "preppy" && occasion !== "tailored") return false;
  const cold = typeof weatherF === "number" ? weatherF <= 38 : season === "winter";
  if (!cold) return false;
  const failed = passesRules(pieces as Garment[], {
    occasion,
    season,
    ...(typeof weatherF === "number" ? { weatherF } : {}),
  }).failed;
  if (!failed.some((id) => id === "WARMTH-FIT" || id === "XC-SEA-2" || id === "JKT-COV-2")) return false;
  const tops = pieces.filter((g) => slotOf(g) === "top" || slotOf(g) === "dress");
  const blazer = pieces.some((g) => /\bblazers?\b|\bsport\s*coats?\b/i.test(`${g.name} ${g.subtype ?? ""}`));
  const knit = tops.some((g) => /\bknit\b|\bsweater\b/i.test(`${g.name} ${g.subtype ?? ""} ${g.material ?? ""}`));
  return blazer && tops.length >= 1 && !knit;
}

/**
 * Modern, when the hero is a collarless fine knit, clean pleated wool, or a suede loafer:
 * try that core first, and a patterned casual jacket ahead of a plain one. A blazer is not
 * this jacket. The boost is a sort key only. The rules still accept or refuse the look.
 */
function modernShapeBoost(hero: Garment, heroSlot: SlotName, partner: Garment, occasion: string | undefined): number {
  if (occasion !== "modern") return 0;
  const collarlessKnit = isFineKnit(hero) && !isCollaredShirt(hero);
  const wool = isCleanPleatedWool(hero);
  const suedeLoafer = suedeShoe(hero) && /\bloafer/i.test(`${hero.name ?? ""} ${hero.subtype ?? ""}`);
  const heroLeads = (heroSlot === "top" && collarlessKnit) || (heroSlot === "bottom" && wool) || (heroSlot === "shoe" && suedeLoafer);
  if (!heroLeads) return 0;
  if (isCleanPleatedWool(partner)) return 1_000_000;
  if (suedeShoe(partner) && /\bloafer/i.test(`${partner.name ?? ""} ${partner.subtype ?? ""}`)) return 1_000_000;
  const jacket = `${partner.name ?? ""} ${partner.subtype ?? ""} ${partner.material ?? ""}`;
  if (/\bblazer\b|\bsport\s*coat\b/i.test(jacket)) return 0;
  if (/plaid|check|herringbone|tweed/i.test(jacket)) return 1_000_000;
  return 0;
}

/** A stored themed look still wears the pieces the theme names. */
function hitsTheme(cell: Cell, look: readonly Garment[]): boolean {
  if (!cell.anchors) return true;
  const top = look.find((g) => slotOf(g) === "top" || slotOf(g) === "dress");
  const bottom = look.find((g) => slotOf(g) === "bottom");
  const shoe = look.find((g) => slotOf(g) === "footwear");
  if (!top || !bottom || !shoe) return false;
  const layer = look.find((g) => isOuterPiece(g) || g.category === "outerwear");
  return cellKit.anchorHits(cell, { top, bottom, shoe, ...(layer ? { layer } : {}) }) >= cell.anchors.min;
}

/** A zip knit, half-zip, fleece, hoodie, or sweatshirt worn as the jacket, not as the only top. */
function warmJacketLayer(g: Garment, look: readonly Garment[]): boolean {
  const blob = `${g.subtype ?? ""} ${g.name ?? ""} ${g.material ?? ""}`;
  const layer = isZipLayer(g) || isHoodie(g) || isSweatshirt(g) || /\bfleece\b|\bhalf-?zip\b/i.test(blob);
  if (!layer && !isOuterPiece(g) && g.category !== "outerwear") return false;
  if (isOuterPiece(g) || g.category === "outerwear" || slotOf(g) === "outerwear") return true;
  const otherTop = look.some((p) => p.id !== g.id && (slotOf(p) === "top" || slotOf(p) === "dress"));
  return layer && otherTop;
}

function ruleCtx(occasion: string, season: string, weatherF: number | undefined) {
  return { occasion, season, ...(typeof weatherF === "number" ? { weatherF } : {}) };
}

/**
 * A look the page cap would drop is re-dressed first: the piece past the cap is swapped for
 * another in its slot that is still under the cap. The look goes only when no swap holds.
 */
function keepUnderCap(
  looks: readonly Garment[][],
  d: Dresser,
  twins: Twins,
  seen: Map<string, number>,
  led: Set<string>,
  leadOf: (pieces: readonly Garment[]) => Garment | null,
  occasion: string,
  season: string,
  weatherF: number | undefined,
  conditions: JacketGateConditions | undefined,
): Garment[][] {
  const warm = isStyleFamily(occasion) && !jacketNeed(occasion, season, weatherF, conditions);
  const rules = ruleCtx(occasion, season, weatherF);
  const holds = (pieces: Garment[]) => d.finalOk(pieces) && !hardSeasonFail(pieces, rules);
  const out: Garment[][] = [];
  for (const original of looks) {
    let cur = original.slice();
    /* A warm page takes off a real outer and a knit that is wearing the jacket's place. */
    if (warm && cur.some((g) => warmJacketLayer(g, cur))) {
      const core = cur.filter((g) => !warmJacketLayer(g, cur));
      if (core.length >= 3 && holds(core)) cur = core;
      else continue;
    }
    if (coldBlazerFail(cur, occasion, season, weatherF)) continue;
    if (hardSeasonFail(cur, rules)) continue;
    let guard = 0;
    let stuck = false;
    while (guard < 4) {
      guard += 1;
      const piece = cur.find((g) => (seen.get(twins.key(g)) ?? 0) >= SCREEN_CAP);
      if (!piece) break;
      const rowUsed = new Set(cur.map((g) => twins.key(g)));
      rowUsed.delete(twins.key(piece));
      const alt = slotPool(d, piece).find(
        (g) =>
          g.id !== piece.id &&
          !rowUsed.has(twins.key(g)) &&
          (seen.get(twins.key(g)) ?? 0) < SCREEN_CAP &&
          holds(cur.map((x) => (x.id === piece.id ? g : x))),
      );
      if (!alt) {
        stuck = true;
        break;
      }
      cur = cur.map((x) => (x.id === piece.id ? alt : x));
    }
    if (stuck || cur.some((g) => (seen.get(twins.key(g)) ?? 0) >= SCREEN_CAP)) continue;
    if (colorClash(cur, rules)) {
      const jacket = cur.find((g) => isOuterPiece(g) || g.category === "outerwear");
      if (!jacket) continue;
      const alt = slotPool(d, jacket).find((g) => {
        if (g.id === jacket.id || (seen.get(twins.key(g)) ?? 0) >= SCREEN_CAP) return false;
        const next = cur.map((x) => (x.id === jacket.id ? g : x));
        return holds(next) && !colorClash(next, rules);
      });
      if (!alt) continue;
      cur = cur.map((x) => (x.id === jacket.id ? alt : x));
    }
    const was = leadOf(original);
    const lead = leadOf(cur);
    if (lead && (!was || twins.key(lead) !== twins.key(was)) && led.has(twins.key(lead))) continue;
    out.push(cur);
    for (const g of cur) seen.set(twins.key(g), (seen.get(twins.key(g)) ?? 0) + 1);
    if (was && lead && twins.key(was) !== twins.key(lead)) led.delete(twins.key(was));
    if (lead) led.add(twins.key(lead));
  }
  return out;
}

/** Jacket gate. With no conditions this is jacketRequired(occasion, season, weatherF). */
function jacketNeed(
  occasion: string,
  season: string,
  weatherF: number | undefined,
  conditions?: JacketGateConditions,
): boolean {
  const high = typeof conditions?.highF === "number" && Number.isFinite(conditions.highF) ? conditions.highF : undefined;
  const temp = high ?? weatherF;
  const cond =
    conditions && (conditions.wet !== undefined || conditions.windy !== undefined)
      ? { wet: conditions.wet, windy: conditions.windy }
      : undefined;
  return jacketRequired(occasion, season, temp, cond);
}

/** A jacket: classified outer, or filed as outerwear. Cardigans, fleeces and vests are not. */
export function isOuterPiece(g: Garment): boolean {
  return wearSlot(g) === "outer" || slotOf(g) === "outerwear";
}

function isTopPiece(g: Garment): boolean {
  if (isOuterPiece(g)) return false;
  const slot = slotOf(g);
  return slot === "top" || slot === "dress";
}

function forgottenDresser(
  live: Garment[],
  forgotten: ReadonlySet<string>,
  occasion: Occasion,
  season: Season,
  weatherF: number | undefined,
  color: string | null,
  pool: Garment[],
  conditions?: JacketGateConditions,
  experiment?: boolean,
): Dresser {
  const needJacket = jacketNeed(occasion, season, weatherF, conditions);
  const skipLayer = isStyleFamily(occasion) ? undefined : hopelessWinterOuter(season, weatherF, conditions);
  const warmFamily = isStyleFamily(occasion) && !needJacket;
  const colorOk = (pieces: Garment[]) => !color || lookHasColor(pieces, color);
  const cheap = (pieces: Garment[]) =>
    new Set(pieces.map((g) => g.id)).size === pieces.length &&
    !pieces.some((g) => cellKit.deleted.has(g.id)) &&
    !cellKit.globalFail(PLAIN_CELL, pieces) &&
    lookFitsOccasion(pieces, occasion, pool, undefined, { ...WIDE, ...(weatherF !== undefined ? { weatherF } : {}), ...(experiment ? { experiment: true as const } : {}) }) &&
    cellKit.seasonFits(pieces, season);
  /* Out-of-season pieces wait: they would fail every look and cost the row its budget. */
  const inSeason = (g: Garment) => pieceInSeason(g, season);
  return {
    tops: live.filter((g) => isTopPiece(g) && inSeason(g)),
    bottoms: live.filter((g) => slotOf(g) === "bottom" && inSeason(g)),
    shoes: live.filter((g) => slotOf(g) === "footwear" && inSeason(g)),
    layers: warmFamily ? [] : live.filter((g) => isOuterPiece(g) && inSeason(g)),
    coreOk: cheap,
    finalOk: (pieces, relax) => cheap(pieces) && colorOk(pieces) && cellKit.legalOk(pieces, occasion, season, weatherF, relax, conditions, experiment),
    tierOf: (pieces) => (cheap(pieces) && colorOk(pieces) ? cellKit.ruleTier(pieces, occasion, season, weatherF, conditions, experiment) : -1),
    bareOk: () => !needJacket,
    theme: (g) => forgotten.has(g.id),
    ...(skipLayer ? { skipLayer } : {}),
  };
}

function idsOf(look: Garment[]): string {
  return cellKit.idsOf(look);
}

/** The "Forgotten pieces" row: three or more cards whose heroes are forgotten, or nothing. */
function forgottenWay(
  garments: Garment[],
  live: Garment[],
  pool: Garment[],
  counts: Map<string, number>,
  ctx: {
    occasion: Occasion;
    season: Season;
    weatherF: number | undefined;
    conditions?: JacketGateConditions;
    color: string | null;
    salt: number;
    /** The row's draw seed (drawSeed). */
    stream?: number;
    today: string;
    fresh: (g: Garment, onScreen: number) => number;
    suggested?: ReadonlyMap<string, string>;
    rotation?: Rotation;
    stuck?: ReadonlySet<string>;
    /** Cards at most (the page's row budget); ROW_MAX unless the caller says. */
    max?: number;
    twins: Twins;
    /** The page's lead keys so far. Read only: the caller commits the row's leads with the row. */
    led?: ReadonlySet<string>;
    pass?: DressPass;
    partnerHold?: boolean;
    experiment?: boolean;
  },
): Way | null {
  const forgotten = forgottenIds(garments, { today: ctx.today, suggested: ctx.suggested });
  if (!live.some((g) => forgotten.has(g.id))) return null;
  const d = forgottenDresser(live, forgotten, ctx.occasion, ctx.season, ctx.weatherF, ctx.color, pool, ctx.conditions, ctx.experiment);
  const seen = new Set<string>();
  const scope = scopeKey(ctx.occasion, ctx.season, ctx.color, ctx.weatherF, live, ctx.conditions, ctx.experiment);
  const skip = new Set(ctx.stuck ?? []);
  for (const [id, hit] of PAIRABLE.get(scope) ?? []) if (hit.cheap) skip.add(id);
  /* The row dresses on its own counts and leads: only the cards it ships are charged to the page. */
  const local = new Map(counts);
  const led = new Set(ctx.led ?? []);
  const waived = new Map<string, string[]>();
  const rows = fillRow(
    { ...d, wide: true },
    local,
    {
      salt: ctx.salt,
      stream: ctx.stream,
      fresh: ctx.fresh,
      rotation: ctx.rotation,
      skip,
      pairable: pairChecker(scope, d),
      max: ctx.max,
      twins: ctx.twins,
      led,
      waived,
      pass: ctx.pass,
      ...(ctx.partnerHold === false ? { partnerHold: false } : {}),
    },
    ROW_MIN,
  )
    .filter((look) => look.some((g) => forgotten.has(g.id)))
    .filter((look) => !seen.has(idsOf(look)) && seen.add(idsOf(look)));
  if (rows.length < ROW_MIN) return null;
  const shipped = new Map(counts);
  for (const look of rows) for (const g of look) shipped.set(g.id, (shipped.get(g.id) ?? 0) + 1);
  const shippedLed = new Set(ctx.led ?? []);
  noteLeads(rows, ctx.twins, shippedLed);
  spreadJackets(rows, d, shipped, new Map(live.map((g) => [g.id, g])), ctx.rotation, ctx.twins, shippedLed, leadPiece, shownLooks(ctx.rotation));
  preferStrictJackets(rows, live, pool, ctx.occasion, ctx.season, ctx.weatherF, ctx.conditions, {
    counts: shipped,
    led: shippedLed,
    twins: ctx.twins,
    leadOf: leadPiece,
    waived,
    shown: shownLooks(ctx.rotation),
  });
  for (const [id, n] of shipped) counts.set(id, n);
  return {
    id: FORGOTTEN_ID,
    title: FORGOTTEN_TITLE,
    pieces: rows[0]!,
    looks: { [ctx.occasion]: rows },
    counts: { weekday: 0, out: 0, weekend: 0, travel: 0, comfy: 0, [ctx.occasion]: rows.length },
    waived: rows.map((look) => waived.get(lookKey(look)) ?? []),
  };
}

/**
 * The rows the Lookbook renders. Each way's looks for this occasion become hero-first cards
 * (ROW_MIN..ROW_MAX, distinct pieces within the row, SCREEN_CAP across the screen). A theme
 * that cannot reach ROW_MIN falls back to its stored disjoint rows under the same cap (and the
 * same season and jacket rules), so a thin closet still shows what it has. The usual way asks usualFromCloset as before. A
 * "Forgotten pieces" row closes the list when three cards of forgotten pieces are legal.
 */
/** Corrected, family-eligible pieces when the chip is a family. The stored garments are not written. */
function rackForFamily(garments: Garment[], occasion: string, weatherF?: number): Garment[] {
  if (!isStyleFamily(occasion)) return garments;
  const family: StyleFamily = occasion;
  return garments.map(garmentForFamily).filter((g) => pieceCanJoin(g, family, slotOf(g), weatherF));
}

export function rowWays(ways: Way[], garments: Garment[], ctx: IdeaContext): Way[] {
  const occasion = (ctx.occasion || "weekday") as Occasion;
  const season = (ctx.season || "fall") as Season;
  const color = ctx.color ?? null;
  const weatherF = finiteTemp(ctx.weatherF);
  garments = rackForFamily(garments, String(ctx.occasion || occasion), weatherF);
  const conditions = ctx.conditions;
  const salt = ctx.salt ?? 0;
  const today = ctx.today ?? todayNY();
  const pool = livePool(garments);
  const live = pool.filter((g) => !cellKit.deleted.has(g.id));
  const byId = new Map(live.map((g) => [g.id, g]));
  const twins = ctx.rotation ? twinGroups(live) : soloTwins();
  let counts = pieceCounts((ctx.onScreen ?? []).map((id) => [{ id }]));
  const fresh = (g: Garment, onScreen: number) => freshness(g, { today, suggested: ctx.suggested }, onScreen);
  const liveIds = liveIdsKey(live);
  /* Each row's own draw stream: the day, the row, the closet and the Re-dress salt. */
  const seedOf = (rowId: string) => drawSeed(today, `lookbook:${occasion}:${rowId}`, liveIds, salt);
  if (ways.some((way) => way.usual)) return storedRows(ways, garments, { occasion, season, color, weatherF, salt, conditions });
  /* The listed ways first, then every other open cell, in the day's seeded order: a theme the
     list left out may still dress three distinct heroes. */
  const extra = rankedWays(garments, { occasion, season, color, weatherF, today, salt, conditions }).filter(
    (way) => !ways.some((have) => have.id === way.id),
  );
  const order = [...ways, ...extra].filter((way) => (way.looks[occasion] ?? []).length > 0);
  const out: Way[] = [];
  const short: Way[] = [];
  const held: { way: Way; kept: Garment[][] }[] = [];
  const scope = scopeKey(occasion, season, color, weatherF, live, conditions, ctx.experiment);
  if (ctx.rotation) census(scope, plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment));
  const unpairable = new Set(ctx.stuck ?? []);
  for (const [id, hit] of PAIRABLE.get(scope) ?? []) if (hit.cheap) unpairable.add(id);
  const waived = new Map<string, string[]>();
  const waivedOf = (looks: readonly Garment[][]) => looks.map((look) => waived.get(lookKey(look)) ?? []);
  /* A piece leads one card a page (leadPiece: the jacket, else the top, as the card shows it):
     the week row's leads come in as ctx.leadIds, then every card these rows land adds its own
     (twin keys, so four pairs of one sneaker lead once). A row that may be discarded builds on a
     copy and commits it with the row. */
  let led = new Set<string>();
  for (const id of ctx.leadIds ?? []) {
    const g = byId.get(id);
    if (g) led.add(twins.key(g));
  }
  /* Under rotation the section promises exactly STORY_ROWS rows, the forgotten row among them
     when the closet has forgotten pieces (a seat is held for it until it is built), so each
     row takes its share of the scarcest slot's room. */
  const forgottenWanted = Boolean(ctx.rotation) && live.some((g) => forgottenIds(garments, { today, suggested: ctx.suggested }).has(g.id));
  /* Rows still to build, the one in hand included: the forgotten row's seat is one of them until
     it is built; once built (its cards charged to the page) it is a row waiting to be pushed. */
  let pending = 0;
  const rowsWanted = () => Math.max(1, STORY_ROWS - pending - out.length);
  const rowMax = (d: Dresser) => (ctx.rotation ? rowBudget(d, counts, unpairable, rowsWanted(), twins) : ROW_MAX);
  const themeCap = ctx.rotation ? STORY_ROWS - (forgottenWanted ? 1 : 0) : THEME_ROWS;
  const pass: DressPass = {
    occasion,
    season,
    weatherF,
    conditions,
    layerTally: { layered: 0, cards: 0 },
    tailorPlaced: { placed: 0 },
    ...(ctx.pin ? { pin: ctx.pin } : {}),
  };
  for (const way of order) {
    if (out.length >= themeCap) break;
    const cell = cellKit.cells().find((row) => row.id === way.id);
    if (!cell) continue;
    const d = cellDresser(cell, live, occasion, season, weatherF, color, pool, conditions, ctx.experiment);
    const local = new Map(counts);
    const ledLocal = new Set(led);
    const looks = fillRow(d, local, { salt, stream: seedOf(way.id), fresh, rotation: ctx.rotation, skip: ctx.stuck, max: rowMax(d), twins, led: ledLocal, waived, pass, ...(ctx.partnerHold === false ? { partnerHold: false } : {}) }, ROW_MIN);
    if (looks.length < ROW_MIN) {
      const chapter = String(ctx.occasion || occasion);
      /* A family shows the theme with the legal cards it found, even under three. */
      const dressed = isStyleFamily(chapter)
        ? looks.filter(
            (look) =>
              !hardSeasonFail(look, ruleCtx(chapter, season, weatherF)) &&
              !coldBlazerFail(look, chapter, season, weatherF),
          )
        : [];
      if (dressed.length > 0) {
        noteLeads(dressed, twins, led);
        for (const look of dressed) for (const g of look) counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
        out.push({ ...way, pieces: dressed[0]!, looks: { ...way.looks, [chapter]: dressed }, waived: waivedOf(dressed) });
        continue;
      }
      /* The live dress missed. A family keeps the themed looks the detector
         already dressed, when they still pass the family and the weather. */
      if (isStyleFamily(chapter)) {
        const family: StyleFamily = chapter;
        const stored = ((way.looks as Record<string, Garment[][] | undefined>)[chapter] ?? []).filter(
          (look) =>
            (lookFitsFamily(look, family, defaultFamilySlot, weatherF) || Boolean(ctx.experiment)) &&
            hitsTheme(cell, look) &&
            cellKit.legalOk(look, occasion, season, weatherF, undefined, conditions, ctx.experiment) &&
            !hardSeasonFail(look, ruleCtx(chapter, season, weatherF)) &&
            !coldBlazerFail(look, chapter, season, weatherF) &&
            !(isStyleFamily(chapter) && !jacketNeed(chapter, season, weatherF, conditions) && look.some((g) => isOuterPiece(g) || g.category === "outerwear")),
        );
        const kept: Garment[][] = [];
        for (const look of maxDisjoint(stored)) {
          if (kept.length >= rowMax(d)) break;
          const keys = [...new Set(look.map((g) => twins.key(g)))];
          if (keys.some((key) => kept.some((have) => have.some((g) => twins.key(g) === key)))) continue;
          if (look.some((g) => twinCount(counts, twins, g) >= SCREEN_CAP)) continue;
          kept.push(look);
        }
        /* Held, not charged. A short row must not spend the cap before the forgotten row dresses. */
        if (kept.length) {
          held.push({ way, kept });
          continue;
        }
      }
      if (short.length < THEME_ROWS) short.push(way);
      continue;
    }
    spreadJackets(looks, d, local, byId, ctx.rotation, twins, ledLocal, leadPiece, shownLooks(ctx.rotation));
    preferStrictJackets(looks, live, pool, occasion, season, weatherF, conditions, {
      counts: local,
      led: ledLocal,
      twins,
      leadOf: leadPiece,
      waived,
      shown: shownLooks(ctx.rotation),
    });
    counts = local;
    led = ledLocal;
    out.push({ ...way, pieces: looks[0] ?? way.pieces, looks: { ...way.looks, [occasion]: looks }, waived: waivedOf(looks) });
  }
  /* The section never shrinks below STORY_ROWS: plain rows from the whole closet, least-
     recently-shown first, follow the themes (before the forgotten row, which closes the screen;
     after it only if it did not come). Jackets when the day asks for them; bare cores only when
     the jackets are spent; and when the page cap leaves too few pieces for ROW_MIN cards, the
     row ships short rather than not at all. */
  let fills = 0;
  /* A fill row that landed no card: the page cap has spent the closet; later fill rows cannot land one either. */
  let fillsSpent = false;
  const fillRows = (upTo: number) => {
    const rotation = ctx.rotation;
    if (!rotation || fillsSpent) return;
    while (out.length < upTo && fills < FILL_TITLES.length) {
      const d = plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment);
      const ledLocal = new Set(led);
      const opts: RowOpts = {
        salt,
        stream: seedOf(`${FILL_ID}-${fills + 1}`),
        fresh,
        rotation,
        skip: unpairable,
        pairable: pairChecker(scope, d),
        max: rowMax(d),
        twins,
        led: ledLocal,
        waived,
        pass,
        ...(ctx.partnerHold === false ? { partnerHold: false } : {}),
      };
      let looks = fillRow(d, counts, opts, ROW_MIN);
      const needJacket = jacketNeed(occasion, season, weatherF, conditions);
      const bare = needJacket ? plainDresser(live, occasion, season, weatherF, color, pool, undefined, true, conditions, ctx.experiment) : null;
      const again = (dd: Dresser, cap: number) =>
        heroRow(dd, counts, { ...opts, rotation: unseen(rotation), seed: looks, max: ROW_MIN, cap });
      if (looks.length < ROW_MIN && bare) looks = again({ ...bare, layers: [] }, SCREEN_CAP);
      /* Too few pieces left under the page cap (a chapter with five kinds of shoe): the row is
         still owed, so its pieces may take one more card than the cap. The way says so. */
      let relaxed = false;
      if (looks.length < ROW_MIN) {
        const before = looks.length;
        looks = again(d, RELAXED_CAP);
        if (looks.length < ROW_MIN && bare) looks = again({ ...bare, layers: [] }, RELAXED_CAP);
        relaxed = looks.length > before;
      }
      if (!looks.length) {
        /* The wide pass can spend its budget on heroes that cannot dress under the cap.
           One beam over the open pool still fills a short row when a later hero can. */
        looks = heroRow({ ...d, wide: false }, counts, { ...opts, pairable: undefined, max: ROW_MIN });
      }
      if (!looks.length) {
        fillsSpent = true;
        return;
      }
      spreadJackets(looks, d, counts, byId, rotation, twins, ledLocal, leadPiece, shownLooks(rotation));
      preferStrictJackets(looks, live, pool, occasion, season, weatherF, conditions, {
        counts,
        led: ledLocal,
        twins,
        leadOf: leadPiece,
        waived,
        shown: shownLooks(rotation),
      });
      if (looks.length < ROW_MIN) {
        const more = again(d, RELAXED_CAP);
        if (more.length > looks.length) {
          looks = more;
          relaxed = true;
          preferStrictJackets(looks, live, pool, occasion, season, weatherF, conditions, {
            counts,
            led: ledLocal,
            twins,
            leadOf: leadPiece,
            waived,
            shown: shownLooks(rotation),
          });
        }
      }
      led = ledLocal;
      out.push({
        id: `${FILL_ID}-${fills + 1}`,
        title: FILL_TITLES[fills]!,
        pieces: looks[0]!,
        looks: { [occasion]: looks },
        counts: { weekday: 0, out: 0, weekend: 0, travel: 0, comfy: 0, [occasion]: looks.length },
        waived: waivedOf(looks),
        ...(relaxed ? { relaxed: true } : {}),
      });
      fills += 1;
    }
  };
  /* A stored theme takes its pieces before the forgotten row, so the week does not starve it. */
  const chapterHeld = String(ctx.occasion || occasion);
  for (const item of held) {
    if (out.length >= STORY_ROWS - (forgottenWanted ? 1 : 0)) break;
    const fitting: Garment[][] = [];
    for (const look of item.kept) {
      if (look.some((g) => twinCount(counts, twins, g) >= SCREEN_CAP)) continue;
      const lead = leadPiece(look);
      if (lead && led.has(twins.key(lead))) continue;
      fitting.push(look);
      for (const g of look) counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
      if (lead) led.add(twins.key(lead));
    }
    if (!fitting.length) continue;
    out.push({
      ...item.way,
      pieces: fitting[0]!,
      looks: { ...item.way.looks, [chapterHeld]: fitting },
      waived: waivedOf(fitting),
    });
  }
  /* The forgotten row is built before the plain rows (it has a theme to keep; they never lack
     heroes) and shown after them, closing the screen as before. */
  const forgotten = forgottenWay(garments, live, pool, counts, {
    occasion,
    season,
    weatherF,
    conditions,
    color,
    salt,
    stream: seedOf(FORGOTTEN_ID),
    today,
    fresh,
    suggested: ctx.suggested,
    rotation: ctx.rotation,
    stuck: ctx.stuck,
    max: forgottenWanted ? rowMax(plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment)) : undefined,
    twins,
    led,
    pass,
    ...(ctx.partnerHold === false ? { partnerHold: false } : {}),
    ...(ctx.experiment ? { experiment: true as const } : {}),
  });
  if (forgotten) noteLeads(forgotten.looks[occasion] ?? [], twins, led);
  pending = forgotten ? 1 : 0;
  fillRows(STORY_ROWS - pending);
  if (!out.length && !forgotten && short.length) {
    /* No theme reaches three distinct heroes and nothing is forgotten: the stored disjoint rows,
       under the cap, say "Only N looks here." as before rather than leaving the page bare. */
    const stored = storedRows(short, garments, { occasion, season, color, weatherF, salt });
    for (const [i, way] of short.entries()) {
      const cell = cellKit.cells().find((row) => row.id === way.id);
      const jacket = cell ? cellKit.jacketTheme(cell) : false;
      /* Disjoint by id, and by look-alike: a twin key once per row, its twins under the page cap;
         a card whose lead already leads a card on the page is left out. */
      const rowUsed = new Set<string>();
      const kept: Garment[][] = [];
      for (const look of maxDisjoint(stored[i]?.looks[occasion] ?? [])) {
        if (!look.every((g) => twinCount(counts, twins, g) < SCREEN_CAP && !rowUsed.has(twins.key(g)))) continue;
        if (!cellKit.seasonFits(look, season) || (jacket && !look.some(isOuterPiece))) continue;
        const lead = leadPiece(look);
        if (lead && led.has(twins.key(lead))) continue;
        for (const g of look) rowUsed.add(twins.key(g));
        if (lead) led.add(twins.key(lead));
        kept.push(look);
      }
      if (!kept.length) continue;
      preferStrictJackets(kept, live, pool, occasion, season, weatherF, conditions, {
        counts,
        track: false,
        led,
        twins,
        leadOf: leadPiece,
        shown: shownLooks(ctx.rotation),
      });
      for (const look of kept) for (const g of look) counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
      out.push({ ...way, pieces: kept[0]!, looks: { ...way.looks, [occasion]: kept } });
    }
  }
  if (forgotten) out.push(forgotten);
  pending = 0;
  fillRows(STORY_ROWS);
  const shoeRows = out.map((way) => way.looks[occasion] ?? []);
  const shoeDresser = plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment);
  const beforeLengths = shoeRows.map((row) => row.length);
  const wet = conditions?.wet === true;
  /* Before the shoe pass, so a jacket move still sees the card the row built. */
  if (wet) swapOverCap(shoeRows, shoeDresser, counts, twins, led, leadPiece, ctx.onScreen ?? [], byId, waived);
  if (String(ctx.occasion || occasion) !== "streetwear") spreadShoes(
    shoeRows,
    shoeDresser,
    counts,
    twins,
    led,
    leadPiece,
    ctx.shoePrior ?? { cards: 0, sneakers: 0 },
    wet,
    waived,
    shoeClimate(weatherF, conditions?.highF, wet).cold ? () => true : () => false,
    shownLooks(ctx.rotation),
  );
  /* One refill, into the last row that lost a card, with a non-sneaker shoe (and no suede when wet). */
  let lost = -1;
  for (let i = shoeRows.length - 1; i >= 0; i -= 1) {
    if (shoeRows[i]!.length < (beforeLengths[i] ?? 0)) {
      lost = i;
      break;
    }
  }
  if (lost >= 0 && ctx.rotation) {
    const row = shoeRows[lost]!;
    const way = out[lost]!;
    const restored = heroRow(
      { ...shoeDresser, shoes: refillShoes(shoeDresser.shoes, wet) },
      counts,
      {
        salt,
        stream: seedOf(way.id),
        fresh,
        rotation: ctx.rotation,
        twins,
        led,
        waived,
        pass,
        seed: row,
        max: beforeLengths[lost] ?? row.length,
      },
    );
    row.splice(0, row.length, ...restored);
  }
  const outside = new Map<string, number>();
  for (const id of ctx.onScreen ?? []) {
    const g = byId.get(id);
    if (!g) continue;
    const key = twins.key(g);
    outside.set(key, (outside.get(key) ?? 0) + 1);
  }
  breakHeld(shoeRows, shoeDresser, ctx.rotation, twins, waived, outside);
  const chapter = String(ctx.occasion || occasion);
  if (isStyleFamily(chapter)) {
    const seen = new Map<string, number>();
    for (const id of ctx.onScreen ?? []) {
      const g = byId.get(id);
      if (!g) continue;
      const key = twins.key(g);
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    for (let i = 0; i < out.length; ) {
      const way = out[i]!;
      const cell = cellKit.cells().find((row) => row.id === way.id);
      const dresser = cell
        ? cellDresser(cell, live, occasion, season, weatherF, color, pool, conditions, ctx.experiment)
        : plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment);
      const rows = keepUnderCap(
        (way.looks as Record<string, Garment[][] | undefined>)[chapter] ?? [],
        dresser,
        twins,
        seen,
        led,
        leadPiece,
        chapter,
        season,
        weatherF,
        conditions,
      );
      if (!rows.length) {
        out.splice(i, 1);
        continue;
      }
      way.looks = { ...way.looks, [chapter]: rows };
      way.pieces = rows[0]!;
      i += 1;
    }
    for (let i = 0; i < out.length; ) {
      const way = out[i]!;
      const cell = cellKit.cells().find((row) => row.id === way.id);
      if (!cell?.anchors) {
        i += 1;
        continue;
      }
      const rows = ((way.looks as Record<string, Garment[][] | undefined>)[chapter] ?? []).filter((look) => hitsTheme(cell, look));
      if (!rows.length) {
        out.splice(i, 1);
        continue;
      }
      way.looks = { ...way.looks, [chapter]: rows };
      way.pieces = rows[0]!;
      i += 1;
    }
  }
  if (chapter === "preppy" || chapter === "tailored") {
    for (let i = out.length - 1; i >= 0; i -= 1) {
      const way = out[i]!;
      const rows = ((way.looks as Record<string, Garment[][] | undefined>)[chapter] ?? []).filter((look) => !coldBlazerFail(look, chapter, season, weatherF));
      if (!rows.length) {
        out.splice(i, 1);
        continue;
      }
      way.looks = { ...way.looks, [chapter]: rows };
      way.pieces = rows[0]!;
    }
  }
  /* Your usual is the thin-closet page. Beside a week that already dressed, only the looks still under the page cap are kept. */
  if (isStyleFamily(chapter) && out.every((way) => (((way.looks as Record<string, Garment[][] | undefined>)[chapter] ?? []).length === 0))) {
    const built = usualFromCloset(garments, { occasion: chapter, season, weatherF, conditions });
    const weekShown = (ctx.onScreen ?? []).length > 0;
    const seen = new Map<string, number>();
    if (weekShown) {
      for (const [id, n] of counts) {
        const g = byId.get(id);
        if (!g) continue;
        const key = twins.key(g);
        seen.set(key, (seen.get(key) ?? 0) + n);
      }
    }
    const looks = weekShown
      ? keepUnderCap(
          built.looks,
          plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment),
          twins,
          seen,
          led,
          leadPiece,
          chapter,
          season,
          weatherF,
          conditions,
        )
      : built.looks;
    if (!weekShown || looks.length) {
      out.push({
        id: "usual",
        title: "Your usual",
        pieces: looks[0] ?? [],
        looks: { [chapter]: looks },
        counts: { weekday: 0, out: 0, weekend: 0, travel: 0, comfy: 0, [chapter]: looks.length },
        usual: true,
        ...(looks.length ? {} : { reason: built.reason }),
      });
    }
  }
  return out;
}

/**
 * Cards one row may take so the rows still wanted on this page get theirs: the scarcest core
 * slot's room (twin groups with a pairable member, each SCREEN_CAP minus the group's count)
 * split between the rows, never under ROW_MIN or over ROW_MAX.
 */
function rowBudget(
  d: Dresser,
  counts: ReadonlyMap<string, number>,
  unpairable: ReadonlySet<string>,
  rows: number,
  twins: Twins,
): number {
  const room = (list: Garment[]) => {
    const seen = new Set<string>();
    let n = 0;
    for (const g of list) {
      if (unpairable.has(g.id) || seen.has(twins.key(g))) continue;
      seen.add(twins.key(g));
      n += Math.max(0, SCREEN_CAP - twinCount(counts, twins, g));
    }
    return n;
  };
  const scarce = Math.min(room(d.tops), room(d.bottoms), room(d.shoes));
  return Math.min(ROW_MAX, Math.max(ROW_MIN, Math.floor(scarce / Math.max(1, rows))));
}

/** A piece alone fits the season: the per-piece season rules plus seasonFits' summer-only gate. */
function pieceInSeason(g: Garment, season: Season): boolean {
  return pieceFitsSeason(g, season) && (season === "summer" || !isSummerOnlyPiece(g));
}

/** Pieces a rotation page may show: top, bottom, shoe or jacket, in season, not vetoed. */
function dressable(g: Garment): boolean {
  const slot = slotOf(g);
  return slot === "top" || slot === "dress" || slot === "bottom" || slot === "footwear" || slot === "outerwear";
}

/**
 * The pieces coverage waits for: every live piece in a dressable slot that fits the season on
 * its own and is not vetoed. Out-of-season pieces wait for their season.
 */
export function rotationEligible(garments: Garment[], season: Season | string, taste?: TasteMemory): Garment[] {
  const sea = (season || "fall") as Season;
  const veto = taste ? pieceVetoIds(taste) : null;
  return livePool(garments).filter(
    (g) => !cellKit.deleted.has(g.id) && !veto?.has(g.id) && dressable(g) && pieceInSeason(g, sea),
  );
}

/** The plain dresser: the shared hard rules, the occasion and season gates, colour, taste, then isLegal. */
function plainDresser(
  live: Garment[],
  occasion: Occasion,
  season: Season,
  weatherF: number | undefined,
  color: string | null,
  pool: Garment[],
  taste: TasteMemory | undefined,
  bare: boolean,
  conditions?: JacketGateConditions,
  experiment?: boolean,
  wardrobe?: "mens" | "womens" | "both",
): Dresser {
  const needJacket = jacketNeed(occasion, season, weatherF, conditions);
  const skipLayer = isStyleFamily(occasion) ? undefined : hopelessWinterOuter(season, weatherF, conditions);
  const warmFamily = isStyleFamily(occasion) && !needJacket;
  const colorOk = (pieces: Garment[]) => !color || lookHasColor(pieces, color);
  const tasteOk = (pieces: Garment[]) => {
    if (!taste || !taste.vetoes.length) return true;
    const kept = applyAtlas(pieces, taste);
    return Boolean(kept) && kept!.length === pieces.length;
  };
  const cheap = (pieces: Garment[]) =>
    new Set(pieces.map((g) => g.id)).size === pieces.length &&
    !pieces.some((g) => cellKit.deleted.has(g.id)) &&
    !cellKit.globalFail(PLAIN_CELL, pieces) &&
    lookFitsOccasion(pieces, occasion, pool, undefined, { ...WIDE, ...(weatherF !== undefined ? { weatherF } : {}), ...(experiment ? { experiment: true as const } : {}), ...(wardrobe === "womens" || wardrobe === "both" ? { wardrobe } : {}) }) &&
    cellKit.seasonFits(pieces, season);
  const inSeason = (g: Garment) => pieceInSeason(g, season);
  return {
    tops: live.filter((g) => isTopPiece(g) && inSeason(g)),
    bottoms: live.filter((g) => slotOf(g) === "bottom" && inSeason(g)),
    shoes: live.filter((g) => slotOf(g) === "footwear" && inSeason(g)),
    layers: warmFamily ? [] : live.filter((g) => isOuterPiece(g) && inSeason(g)),
    coreOk: cheap,
    finalOk: (pieces, relax) =>
      cheap(pieces) && colorOk(pieces) && tasteOk(pieces) && cellKit.legalOk(pieces, occasion, season, weatherF, relax, conditions, experiment, wardrobe),
    tierOf: (pieces) => (cheap(pieces) && colorOk(pieces) && tasteOk(pieces) ? cellKit.ruleTier(pieces, occasion, season, weatherF, conditions, experiment) : -1),
    bareOk: () => bare || !needJacket,
    theme: () => true,
    wide: true,
    ...(skipLayer ? { skipLayer } : {}),
  };
}

/**
 * Pairability per scope (closet, occasion, season, colour, weather): one search per piece,
 * ever. The value is the relax tier the piece needs to pair (0: a strict look holds it), or -1
 * when no look under any tier can.
 */
const PAIRABLE = new Map<string, Map<string, PairVerdict>>();
const UNPAIRABLE = -1;
/**
 * One piece's verdict in a scope: the relax tier it pairs under (0 strict; UNPAIRABLE when none),
 * and the tries the full search spent finding it (0 for a cheap verdict or a hero the row
 * dressed). A page is charged that cost again when it reads the cached answer, so a page draws
 * the same rows whether an earlier page already judged the piece or not.
 */
type PairVerdict = { tier: number; cost: number; cheap: boolean };
/**
 * Full searches' worth of tries one page may spend (the week row's heroes, then settle); the
 * rest wait for the next page. A search always gets its whole PAIR_TRIES, so a verdict is never
 * cut short; a pairable piece spends a few hundred tries, one that cannot pair spends them all.
 */
const PAIR_SEARCHES = 6;

function scopeKey(
  occasion: Occasion,
  season: Season,
  color: string | null,
  weatherF: number | undefined,
  live: Garment[],
  conditions?: JacketGateConditions,
  experiment?: boolean,
): string {
  const base = [occasion, season, color ?? "", weatherF ?? "", live.map((g) => g.id).join(","), experiment ? "exp" : ""].join("|");
  if (!conditions) return base;
  return `${base}|${conditions.highF ?? ""}:${conditions.wet ?? ""}:${conditions.windy ?? ""}`;
}

function pairCache(scope: string): Map<string, PairVerdict> {
  let cache = PAIRABLE.get(scope);
  if (!cache) {
    cache = new Map();
    PAIRABLE.set(scope, cache);
    if (PAIRABLE.size > 8) {
      const first = PAIRABLE.keys().next().value;
      if (first) PAIRABLE.delete(first);
    }
  }
  return cache;
}

function heroSlot(hero: Garment): SlotName | null {
  if (isOuterPiece(hero)) return "layer";
  if (slotOf(hero) === "bottom") return "bottom";
  if (slotOf(hero) === "footwear") return "shoe";
  return isTopPiece(hero) ? "top" : null;
}

/**
 * The cheap verdict: a core piece whose every (top, bottom, shoe) core fails the cheap rules
 * (occasion, season, the shared hard rules) can never pair, whatever the layer. A few hundred
 * cheap checks, no legality engine. A layer is not decided here.
 */
function cheapUnpairable(hero: Garment, slot: SlotName, d: Dresser): boolean {
  if (slot === "layer") return false;
  const tops = slot === "top" ? [hero] : d.tops;
  const bottoms = slot === "bottom" ? [hero] : d.bottoms;
  const shoes = slot === "shoe" ? [hero] : d.shoes;
  for (const top of tops) {
    for (const bottom of bottoms) {
      for (const shoe of shoes) {
        if (top.id === bottom.id || top.id === shoe.id || bottom.id === shoe.id) continue;
        if (d.coreOk([top, bottom, shoe])) return false;
      }
    }
  }
  return true;
}

/** Scopes whose core pieces have had the cheap verdict (census). */
const CENSUSED = new Set<string>();

/**
 * The cheap verdict for every core piece of a scope, once: pieces no (top, bottom, shoe) core
 * can hold under the plain rules are known unpairable before the first row is built, so the
 * rows skip them and the row budgets (rowBudget) count the room that is really there.
 */
function census(scope: string, d: Dresser): void {
  if (CENSUSED.has(scope)) return;
  CENSUSED.add(scope);
  if (CENSUSED.size > 16) {
    const first = CENSUSED.values().next().value;
    if (first) CENSUSED.delete(first);
  }
  const cache = pairCache(scope);
  /* Shoes, then bottoms, then tops; each pass drops the pieces the earlier ones ruled out. */
  let dd: Dresser = d;
  const open = (list: Garment[]) => list.filter((g) => cache.get(g.id)?.tier !== UNPAIRABLE);
  const lists: [SlotName, () => Garment[]][] = [
    ["shoe", () => dd.shoes],
    ["bottom", () => dd.bottoms],
    ["top", () => dd.tops],
  ];
  for (const [slot, list] of lists) {
    for (const g of list()) {
      if (cache.has(g.id)) continue;
      if (cheapUnpairable(g, slot, dd)) cache.set(g.id, { tier: UNPAIRABLE, cost: 0, cheap: true });
    }
    dd = { ...dd, tops: open(dd.tops), bottoms: open(dd.bottoms), shoes: open(dd.shoes) };
  }
}

/**
 * A page's pairability checker: full searches are capped per page, and a cached verdict costs
 * the page what its search cost (PairVerdict.cost), so the page's decisions do not depend on
 * which pages ran before it.
 */
function pairChecker(scope: string, d: Dresser): Pairable {
  const cache = pairCache(scope);
  let left = PAIR_SEARCHES * PAIR_TRIES;
  /* The row's own cheap verdict is not cached (census caches the scope's once): a row then reads the same cache warm or cold. */
  const cheap = (g: Garment): false | undefined => {
    const slot = heroSlot(g);
    if (slot && !cheapUnpairable(g, slot, d)) return undefined;
    return false;
  };
  const known = (g: Garment): boolean | undefined => {
    const hit = cache.get(g.id);
    return hit === undefined ? undefined : hit.tier !== UNPAIRABLE;
  };
  return {
    known,
    verdict: (g) => cache.get(g.id),
    tier: (g) => {
      const hit = cache.get(g.id);
      return hit === undefined || hit.tier === UNPAIRABLE ? undefined : hit.tier;
    },
    cheap: (g) => (cache.get(g.id) === undefined ? cheap(g) : known(g) ? undefined : false),
    check: (g) => {
      const hit = cache.get(g.id);
      if (hit !== undefined && hit.cost === 0) return hit.tier !== UNPAIRABLE;
      if (hit === undefined && cheap(g) === false) return false;
      if (left < PAIR_TRIES) return undefined;
      if (hit !== undefined) {
        left -= hit.cost;
        return hit.tier !== UNPAIRABLE;
      }
      const budget: Budget = { tries: PAIR_TRIES, hero: PAIR_TRIES };
      const ok = pairableIn(scope, g, d, budget);
      left -= PAIR_TRIES - budget.tries;
      return ok;
    },
    note: (g, ok) => {
      if (!cache.has(g.id)) cache.set(g.id, { tier: ok ? 0 : UNPAIRABLE, cost: 0, cheap: false });
    },
  };
}

/**
 * The full search for one hero: every partner, no row or page cap, one pass. Each candidate
 * look is judged once and read as the lowest relax tier it passes under (Dresser.tierOf); the
 * search stops at a strict look (tier 0) and otherwise keeps the lowest tier it met. Partners
 * already known to pair strictly come first, so a pairable hero resolves in a few tries; a hero
 * that cannot pair spends the whole budget. The tier is cached; UNPAIRABLE when none passes
 * within the budget (a budget effect for a late look, as before).
 */
function pairableIn(scope: string, hero: Garment, d: Dresser, budget: Budget): boolean {
  const cache = pairCache(scope);
  const hit = cache.get(hero.id);
  if (hit !== undefined) return hit.tier !== UNPAIRABLE;
  const start = budget.tries;
  const slot = heroSlot(hero);
  let best = UNPAIRABLE;
  if (slot && !cheapUnpairable(hero, slot, d)) {
    const strictKnown = (g: Garment) => (cache.get(g.id)?.tier === 0 ? 0 : 1);
    const order = (list: Garment[]) =>
      list.filter((g) => g.id !== hero.id).sort((a, b) => strictKnown(a) - strictKnown(b) || a.id.localeCompare(b.id));
    const tops = slot === "top" ? [hero] : order(d.tops);
    const bottoms = slot === "bottom" ? [hero] : order(d.bottoms);
    const shoes = slot === "shoe" ? [hero] : order(d.shoes);
    const layers = slot === "layer" ? [hero] : order(d.layers);
    const consider = (pieces: Garment[]): boolean => {
      const t = d.tierOf(pieces);
      if (t !== UNPAIRABLE && (best === UNPAIRABLE || t < best)) best = t;
      return best === 0;
    };
    search: for (const top of tops) {
      for (const bottom of bottoms) {
        for (const shoe of shoes) {
          if (budget.tries <= 0) break search;
          budget.tries -= 1;
          budget.hero -= 1;
          const core = [top, bottom, shoe];
          if (!d.coreOk(core)) continue;
          if (slot !== "layer" && d.bareOk(core) && consider(core)) break search;
          for (const layer of layers) {
            if (oversizedOf(top) && regularCountingJacket(layer)) continue;
            if (budget.tries <= 0) break search;
            budget.tries -= 1;
            budget.hero -= 1;
            if (d.skipLayer?.(layer, core)) continue;
            if (consider([...core, layer])) break search;
          }
        }
      }
    }
  }
  cache.set(hero.id, { tier: best, cost: start - budget.tries, cheap: false });
  return best !== UNPAIRABLE;
}

/**
 * The verdict for core pieces the row never tried: a row fills from the first heroes that
 * dress, so a piece late in the order that no legal look here can hold (the cheap gates pass,
 * the legality engine refuses every look) would stay unknown, neither shown nor listed, until
 * the order reached it. The never-shown pieces whose verdict is unknown get a full search now,
 * scarcest slot first (shoes, bottoms, tops), least-recently-shown first, with the full searches
 * the page has left (PAIR_SEARCHES, shared with the row); the rest wait for the next page.
 * Pairable pieces resolve in a few tries, so the budget goes to the ones that cannot pair.
 */
function settle(d: Dresser, pairable: Pairable, rotation: Rotation, twins: Twins, span: number): void {
  const rank = twinRank(rotationRank(rotation), twins, span);
  for (const list of [d.shoes, d.bottoms, d.tops]) {
    const open = list.filter((g) => pairable.known(g) === undefined).sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
    for (const g of open) if (pairable.check(g) === undefined) return;
  }
}

export type WeekRotation = {
  /** The cards, in order. */
  looks: Garment[][];
  /** Indexes of cards that go without the jacket the day asks for: every jacket was spent. */
  demoted: number[];
  /** Eligible pieces that no legal look here can hold. Listed, never silently dropped. */
  unpairable: Garment[];
  /** What coverage waits for in this scope (rotationEligible). */
  eligible: string[];
  /** The id of each card's lead piece (leadPiece), for the rows' ctx.leadIds: a piece leads one card a page. */
  leads: string[];
  /** Per card, the soft rules waived for it (the relax ladder); empty for a strict card. */
  waived: string[][];
};

/**
 * The week row under rotation: hero-first cards from the plain rules, heroes and partners in
 * least-recently-shown order, no piece twice in the row, no look seen this cycle. When the day
 * asks for a jacket and the jackets run out, the remaining heroes go bare and are marked
 * demoted, as the engine's JKT-COV-1 did. A hero that finds no card is checked once for
 * pairability in this scope; the ones that can never pair are returned, not dropped quietly.
 */
export function weekRotationRow(
  garments: Garment[],
  ctx: IdeaContext & { cap?: number; taste?: TasteMemory },
): WeekRotation {
  const occasion = (ctx.occasion || "weekday") as Occasion;
  const source = garments;
  const season = (ctx.season || "fall") as Season;
  const color = ctx.color ?? null;
  const weatherF = finiteTemp(ctx.weatherF);
  garments = rackForFamily(garments, String(ctx.occasion || occasion), weatherF);
  const conditions = ctx.conditions;
  const cap = Math.max(0, ctx.cap ?? ROW_MAX);
  const pool = livePool(garments);
  const veto = ctx.taste ? pieceVetoIds(ctx.taste) : null;
  const live = pool.filter((g) => !cellKit.deleted.has(g.id) && !veto?.has(g.id));
  const eligible = rotationEligible(garments, season, ctx.taste).map((g) => g.id);
  const counts = pieceCounts((ctx.onScreen ?? []).map((id) => [{ id }]));
  const today = ctx.today ?? todayNY();
  const fresh = (g: Garment, onScreen: number) => freshness(g, { today, suggested: ctx.suggested }, onScreen);
  const salt = ctx.salt ?? 0;
  const strict = plainDresser(live, occasion, season, weatherF, color, pool, ctx.taste, false, conditions, ctx.experiment, ctx.wardrobe);
  /* The week leaves a themed row its lead piece, so the cap does not spend the theme before it is drawn. */
  const reserved = new Set<string>();
  if (isStyleFamily(String(occasion))) {
    const found = visibleDetectors(source, { occasion: String(occasion), season, weatherF, conditions, salt, today });
    for (const way of found) {
      if (way.usual) continue;
      const first = ((way.looks as Record<string, Garment[][] | undefined>)[String(occasion)] ?? [])[0];
      const lead = first ? leadPiece(first) : null;
      if (lead) reserved.add(lead.id);
    }
  }
  const dresser = reserved.size
    ? { ...strict, tops: strict.tops.filter((g) => !reserved.has(g.id)) }
    : strict;
  const scope = scopeKey(occasion, season, color, weatherF, live, conditions, ctx.experiment);
  if (ctx.rotation) census(scope, strict);
  const skip = new Set(ctx.stuck ?? []);
  for (const [id, hit] of PAIRABLE.get(scope) ?? []) if (hit.cheap) skip.add(id);
  const pairable = pairChecker(scope, strict);
  const waived = new Map<string, string[]>();
  const twins = ctx.rotation ? twinGroups(live) : soloTwins();
  /* A piece leads one card a page: the row's own cards, after any the caller says lead already. */
  const led = new Set<string>();
  for (const id of ctx.leadIds ?? []) {
    const g = live.find((x) => x.id === id);
    if (g) led.add(twins.key(g));
  }
  const seed = drawSeed(today, `lookbook:${occasion}:week`, liveIdsKey(live), salt);
  const pass: DressPass = {
    occasion,
    season,
    weatherF,
    conditions,
    layerTally: { layered: 0, cards: 0 },
    tailorPlaced: { placed: 0 },
    ...(ctx.pin ? { pin: ctx.pin } : {}),
  };
  const opts: RowOpts = {
    salt,
    stream: seed,
    fresh,
    rotation: ctx.rotation,
    max: cap,
    skip,
    pairable,
    twins,
    led,
    leadOf: weekLeadPiece,
    waived,
    pass,
    /* Travel is the one week that still needs the longer search: at 32000 its fourth
       Re-dress (Oct 9 2026) closed two cards short of eight. Other weeks stop at 32000,
       so a week that cannot fill does not spend the extra budget on dead-end heroes. */
    ...(occasion === "travel" ? { tries: 64000 } : {}),
    ...(ctx.partnerHold === false ? { partnerHold: false } : {}),
  };
  /* The family's signature fall shape is seated first when it is owed, so a later row cannot spend its pieces. */
  const seat = seatShape(dresser, counts, opts, { occasion: String(ctx.occasion || occasion), season, cap });
  /* The unseen looks first; when they run out, the least-recently-shown pieces fill the row to its cap. */
  const looks = fillRow(dresser, counts, seat ? { ...opts, seed: [seat] } : opts, cap);
  const demoted: number[] = [];
  const needJacket = jacketNeed(occasion, season, weatherF, conditions);
  if (needJacket && looks.length < cap) {
    /* The jackets are spent (or none left pairs): the rest of the row goes bare, marked demoted. */
    const used = new Set(looks.flat().map((g) => g.id));
    const left = live.filter((g) => !used.has(g.id));
    const bare = plainDresser(left, occasion, season, weatherF, color, pool, ctx.taste, true, conditions, ctx.experiment, ctx.wardrobe);
    const more = fillRow({ ...bare, layers: [] }, counts, { ...opts, max: cap - looks.length }, cap - looks.length);
    for (const look of more) {
      demoted.push(looks.length);
      looks.push(look);
    }
  }
  spreadJackets(looks, strict, counts, new Map(live.map((g) => [g.id, g])), ctx.rotation, twins, led, weekLeadPiece, shownLooks(ctx.rotation));
  preferStrictJackets(looks, live, pool, occasion, season, weatherF, conditions, {
    counts,
    led,
    twins,
    leadOf: weekLeadPiece,
    waived,
    shown: shownLooks(ctx.rotation),
  });
  const wetWeek = conditions?.wet === true;
  const beforeWeek = looks.length;
  const mayDrop = shoeClimate(weatherF, conditions?.highF, wetWeek).cold;
  /* Streetwear's shoe is a sneaker. Swapping it off, or dropping the card, empties a legal look. */
  if (String(ctx.occasion || occasion) !== "streetwear") {
    spreadShoes([looks], strict, counts, twins, led, weekLeadPiece, { cards: 0, sneakers: 0 }, wetWeek, waived, mayDrop ? () => true : () => false, shownLooks(ctx.rotation));
  }
  if (looks.length < beforeWeek) {
    const restored = heroRow(
      { ...strict, shoes: refillShoes(strict.shoes, wetWeek) },
      counts,
      { ...opts, seed: looks.map((look) => [...look]), max: beforeWeek },
    );
    looks.splice(0, looks.length, ...restored);
  }
  breakHeld([looks], strict, ctx.rotation, twins, waived);
  const chapter = String(ctx.occasion || occasion);
  if (chapter === "preppy" || chapter === "tailored") {
    const warm = looks.filter((look) => !coldBlazerFail(look, chapter, season, weatherF));
    looks.splice(0, looks.length, ...warm);
  }
  if (isStyleFamily(chapter)) {
    const seen = new Map<string, number>();
    const kept = keepUnderCap(looks, strict, twins, seen, led, weekLeadPiece, chapter, season, weatherF, conditions);
    looks.splice(0, looks.length, ...kept);
  }
  if (ctx.rotation) settle(strict, pairable, ctx.rotation, twins, live.length);
  /* Every piece this scope has found unpairable so far, so the caller's list is complete. */
  const unpairable: Garment[] = [];
  for (const [id, hit] of PAIRABLE.get(scope) ?? []) {
    if (hit.tier !== UNPAIRABLE) continue;
    const g = live.find((x) => x.id === id);
    if (g) unpairable.push(g);
  }
  if (ctx.taste?.feedback?.length) {
    const order = looks.map((_, i) => i);
    order.sort((a, b) => lookTasteNudge(looks[b]!, ctx.taste) - lookTasteNudge(looks[a]!, ctx.taste) || a - b);
    const next = order.map((i) => looks[i]!);
    const nextDemoted = demoted.map((d) => order.indexOf(d)).filter((d) => d >= 0);
    looks.splice(0, looks.length, ...next);
    demoted.splice(0, demoted.length, ...nextDemoted);
  }
  const leads = looks.map((look) => weekLeadPiece(look)?.id).filter((id): id is string => Boolean(id));
  return { looks, demoted, unpairable, eligible, leads, waived: looks.map((look) => waived.get(lookKey(look)) ?? []) };
}

/**
 * For tests and diagnostics: whether `jacket` could still lead one more card of the row `wayId`
 * (a theme cell, a plain FILL row, or the forgotten row) dressed from `open` (the tops, bottoms
 * and shoes still under the page cap and not in that row), by the row's own gates: the theme
 * (some piece of the card is a theme piece; a forgotten card holds a forgotten piece), the
 * season, the occasion, the colour, then the legality engine. Every combination is tried, not a
 * beam, so a false here means the row truly has no card left for that jacket.
 */
export function wayCanDress(
  wayId: string,
  jacket: Garment,
  open: readonly Garment[],
  garments: Garment[],
  ctx: Pick<IdeaContext, "occasion" | "season" | "weatherF" | "conditions" | "color" | "today" | "suggested" | "experiment">,
): boolean {
  const occasion = (ctx.occasion || "weekday") as Occasion;
  const season = (ctx.season || "fall") as Season;
  const color = ctx.color ?? null;
  const weatherF = finiteTemp(ctx.weatherF);
  const conditions = ctx.conditions;
  const pool = livePool(garments);
  const live = [jacket, ...open.filter((g) => g.id !== jacket.id)];
  let d: Dresser;
  let themed: (look: Garment[]) => boolean;
  if (wayId === FORGOTTEN_ID) {
    const forgotten = forgottenIds(garments, { today: ctx.today ?? todayNY(), suggested: ctx.suggested });
    d = forgottenDresser(live, forgotten, occasion, season, weatherF, color, pool, conditions, ctx.experiment);
    themed = (look) => look.some((g) => forgotten.has(g.id));
  } else if (wayId.startsWith(FILL_ID)) {
    d = plainDresser(live, occasion, season, weatherF, color, pool, undefined, false, conditions, ctx.experiment);
    themed = () => true;
  } else {
    const cell = cellKit.cells().find((row) => row.id === wayId);
    if (!cell) return false;
    const cd = cellDresser(cell, live, occasion, season, weatherF, color, pool, conditions, ctx.experiment);
    d = cd;
    themed = (look) => look.some((g) => {
      const slot = slotNameOf(g, cell);
      return slot ? cd.theme(g, slot) : false;
    });
  }
  if (!d.layers.some((g) => g.id === jacket.id)) return false;
  for (const top of d.tops) {
    for (const bottom of d.bottoms) {
      for (const shoe of d.shoes) {
        const core = [top, bottom, shoe];
        if (!d.coreOk(core)) continue;
        const look = [...core, jacket];
        if (themed(look) && d.finalOk(look)) return true;
      }
    }
  }
  return false;
}
