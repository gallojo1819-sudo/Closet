import { liveIdsKey } from "./daily-pick.ts";
import type { AtlasConditions } from "./jacket-weather.ts";
import { drawOrder, drawSeed, pieceWeight, rngFromSalt, type WeightCtx } from "./draw.ts";
import { displayName } from "./piece-label.ts";
import { clashes, slotOf, todayOccasion } from "./style.ts";
import { passesRules, type RuleCtx } from "./stylist/legal.ts";
import { OCCASIONS, occasionLabel, SEASONS, STORED_OCCASIONS, type DailyDrop, type Garment, type Occasion, type Season } from "./types.ts";
import { composeAtlasLook, emptyTaste, type TasteMemory } from "./taste.ts";
import { todayLookPieces, type TodayLookState } from "./today-look.ts";
import { todayNY } from "./utils.ts";

/** The page he is on. Replaced wholesale so a previous page cannot leak. */
export type StylistRoute = "today" | "closet" | "lookbook" | "add" | "stylist";

export type StylistPageContext = {
  route: StylistRoute;
  occasion?: string;
  season?: string;
  color?: string;
  openGarmentId?: string;
  onScreenLookIds: string[];
  weatherF?: number;
  /** Measured high, rain and wind. A missing field was not measured. */
  conditions?: AtlasConditions;
};

export type ScreenLook = { id: string; garmentIds: string[] };

export type StylistPageInput = {
  route: StylistRoute;
  occasion?: string;
  season?: string;
  color?: string | null;
  openGarmentId?: string | null;
  onScreenLookIds?: string[];
  weatherF?: number;
  conditions?: AtlasConditions;
  /** Piece ids for the rendered cards. Not part of the context object. */
  screenLooks?: ScreenLook[];
};

export type StylistAskData = {
  prompt: string;
  garments: Garment[];
  page: StylistPageContext;
  weatherF?: number;
  taste?: TasteMemory;
  lockedIds?: string[];
  thread?: { role: "user" | "stylist"; text: string }[];
  context?: string;
  onScreenLooks?: ScreenLook[];
};

const HOUSE =
  /\b(purple label|rrl|a\.?l\.?d\.?|aim[eé] leon dore|faloni|sweet stable|italian summer|italian winter|ralph lauren|ralph|fortela|drake'?s|fivefourfive)\b/i;

/** The same house list, every occurrence. A stylist note keeps his words without a house in them. */
export function scrubHouseNames(text: string): string {
  return text.replace(new RegExp(HOUSE.source, "gi"), " ").replace(/\s+/g, " ").trim();
}

const REFUSE =
  /\b(anything goes|buy|shop|purchase|you should get|pick up a|order a|add to cart)\b/i;

const DETECTOR =
  /\b(?:western_work|ivy_prep|country_stable|glossy_formal|shrunken_suit|fine_knit_loafer|henley_denim|linen_soft|flannel_cashmere|clean_city|boxy_tonal|print_plain|graphic_street|worn_paris|soft_outdoor)\b|\b(?:WW|IV|CS|GF|SS|FK|HD|LS|FC|CC|BT|PP|GS|WP|SO|JKT|ALD|XC)-[A-Z0-9]+(?:-[A-Z0-9]+)?\b/;

/* The qualifier stays on one line. "weekday" on line one never glues onto the piece on line two. */
const GARMENT_NOUN =
  /((?:[a-z0-9]+[ \t-]+){0,3})(blazers?|jackets?|coats?|overcoats?|shirts?|oxfords?|tees?|t-shirts?|polos?|knits?|sweaters?|hoodies?|chinos?|trousers?|jeans?|cords?|corduroys?|shorts?|loafers?|sneakers?|boots?|shoes?|derbies)\b/gi;

const STOP = new Set([
  "the",
  "your",
  "with",
  "and",
  "over",
  "under",
  "a",
  "an",
  "his",
  "this",
  "that",
  "holds",
  "at",
  "wear",
  "wearing",
  "swap",
  "change",
  "switch",
  "replace",
  "put",
  "dress",
  "style",
  "try",
  "skip",
]);

const ORDINALS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];

let current: StylistPageContext = { route: "today", onScreenLookIds: [] };
let written = false;
const screenGarments = new Map<string, string[]>();
const listeners = new Set<() => void>();
let closetDrawer = 0;

function finite(n: unknown): number | undefined {
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function condKey(c?: AtlasConditions): string {
  if (!c) return "";
  return `${c.measured ?? ""}:${c.highF ?? ""}:${c.wet ?? ""}:${c.windy ?? ""}`;
}

function copyConditions(c?: AtlasConditions): AtlasConditions | undefined {
  if (!c) return undefined;
  const next: AtlasConditions = {};
  if (c.measured === true) next.measured = true;
  if (typeof c.highF === "number" && Number.isFinite(c.highF)) next.highF = c.highF;
  if (typeof c.wet === "boolean") next.wet = c.wet;
  if (typeof c.windy === "boolean") next.windy = c.windy;
  return condKey(next) === "" ? undefined : next;
}

function copyPage(page: StylistPageContext): StylistPageContext {
  const conditions = copyConditions(page.conditions);
  return {
    route: page.route,
    onScreenLookIds: [...page.onScreenLookIds],
    ...(page.occasion ? { occasion: page.occasion } : {}),
    ...(page.season ? { season: page.season } : {}),
    ...(page.color ? { color: page.color } : {}),
    ...(page.openGarmentId ? { openGarmentId: page.openGarmentId } : {}),
    ...(finite(page.weatherF) !== undefined ? { weatherF: page.weatherF } : {}),
    ...(conditions ? { conditions } : {}),
  };
}

function looksKey(ids: readonly string[]): string {
  return ids.map((id) => `${id}=${(screenGarments.get(id) ?? []).join(",")}`).join(";");
}

function samePage(next: StylistPageContext, prevLooks: string, nextLooks: string): boolean {
  if (!written) return false;
  if (current.route !== next.route) return false;
  if ((current.occasion ?? "") !== (next.occasion ?? "")) return false;
  if ((current.season ?? "") !== (next.season ?? "")) return false;
  if ((current.color ?? "") !== (next.color ?? "")) return false;
  if ((current.openGarmentId ?? "") !== (next.openGarmentId ?? "")) return false;
  if (finite(current.weatherF) !== finite(next.weatherF)) return false;
  if (condKey(current.conditions) !== condKey(next.conditions)) return false;
  if (current.onScreenLookIds.join("|") !== next.onScreenLookIds.join("|")) return false;
  return prevLooks === nextLooks;
}

export function readStylistPage(): StylistPageContext {
  return current;
}

export function subscribeStylistPage(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function writeStylistPage(input: StylistPageInput): void {
  const ids = (input.onScreenLookIds ?? []).filter((id) => typeof id === "string" && id);
  const prevLooks = looksKey(current.onScreenLookIds);
  const allow = new Set(ids);
  screenGarments.clear();
  for (const look of input.screenLooks ?? []) {
    if (!allow.has(look.id)) continue;
    screenGarments.set(
      look.id,
      look.garmentIds.filter((id) => typeof id === "string" && id),
    );
  }
  const next = copyPage({
    route: input.route,
    onScreenLookIds: ids,
    ...(input.occasion ? { occasion: input.occasion } : {}),
    ...(input.season ? { season: input.season } : {}),
    ...(input.color ? { color: input.color } : {}),
    ...(input.openGarmentId ? { openGarmentId: input.openGarmentId } : {}),
    ...(finite(input.weatherF) !== undefined ? { weatherF: input.weatherF } : {}),
    ...(copyConditions(input.conditions) ? { conditions: copyConditions(input.conditions) } : {}),
  });
  if (samePage(next, prevLooks, looksKey(ids))) return;
  current = next;
  written = true;
  for (const fn of listeners) fn();
}

/** A service reading only. A missing or invented temperature is omitted. */
export function realWeatherF(
  weather?: { f?: number; measured?: boolean } | null,
): number | undefined {
  if (!weather?.measured) return undefined;
  return finite(weather.f);
}

export function routeFromPath(pathname: string): StylistRoute {
  if (pathname.startsWith("/closet")) return "closet";
  if (pathname.startsWith("/lookbook")) return "lookbook";
  if (pathname.startsWith("/add")) return "add";
  if (pathname.startsWith("/stylist")) return "stylist";
  return "today";
}

/**
 * Leaving a page replaces its chips. /stylist opens the panel and writes
 * nothing, so the page he left stays. The path is still noted for the
 * drawer cleanup, which must not clear an open piece he carried here.
 */
let lastNotedPath = "";
export function noteRoute(pathname: string): void {
  lastNotedPath = pathname;
  const route = routeFromPath(pathname);
  if (route === "stylist") return;
  if (current.route !== route) writeStylistPage({ route, onScreenLookIds: [] });
}

/**
 * The closet route cannot publish the open piece. The drawer does.
 * Unmount clears it only while he is still on the closet page; leaving for
 * /stylist keeps the piece he was looking at.
 */
export function bindClosetPiece(id: string): () => void {
  closetDrawer += 1;
  writeStylistPage({ route: "closet", openGarmentId: id, onScreenLookIds: [] });
  return () => {
    closetDrawer -= 1;
    queueMicrotask(() => {
      if (closetDrawer > 0) return;
      if (routeFromPath(lastNotedPath) !== "closet") return;
      const page = readStylistPage();
      if (page.route === "closet" && page.openGarmentId === id) {
        writeStylistPage({ route: "closet", onScreenLookIds: [] });
      }
    });
  };
}

export function rememberedLooks(page: StylistPageContext = current): ScreenLook[] {
  const out: ScreenLook[] = [];
  for (const id of page.onScreenLookIds) {
    const garmentIds = screenGarments.get(id);
    if (garmentIds?.length) out.push({ id, garmentIds: [...garmentIds] });
  }
  return out;
}

export function stylistAskFields(input: {
  prompt: string;
  garments: Garment[];
  taste?: TasteMemory;
  lockedIds?: string[];
  thread?: StylistAskData["thread"];
  context?: string;
  page?: StylistPageContext;
  onScreenLooks?: ScreenLook[];
}): StylistAskData {
  const page = copyPage(input.page ?? readStylistPage());
  const data: StylistAskData = {
    prompt: input.prompt,
    garments: input.garments,
    page,
  };
  const weather = finite(page.weatherF);
  if (weather !== undefined) data.weatherF = weather;
  if (input.taste) data.taste = input.taste;
  if (input.lockedIds?.length) data.lockedIds = input.lockedIds;
  if (input.thread) data.thread = input.thread;
  if (input.context) data.context = input.context;
  const looks = (input.onScreenLooks ?? rememberedLooks(page)).filter((look) =>
    page.onScreenLookIds.includes(look.id),
  );
  if (looks.length) data.onScreenLooks = looks;
  return data;
}

function labelOf(kind: "occasion" | "season", id?: string): string {
  if (!id) return "";
  if (kind === "season") return SEASONS.find((row) => row.id === id)?.label ?? "";
  return occasionLabel(id);
}

function speakPiece(g: Garment): string {
  const brand = (g.brand ?? "").trim();
  /* The name the piece shows (piece-label.ts): a placeholder or the old renamer's default is not spoken. */
  const original = displayName(g);
  let name = original;
  if (brand) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    name = name.replace(new RegExp(escaped, "ig"), " ");
  }
  name = name.replace(HOUSE, " ").replace(/\s+/g, " ").trim();
  const subtype = (g.subtype || "").trim();
  if (subtype) {
    const typeWord = new RegExp(`\\b${subtype.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    // Brand "Polo" is the house. The name's polo is the shirt.
    if (!typeWord.test(name) && typeWord.test(original)) name = `${name} ${subtype}`.trim();
  }
  name = name.replace(HOUSE, " ").replace(/\s+/g, " ").trim();
  if (name && !HOUSE.test(name)) return name;
  const color = (g.colors ?? []).map((c) => c.trim()).find(Boolean) ?? "";
  const kind = (g.subtype || g.category || "").trim();
  return [color, kind].filter(Boolean).join(" ").replace(HOUSE, "").replace(/\s+/g, " ").trim();
}

function pieceBlob(g: Garment): string {
  return `${g.name} ${g.subtype} ${g.category} ${(g.colors ?? []).join(" ")} ${g.material ?? ""}`
    .toLowerCase();
}

function hasWord(blob: string, word: string): boolean {
  if (blob.includes(word)) return true;
  if (word.length > 3 && word.endsWith("s") && blob.includes(word.slice(0, -1))) return true;
  if (word.length > 3 && !word.endsWith("s") && blob.includes(`${word}s`)) return true;
  return false;
}

/* Question words, auxiliaries and care verbs. A qualifier never reaches past one of these. */
const ASK_WORDS = new Set([
  "how", "what", "why", "when", "where", "which", "who", "does", "did", "can", "could", "should", "would", "will",
  "keep", "care", "clean", "protect", "store", "wash", "brush", "spray", "polish", "treat", "dry", "look", "looking",
  "good", "get", "make", "need", "for", "about", "from", "into", "them", "these", "those", "own", "have", "has",
  "are", "was", "were", "goes", "pair", "match",
]);

function cleanWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s-]+/)
    .map((word) => word.replace(/[^a-z0-9]/g, ""))
    .filter(Boolean);
}

/**
 * The words that describe a garment noun, read right to left from the noun. A stop
 * word or an ask word ends the qualifier; a word of two letters or fewer is skipped.
 * "i keep suede" gives ["suede"]; "the camel" gives ["camel"]; "swap the" gives [].
 */
function qualifierWords(qual: string): string[] {
  const kept: string[] = [];
  for (const word of cleanWords(qual).reverse()) {
    if (word.length <= 2) continue;
    if (STOP.has(word) || ASK_WORDS.has(word)) break;
    kept.unshift(word);
  }
  return kept;
}

const GENERIC_SHOE = /^shoes?$/;

/**
 * A qualified garment phrase, as "<qualifiers> <noun>". Owned when one piece carries the
 * noun and every qualifier. The generic noun "shoes" is any footwear piece.
 */
function phraseOwned(phrase: string, garments: readonly Garment[]): boolean {
  const words = cleanWords(phrase);
  const noun = words.pop() ?? "";
  const qualifiers = qualifierWords(words.join(" "));
  if (!noun || !qualifiers.length) return true;
  return garments.some((g) => {
    const blob = pieceBlob(g);
    const nounOk = GENERIC_SHOE.test(noun) ? slotOf(g) === "footwear" : hasWord(blob, noun);
    return nounOk && qualifiers.every((word) => hasWord(blob, word));
  });
}

/** A qualified garment he does not own. A bare slot word, like "shirt", is not one. */
function promptInventsGarment(text: string, garments: readonly Garment[]): boolean {
  GARMENT_NOUN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = GARMENT_NOUN.exec(text.toLowerCase()))) {
    const qual = (match[1] ?? "").trim();
    if (!qualifierWords(qual).length) continue;
    const phrase = `${qual} ${match[2] ?? ""}`.trim();
    if (!phraseOwned(phrase, garments)) return true;
  }
  return false;
}

/** A garment phrase he does not own. Houses, shops, and scores are refused too. */
export function acceptStylistReply(text: string, garments: readonly Garment[]): string | null {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (REFUSE.test(clean) || DETECTOR.test(clean) || /\bscore\b/i.test(clean)) return null;
  if (HOUSE.test(clean)) return null;
  if (/\bpolo\b/i.test(clean)) {
    const asType = garments.some((g) => /\bpolo\b/i.test(`${g.subtype} ${g.name}`) && !/\bpolo\b/i.test(g.brand ?? ""));
    if (!asType) return null;
  }
  /* Garment phrases are read line by line, so a line break ends a qualifier. */
  for (const line of text.toLowerCase().split(/\r?\n/)) {
    GARMENT_NOUN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = GARMENT_NOUN.exec(line))) {
      const phrase = `${match[1] ?? ""}${match[2] ?? ""}`.trim();
      if (!phraseOwned(phrase, garments)) return null;
    }
  }
  return clean;
}

export const NOT_IN_CLOSET = "That piece is not in this closet.";

/** Lines the panel can show. A LOOK row alone is not a reply. */
export function stylistProse(text: string): string {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^LOOK:/i.test(line) && !/^MISSING:/i.test(line));
  if (lines.length) return lines.join("\n");
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat || /^LOOK:/i.test(flat)) return NOT_IN_CLOSET;
  return flat;
}

const OCCASION_ID = new RegExp(
  `^(?:${[...OCCASIONS, ...STORED_OCCASIONS].map((row) => row.id).join("|")})$`,
  "i",
);

/** A bare occasion id, or "<technique> — <occasion>": the first line of a raw atlas block. */
export function isOccasionLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (OCCASION_ID.test(t)) return true;
  const dash = t.match(/^.+?\s+[—–-]\s+(\S+)$/);
  return Boolean(dash && OCCASION_ID.test(dash[1] ?? ""));
}

const GARMENT_ID = /\bg_[a-z0-9_]+/gi;

/** A line with any LOOK tail and any garment id taken out. */
function scrubLine(line: string): string {
  const cut = line.search(/LOOK:/i);
  const kept = cut >= 0 ? line.slice(0, cut) : line;
  return kept.replace(GARMENT_ID, " ").replace(/\s+/g, " ").trim();
}

/** The lines a reply may paint: no LOOK or MISSING row, no id, and never a bare occasion id on top. */
export function visibleReplyLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => !/^MISSING:/i.test(line) && !/^LOOK:/i.test(line))
    .map(scrubLine)
    .filter(Boolean)
    .filter((line) => !isOccasionLine(line));
}

/** The owned ids on a LOOK row, in order. */
export function lookRowIds(text: string, garments: readonly Garment[]): string[] {
  const m = text.match(/LOOK:\s*([^\n]+)/i);
  if (!m?.[1]) return [];
  const owned = new Set(garments.map((g) => g.id));
  return m[1]
    .split(/[,|\s]+/)
    .map((id) => id.trim())
    .filter((id) => id && owned.has(id));
}

/** A raw atlas block rather than prose: a LOOK row or an id anywhere, or an occasion id on top. */
export function looksLikeAtlasBlock(text: string): boolean {
  if (/LOOK:/i.test(text)) return true;
  if (new RegExp(GARMENT_ID.source, "i").test(text)) return true;
  const first = text.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
  return isOccasionLine(first);
}

/**
 * The dock reads the server value, including a JSON body.
 * A missing garment list must not throw the reply away.
 */
export async function stylistPayload(
  res: unknown,
): Promise<{ ok?: boolean; text?: string; error?: string; garmentIds?: string[]; occasion?: string; source?: "live" | "closet" }> {
  if (!res || typeof res !== "object") return { ok: false, error: NOT_IN_CLOSET };
  const row = res as {
    ok?: boolean;
    text?: unknown;
    error?: unknown;
    garmentIds?: unknown;
    occasion?: unknown;
    source?: unknown;
    json?: unknown;
  };
  if (typeof row.text === "string" || typeof row.error === "string" || Array.isArray(row.garmentIds)) {
    return {
      ok: row.ok,
      ...(typeof row.text === "string" ? { text: row.text } : {}),
      ...(typeof row.error === "string" ? { error: row.error } : {}),
      ...(Array.isArray(row.garmentIds) ? { garmentIds: row.garmentIds.filter((id): id is string => typeof id === "string") } : {}),
      ...(typeof row.occasion === "string" ? { occasion: row.occasion } : {}),
      ...(row.source === "live" || row.source === "closet" ? { source: row.source } : {}),
    };
  }
  if (typeof row.json === "function") {
    try {
      const body = await (row.json as () => Promise<unknown>)();
      return stylistPayload(body);
    } catch {
      return { ok: false, error: NOT_IN_CLOSET };
    }
  }
  return { ok: false, error: NOT_IN_CLOSET };
}

/** A 200 is a line. An unowned garment is the rejection, not an empty thread. */
export function replyFromStylistResult(
  res: { ok?: boolean; text?: string; error?: string; garmentIds?: string[] } | null | undefined,
  garments: readonly Garment[],
): { text: string; garmentIds: string[] } {
  const rawText = typeof res?.text === "string" ? res.text : "";
  const rawError = typeof res?.error === "string" ? res.error : "";
  const ids = (res?.garmentIds ?? []).filter(
    (id) => typeof id === "string" && garments.some((g) => g.id === id),
  );
  const accepted = rawText.trim() ? acceptStylistReply(rawText, garments) : null;
  if (accepted) {
    const resolve = (list: readonly string[]) =>
      list.map((id) => garments.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
    if (looksLikeAtlasBlock(rawText)) {
      /* A raw block becomes one sentence from its pieces: the sent ids, else the LOOK row. */
      let pieces = resolve(ids);
      if (!pieces.length) pieces = resolve(lookRowIds(rawText, garments));
      const sentence = pieces.length ? lookReply(pieces) : null;
      if (sentence) return { text: sentence, garmentIds: pieces.map((g) => g.id) };
      const scrubbed = visibleReplyLines(rawText).join("\n");
      if (scrubbed) return { text: scrubbed, garmentIds: ids };
      return { text: NOT_IN_CLOSET, garmentIds: [] };
    }
    const prose = stylistProse(rawText);
    if (prose && prose !== NOT_IN_CLOSET) return { text: prose, garmentIds: ids };
    const names = resolve(ids)
      .map((g) => speakPiece(g))
      .filter(Boolean);
    if (names.length) return { text: names.join(", "), garmentIds: ids };
  }
  const err = stylistProse(rawError);
  if (rawError.trim() && err && err !== NOT_IN_CLOSET) return { text: err, garmentIds: [] };
  return { text: NOT_IN_CLOSET, garmentIds: [] };
}

function piecesFrom(
  id: string,
  garments: readonly Garment[],
  looks: readonly ScreenLook[],
): Garment[] {
  const ids = looks.find((look) => look.id === id)?.garmentIds ?? screenGarments.get(id) ?? [];
  const out: Garment[] = [];
  for (const gid of ids) {
    const piece = garments.find((g) => g.id === gid);
    if (piece) out.push(piece);
  }
  return out;
}

function clause(pieces: readonly Garment[]): string | null {
  const top = pieces.find((g) => {
    const slot = slotOf(g);
    return slot === "top" || slot === "dress";
  });
  const bottom = pieces.find((g) => slotOf(g) === "bottom");
  const shoe = pieces.find((g) => slotOf(g) === "footwear");
  const layer = pieces.find((g) => slotOf(g) === "outerwear");
  const named = (g: Garment | undefined) => (g ? speakPiece(g) : "");
  if (!named(top) || !named(bottom) || !named(shoe)) {
    const fallback = pieces.map(speakPiece).filter(Boolean);
    return fallback.length ? fallback.join(", ") : null;
  }
  if (layer && named(layer)) {
    return `the ${named(layer)} over your ${named(top)} with the ${named(bottom)} and the ${named(shoe)}`;
  }
  return `your ${named(top)} with the ${named(bottom)} and the ${named(shoe)}`;
}

function holdClause(page: StylistPageContext): string {
  const bits = [labelOf("occasion", page.occasion), labelOf("season", page.season)].filter(Boolean);
  if (!bits.length) return "";
  if (bits.length === 1) return ` holds ${bits[0]}`;
  return ` holds ${bits[0]} and ${bits[1]}`;
}

/**
 * The winning look as a Wear sentence: one top, one bottom, one shoe, from
 * these pieces only. A jacket goes under. Never the page line.
 */
export function wearSentence(pieces: readonly Garment[]): string | null {
  const top = pieces.find((g) => {
    const slot = slotOf(g);
    return slot === "top" || slot === "dress";
  });
  const bottom = pieces.find((g) => slotOf(g) === "bottom");
  const shoe = pieces.find((g) => slotOf(g) === "footwear");
  const jacket = pieces.find((g) => slotOf(g) === "outerwear");
  const named = (g: Garment | undefined) => (g ? speakPiece(g) : "");
  if (!named(top) || !named(bottom) || !named(shoe)) return null;
  const wear = `Wear your ${named(top)} with the ${named(bottom)} and the ${named(shoe)}`;
  if (named(jacket)) return `${wear} under the ${named(jacket)}.`;
  return `${wear}.`;
}

/**
 * One look as one sentence. The Wear sentence when a top, bottom and shoe are there;
 * otherwise a short line naming the pieces. Never an occasion id, a technique line,
 * a LOOK or MISSING row, or a garment id. Null only with no pieces.
 */
export function lookReply(pieces: readonly Garment[]): string | null {
  const wear = wearSentence(pieces);
  if (wear) return wear;
  const names = pieces.map(speakPiece).filter(Boolean);
  if (!names.length) return null;
  if (names.length === 1) return `Wear your ${names[0]}.`;
  const rest = names.slice(1);
  const last = rest.pop()!;
  return rest.length
    ? `Wear your ${names[0]} with the ${rest.join(", the ")} and the ${last}.`
    : `Wear your ${names[0]} with the ${last}.`;
}

const TODAY_ASK =
  /\b(?:what(?:'s|s| is| should| do| can| could| would| will)?\s+(?:i|should i|do i|can i)?\s*(?:wear|put on)(?:\s+today|\s+this morning|\s+now)?|outfit\s+(?:for\s+)?today|today'?s\s+(?:outfit|look)|look\s+for\s+today|what(?:'s|s| is)\s+(?:my\s+)?(?:look|outfit)\s+(?:for\s+)?today|what(?:'s|s| is)\s+today'?s\s+(?:look|outfit)|dress\s+me\s+(?:for\s+)?today)\b/i;
const NAMES_A_PIECE =
  /\b(?:with|goes with|go with|under|over|pair|match|own|have|swap|change|switch|replace)\b|\bmy\s+[a-z]/i;

/**
 * A whole-outfit ask about today: "what should I wear today", "what do I wear",
 * "outfit for today", "today's outfit", "what's today's look". An ask that names a
 * piece or asks what goes with one is not this.
 */
export function isTodayOutfitAsk(text: string): boolean {
  const t = text.replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (!t) return false;
  /* A brief word (dinner, a meeting, the weekend, a weekday name) is a brief, not today's drop. */
  if (BRIEF_OCCASION_WORDS.test(t)) return false;
  if (!TODAY_ASK.test(t)) return false;
  return !NAMES_A_PIECE.test(t);
}

export type TodayAnswer = { text: string; garmentIds: string[]; occasion: Occasion };

function wearLine(pieces: readonly Garment[]): string {
  return lookReply(pieces) ?? "Nothing in this closet dresses today.";
}

/**
 * Today's look, as a Wear sentence. The drop when it is dated today and holds two or
 * more owned pieces; otherwise one look composed from the real rack for today's occasion.
 * Never a refusal, never a raw block, never a LOOK line.
 */
export function answerTodayAsk(input: {
  drop: DailyDrop | null | undefined;
  garments: readonly Garment[];
  /** The wear journal and the memory-only week row: with the drop, what the Today page shows. */
  journal?: TodayLookState["journal"];
  thisWeek?: TodayLookState["thisWeek"];
  /** The day's bucket, as the page hands it (today-look.ts). */
  season?: TodayLookState["season"];
  today?: string;
  taste?: TasteMemory;
  weatherF?: number;
}): TodayAnswer {
  const today = input.today ?? todayNY();
  const owned = input.garments.filter((g) => !g.archived);
  const occasion = todayOccasion(input.drop, today);
  /* The look on the Today page (today-look.ts), not a fresh roll. */
  const pieces = todayLookPieces(
    {
      drop: input.drop,
      journal: input.journal,
      thisWeek: input.thisWeek,
      garments: owned,
      taste: input.taste,
      season: input.season,
    },
    today,
  );
  if (pieces.length >= 2) {
    return { text: wearLine(pieces), garmentIds: pieces.map((g) => g.id), occasion };
  }
  const rolled = composeAtlasLook({
    garments: [...owned],
    prompt: "",
    occasion,
    taste: input.taste ?? emptyTaste(),
    ...(typeof input.weatherF === "number" && Number.isFinite(input.weatherF) ? { weatherF: input.weatherF } : {}),
  });
  const composed = rolled.garmentIds
    .map((id) => owned.find((g) => g.id === id))
    .filter((g): g is Garment => Boolean(g));
  return { text: wearLine(composed), garmentIds: composed.map((g) => g.id), occasion };
}

const ADVICE_ASK = /\b(?:how (?:do|can|should|would) i|how to|best way to|tips? (?:for|on))\b/i;
const CARE_WORD = /\b(?:care|clean|cleaning|protect|waterproof|polish|store|wash|rain|wet)\b/i;
/* "looking" is not "look": \blooks?\b stops at the s. */
const DRESS_WORD = /\b(?:wear|wearing|outfit|looks?|swap|change|switch|replace)\b/i;

/**
 * A how or care question that is not a dressing ask: "How do I keep suede shoes looking
 * good in the rain?". It passes the page and goes to the server with nothing locked.
 */
export function isAdviceAsk(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (DRESS_WORD.test(t)) return false;
  return ADVICE_ASK.test(t) || CARE_WORD.test(t);
}

const ABOUT_TODAY = /\b(?:today'?s?|this look|the look|today's look)\b/i;

/** An ask that says "this look" or "today": the base is Today's look, whatever was answered last. */
export function asksAboutToday(text: string): boolean {
  return ABOUT_TODAY.test(text);
}

/**
 * The look a swap edits: Today's look when the ask says so (todayIds, else the drop dated
 * today); otherwise the last stylist look of this session, else the first look on this page,
 * else Today's. Owned ids only; empty when none holds two.
 */
export function swapBaseIds(input: {
  previousIds?: readonly string[] | null;
  page?: StylistPageContext;
  looks?: readonly ScreenLook[];
  drop?: { date: string; garmentIds: readonly string[] } | null;
  /** Today's look as the page shows it (todayLookIds). Preferred over the raw drop. */
  todayIds?: readonly string[] | null;
  /** The ask names today or this look: Today's ids lead the candidates. */
  aboutToday?: boolean;
  garments: readonly Garment[];
  today?: string;
}): string[] {
  const owned = new Set(input.garments.filter((g) => !g.archived).map((g) => g.id));
  const keep = (ids: readonly string[] | null | undefined) => (ids ?? []).filter((id) => owned.has(id));
  const page = input.page ?? readStylistPage();
  const today = input.today ?? todayNY();
  const todays = input.todayIds?.length ? input.todayIds : input.drop?.date === today ? input.drop.garmentIds : [];
  const rest: (readonly string[] | null | undefined)[] = [
    input.previousIds,
    (input.looks ?? rememberedLooks(page))[0]?.garmentIds,
  ];
  const candidates = input.aboutToday ? [todays, ...rest] : [...rest, todays];
  for (const ids of candidates) {
    const held = keep(ids);
    if (held.length >= 2) return held;
  }
  return [];
}

/** A question about the looks on this page, not a request to dress a piece. */
function asksAboutOnScreenLooks(prompt: string): boolean {
  return /\blooks?\b/i.test(prompt) || /\b(?:this page|on screen)\b/i.test(prompt);
}

/** The occasion words of a brief. Shared with isTodayOutfitAsk so the two lists cannot drift. */
const BRIEF_OCCASION_WORDS =
  /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|dinner|meeting|boards?|client|travel|weekend|comfy)\b/i;
const BRIEF_WORDS = new RegExp(`${BRIEF_OCCASION_WORDS.source}|\\boutfit\\b`, "i");

/**
 * A brief is a request to dress him: a weekday or an occasion word, and not
 * a question about the strongest look, this page, or what is on screen.
 */
function isBrief(prompt: string): boolean {
  if (/\bstrongest\b/i.test(prompt)) return false;
  if (asksAboutOnScreenLooks(prompt)) return false;
  return BRIEF_WORDS.test(prompt);
}

/**
 * A brief dresses him in an existing occasion. Dinner outranks the day
 * words; meeting, boards, or client without dinner is out; a bare weekday
 * is weekday.
 */
export function briefOccasion(prompt: string): Occasion | null {
  if (!isBrief(prompt)) return null;
  if (/\bdinner\b/i.test(prompt)) return "out";
  if (/\b(?:meeting|boards?|client)\b/i.test(prompt)) return "out";
  if (/\bweekend\b/i.test(prompt)) return "weekend";
  if (/\bcomfy\b/i.test(prompt)) return "comfy";
  if (/\btravel\b/i.test(prompt)) return "travel";
  return "weekday";
}

/**
 * The brief as one line: the lead, then the rolled pieces as a Wear
 * sentence, jacket under at the end. Null when the closet cannot dress a
 * top, a bottom, and a shoe.
 */
export function briefLine(prompt: string, pieces: readonly Garment[]): string | null {
  const wear = wearSentence(pieces);
  if (!wear) return null;
  const dinner = /\bdinner\b/i.test(prompt);
  const meeting = /\b(?:meeting|boards?|client)\b/i.test(prompt);
  const weekday = prompt.match(
    /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
  );
  const lead = dinner && meeting
    ? "Boards, then dinner."
    : dinner
      ? "Dinner."
      : meeting
        ? "For the meeting."
        : weekday
          ? `${weekday[0][0]!.toUpperCase()}${weekday[0].slice(1).toLowerCase()}.`
          : `${labelOf("occasion", briefOccasion(prompt) ?? "weekday")}.`;
  return `${lead} ${wear}`;
}

export function formatStrongest(
  index: number,
  pieces: readonly Garment[],
  page: StylistPageContext,
): string | null {
  const body = clause(pieces);
  if (!body) return null;
  const ord = ORDINALS[index] ?? `look ${index + 1}`;
  const weather =
    page.route === "today" && finite(page.weatherF) !== undefined ? `, at ${page.weatherF}°` : "";
  return `The ${ord} look is the strongest: ${body}${holdClause(page)}${weather}.`;
}

function chipSentence(page: StylistPageContext): string | null {
  const bits = [
    labelOf("occasion", page.occasion),
    labelOf("season", page.season),
    page.color ?? "",
  ].filter(Boolean);
  if (!bits.length) return null;
  const list =
    bits.length === 1 ? bits[0] : `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}`;
  return `${list} ${bits.length === 1 ? "is" : "are"} on. Nothing is on screen.`;
}

function pageRules(page: StylistPageContext): RuleCtx {
  return {
    house: null,
    occasion: (page.occasion as Occasion) || "weekday",
    season: (page.season as Season) || "fall",
    color: page.color ?? null,
  };
}

function safePasses(pieces: Garment[], page: StylistPageContext): boolean {
  try {
    return passesRules(pieces, pageRules(page)).pass;
  } catch {
    return false;
  }
}

/** The first look on the page, in screen order, that passes the rules; -1 when none does. */
function rankIndex(
  rows: { pieces: Garment[] }[],
  page: StylistPageContext,
): number {
  return rows.findIndex((row) => Boolean(clause(row.pieces)) && !clashes(row.pieces) && safePasses(row.pieces, page));
}

function bySlot(pool: readonly Garment[], slot: "top" | "bottom" | "footwear" | "outerwear"): Garment[] {
  return pool.filter((g) => {
    const s = slotOf(g);
    if (slot === "top") return s === "top" || s === "dress";
    return s === slot;
  });
}

/** A seeded draw order by rotation weight (draw.ts) for a piece's mates: the day, the piece, the closet. */
function drawnBySlot(pool: readonly Garment[], slot: "top" | "bottom" | "footwear" | "outerwear", seedKey: string, today = todayNY()): Garment[] {
  const ctx: WeightCtx = { today };
  const rng = rngFromSalt(drawSeed(today, `stylist:mates:${seedKey}:${slot}`, liveIdsKey([...pool])));
  return drawOrder(bySlot(pool, slot), (g) => Math.max(pieceWeight(g, ctx), Number.MIN_VALUE), rng);
}

/** The mates of an open piece: the first rule-passing core among partners drawn by rotation weight. */
function matesFor(open: Garment, pool: readonly Garment[], page: StylistPageContext): Garment[] {
  const rest = pool.filter((g) => g.id !== open.id);
  const openSlot = slotOf(open);
  const tops = openSlot === "top" || openSlot === "dress" ? [open] : drawnBySlot(rest, "top", open.id).slice(0, 6);
  const bottoms = openSlot === "bottom" ? [open] : drawnBySlot(rest, "bottom", open.id).slice(0, 6);
  const shoes = openSlot === "footwear" ? [open] : drawnBySlot(rest, "footwear", open.id).slice(0, 6);
  let tries = 0;
  for (const top of tops) {
    for (const bottom of bottoms) {
      for (const shoe of shoes) {
        if (++tries > 96) return [];
        const pieces = [top, bottom, shoe].filter((g, i, all) => all.findIndex((x) => x.id === g.id) === i);
        if (pieces.length < 3 || clashes(pieces)) continue;
        if (!safePasses(pieces, page)) continue;
        return pieces.filter((g) => g.id !== open.id);
      }
    }
  }
  return [];
}

function betterThan(open: Garment, chosen: Garment, pool: readonly Garment[]): Garment | null {
  const slot = slotOf(chosen);
  const want =
    slot === "top" || slot === "dress"
      ? "top"
      : slot === "bottom" || slot === "footwear" || slot === "outerwear"
        ? slot
        : null;
  if (!want) return null;
  for (const cand of drawnBySlot(pool, want, `${open.id}:${chosen.id}`)) {
    if (cand.id === chosen.id || cand.id === open.id) continue;
    if (clashes([open, cand])) continue;
    return cand;
  }
  return null;
}

function openSentence(
  open: Garment,
  pool: readonly Garment[],
  page: StylistPageContext,
  chosen?: Garment,
): string {
  const lead = speakPiece(open);
  const title = lead ? `The ${lead}` : "This piece";
  if (chosen && chosen.id !== open.id && clashes([open, chosen])) {
    const better = betterThan(open, chosen, pool);
    const named = better ? speakPiece(better) : "";
    const tail = named ? ` Better: ${named}.` : "";
    return `${title} does not go with the ${speakPiece(chosen) || "piece already chosen"}.${tail}`;
  }
  const mates = matesFor(open, pool, page).map(speakPiece).filter(Boolean);
  if (!mates.length) return `${title} does not go with the other pieces in this closet.`;
  if (mates.length === 1) return `${title} goes with your ${mates[0]}.`;
  const last = mates[mates.length - 1];
  const rest = mates.slice(0, -1).map((name, i) => (i === 0 ? name : `the ${name}`));
  return `${title} goes with your ${rest.join(", ")}, and the ${last}.`;
}

export function screenSentence(
  page: StylistPageContext,
  garments: readonly Garment[],
  looks: readonly ScreenLook[] = rememberedLooks(page),
  chosenId?: string,
): string {
  if (page.openGarmentId) {
    const open = garments.find((g) => g.id === page.openGarmentId);
    if (!open) return "This piece does not go with the other pieces in this closet.";
    const chosen = chosenId ? garments.find((g) => g.id === chosenId) : undefined;
    return openSentence(open, garments, page, chosen);
  }
  const rows = page.onScreenLookIds.map((id) => ({
    id,
    pieces: piecesFrom(id, garments, looks),
  }));
  if (page.onScreenLookIds.length) {
    const index = rankIndex(rows, page);
    const line = index >= 0 ? formatStrongest(index, rows[index]!.pieces, page) : null;
    if (line && acceptStylistReply(line, garments)) return line;
    if (page.route === "lookbook" || page.route === "stylist") {
      const chips = chipSentence(page);
      if (chips) return chips.replace("Nothing is on screen.", "None of these looks holds them.");
    }
    if (line) return line;
    return "Watching this page.";
  }
  if ((page.route === "lookbook" || page.route === "stylist") && page.onScreenLookIds.length === 0) {
    const chips = chipSentence(page);
    if (chips) return chips;
  }
  return "Watching this page.";
}

function namedInPrompt(prompt: string, garments: readonly Garment[]): Garment[] {
  const text = prompt.toLowerCase();
  return garments.filter((g) => {
    const name = g.name.trim().toLowerCase();
    if (name.length > 2 && text.includes(name)) return true;
    const spoken = speakPiece(g).toLowerCase();
    return spoken.length > 2 && text.includes(spoken);
  });
}

export type PageAnswer =
  | { kind: "pass" }
  | { kind: "reject" }
  | { kind: "answer"; text: string; garmentIds: string[] };

/** Answer from the looks on the page only: the first that passes the rules. An unowned garment is refused. */
export function answerAsked(input: {
  prompt: string;
  page?: StylistPageContext;
  garments: readonly Garment[];
  looks?: readonly ScreenLook[];
  modelText?: string;
}): PageAnswer {
  const page = input.page ?? readStylistPage();
  const garments = input.garments;
  if (input.modelText && !acceptStylistReply(input.modelText, garments)) return { kind: "reject" };
  if (promptInventsGarment(input.prompt, garments)) return { kind: "reject" };
  if (isBrief(input.prompt)) return { kind: "pass" };
  if (isAdviceAsk(input.prompt)) return { kind: "pass" };
  const looks = (input.looks ?? rememberedLooks(page)).filter((look) =>
    page.onScreenLookIds.includes(look.id),
  );
  if (page.onScreenLookIds.length) {
    const wanted = namedInPrompt(input.prompt, garments);
    const rows = page.onScreenLookIds.map((id) => ({
      id,
      pieces: piecesFrom(id, garments, looks),
    }));
    const pool = wanted.length
      ? rows.filter((row) => wanted.every((g) => row.pieces.some((piece) => piece.id === g.id)))
      : rows;
    if (wanted.length && !pool.length) {
      /* An owned piece that is off this page: the page cannot answer, the dress branch can. */
      if (asksAboutOnScreenLooks(input.prompt)) {
        return { kind: "answer", text: "That piece is not in the looks on this page.", garmentIds: [] };
      }
      return { kind: "pass" };
    }
    const index = rankIndex(pool, page);
    if (index < 0) {
      return { kind: "answer", text: "None of these looks holds them.", garmentIds: [] };
    }
    const winner = pool[index]!;
    const ids = winner.pieces.map((g) => g.id);
    const wear = wearSentence(winner.pieces);
    const accepted = wear ? acceptStylistReply(wear, garments) : null;
    if (accepted) return { kind: "answer", text: accepted, garmentIds: ids };
    const names = winner.pieces.map(speakPiece).filter(Boolean);
    return {
      kind: "answer",
      text: names.length ? names.join(" · ") : "None of these looks holds them.",
      garmentIds: ids,
    };
  }
  if (page.openGarmentId) {
    const open = garments.find((g) => g.id === page.openGarmentId);
    const named = namedInPrompt(input.prompt, garments).find((g) => g.id !== page.openGarmentId);
    if (!open) {
      return {
        kind: "answer",
        text: "This piece does not go with the other pieces in this closet.",
        garmentIds: [],
      };
    }
    const text = openSentence(open, garments, page, named);
    return { kind: "answer", text, garmentIds: [] };
  }
  if (asksAboutOnScreenLooks(input.prompt)) {
    return { kind: "answer", text: "Nothing is on screen.", garmentIds: [] };
  }
  return { kind: "pass" };
}

export function pageNotes(page: StylistPageContext | undefined): string {
  if (!page) return "";
  const lines = [`Page: ${page.route}`];
  if (page.occasion) lines.push(`Occasion: ${page.occasion}`);
  if (page.season) lines.push(`Season: ${page.season}`);
  if (page.color) lines.push(`Color: ${page.color}`);
  if (page.openGarmentId) lines.push(`Open piece: ${page.openGarmentId}`);
  if (page.onScreenLookIds.length) lines.push(`On screen: ${page.onScreenLookIds.join(",")}`);
  lines.push(
    "Answer only from the looks listed as On screen. Do not answer about a look that is not listed. Do not invent a piece. Do not name a house or a brand. Do not tell him to buy. Do not say anything goes. If no temperature is listed, do not invent one.",
  );
  return lines.join("\n");
}
