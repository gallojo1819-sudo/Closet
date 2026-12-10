/**
 * Jacket classification and hits. Plate rows stay as filed.
 * Joe's jacket exceptions live on the detector behavior, not in the approved JSON.
 * Shearling g_wwy9b2pusds3 is outside the brown-suede cap.
 * Cuts marked confirm are guesses until Joe says otherwise.
 */
import { codeOf, fwCodes, jacketDefaults, profileKey, supersededHit } from "../detectors/behavior.ts";
import { approvedProfile, HOUSE_BY_CODE } from "../house-profiles/load.ts";
import {
  blob,
  hasText,
  matchSpec,
  plateMemo,
  plateStampOf,
  slotOfPlate,
  type Plate,
} from "../house-profiles/evaluate.ts";
import { isStyleFamily } from "../style-family.ts";
import { WEATHER_THRESHOLDS } from "../weather-core.ts";
import { casualCover, sportCoatPiece } from "../outfit-rules.ts";
import { oversizedOf } from "./oversized.ts";
import { dominant, wash } from "./rules.ts";
import classFile from "./data/2026-09-30-jacket-classification.json" with { type: "json" };
import jacketRules from "./data/2026-09-30-jacket-rules.json" with { type: "json" };
import stylistRules from "./data/2026-09-30-proposed-stylist-rules.json" with { type: "json" };

export type JacketClass =
  | "sport_coat_soft"
  | "sport_coat_structured"
  | "casual"
  | "coat"
  | "mid"
  | null;

export type JacketCut = "tailored" | "roomy" | "waist" | "close_light" | null;
export type JacketWeight = "heavy" | "mid" | "light" | null;

export type JacketInfo = {
  class: JacketClass;
  cut: JacketCut;
  weight: JacketWeight;
  seasons: string[];
  formality: number | null;
  overChunky: boolean;
  suedeFamily: boolean;
  confirm: boolean;
  outerEligible: boolean;
  countsAsJacket: boolean;
};

export type JacketHit = { id: string; severity: "hard" | "soft"; delta: number; why: string };

export type JacketConditions = {
  wet?: boolean;
  windy?: boolean;
};

export type JacketCtx = {
  occasion: string;
  season: string;
  house?: string | null;
  tempF?: number;
  /** Frozen daily high. The warm-shearling demote reads this, not the live degree. */
  highF?: number;
  wet?: boolean;
  windy?: boolean;
};

type Spec = {
  or?: Spec[];
  any?: string[];
  none?: string[];
  slot?: string;
  warmth_min?: number;
  warmth_max?: number;
  fit_any?: string[];
  fit_none?: string[];
  [k: string]: unknown;
};

type ClassPlate = {
  id: string;
  name?: string;
  class?: string;
  subclass?: string;
  cut?: string;
  weight?: string;
  seasons?: string[];
  formality?: number;
  over_chunky_knit_ok?: string;
  counts_as_jacket?: boolean;
  brown_suede_family?: boolean;
  houses_after?: string[];
};

type AddRow = {
  id?: string;
  house?: string;
  type?: string;
  add_joe_plate_ids?: { id: string; seasons?: string[] }[];
};

const CLASS_PLATES = classFile.plates as ClassPlate[];
const BY_ID = new Map(CLASS_PLATES.map((p) => [p.id, p]));
const JSIG = jacketRules.shared_signals as Record<string, Spec>;
const SSIG = stylistRules.shared_signals as Record<string, Spec>;
const ADDS = jacketRules.per_house_additions as AddRow[];

export const CUT_CONFIRM = [
  "g_3qjmw7n4wj2a",
  "g_5gfabeezh485",
  "g_x4adkv9zu9yu",
  "g_py2swfwot1ed",
] as const;
const CONFIRM = new Set<string>(CUT_CONFIRM);

export const SUEDE_FAMILY = ["g_1pg9y05mlkek", "g_py2swfwot1ed", "g_8od90wk1sl9k"] as const;
const SUEDE = new Set<string>(SUEDE_FAMILY);

/** Not in the brown-suede cap. */
export const SHEARLING_BOMBER = "g_wwy9b2pusds3";
/** The other shearling, filed as denim: the name still says shearling. */
const SHEARLING_PLAID = "g_491tzu2suiv7";
const SHEARLING_IDS = new Set<string>([SHEARLING_BOMBER, SHEARLING_PLAID]);
/**
 * Knits and fleeces filed as outerwear. They are a layer, never the jacket a cold or wet day
 * asks for. The ids are Joe's misfiles; the words cover anyone else's.
 */
const KNIT_LAYER_IDS = new Set<string>(["g_xc4gr022xmvm", "g_k0mfejxiu5f8", "g_hhbz4ghpjmd1", "g_j2id379jo424"]);
const OVERSHIRT = "g_v7uvadckh79p";
/** The dark brown button-up shirt: worn open over another top it is the jacket (Joe, Oct 15 2026). */
export const BROWN_BUTTON_UP = "g_ap5v0s67pg9d";
/**
 * Dual pieces: a top on its own, the outer layer when another top is under it. slotPieces
 * seats one as `outer` when a top is present, and in that role it counts as the jacket the
 * day asks for (JKT-COV-1).
 */
export const OUTER_ELIGIBLE: readonly string[] = [OVERSHIRT, BROWN_BUTTON_UP];
const OUTER_ELIGIBLE_SET = new Set<string>(OUTER_ELIGIBLE);

/** Code overlays from the detector. Not written into the approved profiles. */
export const JACKET_DEFAULTS: Record<string, { id: string; seasons?: string[] }[]> = jacketDefaults();

const NONE: JacketInfo = {
  class: null,
  cut: null,
  weight: null,
  seasons: [],
  formality: null,
  overChunky: false,
  suedeFamily: false,
  confirm: false,
  outerEligible: false,
  countsAsJacket: false,
};

export function houseCode(house?: string | null): string {
  return codeOf(house);
}

function matchExt(g: Plate, spec: Spec | undefined): boolean {
  if (!spec) return false;
  if (spec.or?.length) return spec.or.some((s) => matchExt(g, s));
  if (!matchSpec(g, spec)) return false;
  if (typeof spec.warmth_min === "number" && (g.warmth ?? 0) < spec.warmth_min) return false;
  if (typeof spec.warmth_max === "number" && (g.warmth ?? 0) > spec.warmth_max) return false;
  const fit = (g.fit ?? "").toLowerCase();
  if (spec.fit_none?.length && spec.fit_none.includes(fit)) return false;
  if (spec.fit_any?.length && !spec.fit_any.includes(fit)) return false;
  return true;
}

const JSIG_MEMO = new WeakMap<Plate, { stamp: string; map: Map<string, Map<string, boolean>> }>();

function plateStamp(g: Plate): string {
  return plateStampOf(g, buildStamp);
}

function buildStamp(g: Plate): string {
  return [
    g.category ?? "",
    g.name ?? "",
    g.subtype ?? "",
    g.material ?? "",
    g.brand ?? "",
    g.fit ?? "",
    g.warmth ?? "",
    (g.colors ?? []).join(","),
  ].join("|");
}

function jsig(g: Plate | undefined, id: string, worn: string): boolean {
  if (!g) return false;
  const stamp = plateStamp(g);
  let box = JSIG_MEMO.get(g);
  if (!box || box.stamp !== stamp) {
    box = { stamp, map: new Map() };
    JSIG_MEMO.set(g, box);
  }
  let byId = box.map.get(worn);
  if (!byId) {
    byId = new Map();
    box.map.set(worn, byId);
  }
  const prev = byId.get(id);
  if (prev !== undefined) return prev;
  let val = false;
  if (id === "denim_white_or_striped") val = whiteOrStriped(g);
  else {
    const spec = JSIG[id] ?? SSIG[id];
    if (spec && !(spec.slot && spec.slot !== "any" && spec.slot !== worn)) val = matchExt(g, spec);
  }
  byId.set(id, val);
  return val;
}

/**
 * Ecru or mid-wash clean jeans: a denim bottom that is not white, striped, distressed or a
 * lounge pant, in the ecru (0) or mid (2) wash. With a sport coat these are JKT-LAY-3's soft
 * case (Joe, 2026-10-18: jeans can go with a blazer sometimes if it works): they pass the rules
 * and draw at JEANS_BLAZER_ODDS (draw.ts).
 */
export function knitLoungeBottom(g: Plate): boolean {
  return jsig(g, "knit_lounge_pant", "bottom");
}

export function frayedBottom(g: Plate): boolean {
  return jsig(g, "distressed_or_frayed", "bottom");
}

export function ecruOrMidJeans(g: Plate): boolean {
  if (!jsig(g, "denim_bottom", "bottom")) return false;
  if (whiteOrStriped(g) || jsig(g, "distressed_or_frayed", "bottom") || jsig(g, "knit_lounge_pant", "bottom")) return false;
  const w = wash(g);
  return w === 0 || w === 2;
}

/** A look whose outer is a sport coat or blazer over ecru or mid-wash clean jeans. */
export function jeansWithBlazer(pieces: Plate[]): boolean {
  const ps = slotPieces(pieces);
  const coat = [ps.outer, ps.mid].find((g) => g && sportCoat(g));
  const bottom = ps.bottom;
  if (!coat || !bottom) return false;
  const cls = jacketInfo(coat).class;
  if (cls !== "sport_coat_soft" && cls !== "sport_coat_structured") return false;
  return ecruOrMidJeans(bottom);
}

function whiteOrStriped(g: Plate): boolean {
  if (!jsig(g, "denim_bottom", "bottom")) return false;
  if (hasText(blob(g), ["stripe", "striped", "white"])) return true;
  return dominant(g) === "white";
}

function classFromRow(row: ClassPlate): JacketClass {
  const c = row.class ?? "";
  if (c.startsWith("MID")) return "mid";
  if (c.startsWith("a)")) {
    const sub = (row.subclass ?? "").toLowerCase();
    // "unstructured" contains the letters of "structured".
    const structured = sub.includes("structured") && !sub.includes("unstructured");
    if (structured || row.formality === 5) return "sport_coat_structured";
    return "sport_coat_soft";
  }
  if (c.includes("coat") && !c.includes("casual") && !c.startsWith("b)")) return "coat";
  if (c.startsWith("b)") || c.includes("casual")) return "casual";
  return "casual";
}

function fromRow(row: ClassPlate): JacketInfo {
  const cls = classFromRow(row);
  const cut = (row.cut || null) as JacketCut;
  const weight = (row.weight === "heavy" || row.weight === "mid" || row.weight === "light" ? row.weight : null) as JacketWeight;
  return {
    class: cls,
    cut: cls === "mid" ? null : cut,
    weight,
    seasons: row.seasons ?? [],
    formality: typeof row.formality === "number" ? row.formality : null,
    overChunky: String(row.over_chunky_knit_ok ?? "").startsWith("yes"),
    suedeFamily: Boolean(row.brown_suede_family),
    confirm: CONFIRM.has(row.id),
    outerEligible: OUTER_ELIGIBLE_SET.has(row.id),
    countsAsJacket: cls !== "mid" && row.counts_as_jacket !== false,
  };
}

/** A dual piece with no classification row: a light casual layer that counts as the jacket when it sits as the outer. */
const DUAL_LAYER: JacketInfo = {
  class: "casual",
  cut: "close_light",
  weight: "light",
  seasons: ["spring", "summer", "fall", "winter"],
  formality: 2,
  overChunky: false,
  suedeFamily: false,
  confirm: false,
  outerEligible: true,
  countsAsJacket: true,
};

/** Name or subtype, never an id, so any closet's Harrington classifies the same. */
function harringtonPiece(g: Plate): boolean {
  return /harrington/i.test(`${g.name ?? ""} ${g.subtype ?? ""}`);
}

function heuristicFormality(g: Plate, cls: JacketClass): number {
  if (cls === "sport_coat_structured") return 5;
  if (cls === "sport_coat_soft" || cls === "coat") return 4;
  if (harringtonPiece(g)) return 2;
  const b = blob(g);
  if (hasText(b, ["toggle", "parka", "fleece", "vest"])) return 1;
  if (hasText(b, ["suede", "leather", "corduroy", "plaid", "shearling", "sherpa"])) return 3;
  return 2;
}

function heuristicWeight(g: Plate, cls: JacketClass): JacketWeight {
  if (harringtonPiece(g)) return "light";
  const b = blob(g);
  if ((g.warmth ?? 0) >= 4 || hasText(b, ["shearling", "sherpa", "parka", "overcoat"])) return "heavy";
  if ((g.warmth ?? 0) <= 2 || hasText(b, ["trucker", "overshirt", "zip blouson", "linen", "mint"])) return "light";
  if (cls?.startsWith("sport_coat") && (g.material ?? "").toLowerCase().includes("wool")) return "mid";
  return "mid";
}

function fromHeuristic(g: Plate): JacketInfo {
  if (OUTER_ELIGIBLE_SET.has(g.id)) return DUAL_LAYER;
  const tailored = jsig(g, "tailored", "outer");
  const coat = jsig(g, "outer_coat", "outer");
  const mid = jsig(g, "mid_layer", "any") && (g.category === "outerwear" || slotOfPlate(g) === "mid" || slotOfPlate(g) === "outer");
  const named = hasText(blob(g), ["jacket", "blazer", "bomber", "parka", "overshirt", "coat"]) || harringtonPiece(g);
  // A hoodie or fleece filed as outerwear is not a jacket. Classification plates override this.
  if (!named && hasText(blob(g), ["hoodie", "sweatshirt", "cardigan", "fleece"])) return NONE;
  if (!tailored && !coat && !mid && !named && g.category !== "outerwear") return NONE;
  let cls: JacketClass = "casual";
  if (mid && !tailored) cls = "mid";
  else if (tailored) {
    const structured = jsig(g, "tailored_structured", "outer");
    const soft = jsig(g, "tailored_soft", "outer");
    cls = structured && !soft ? "sport_coat_structured" : "sport_coat_soft";
  } else if (coat) cls = "coat";
  let cut: JacketCut = null;
  if (cls?.startsWith("sport_coat")) cut = "tailored";
  else if (cls === "mid") cut = null;
  else if (harringtonPiece(g)) cut = "waist";
  else if (jsig(g, "roomy_casual_jacket", "outer")) cut = "roomy";
  else if (jsig(g, "waist_casual_jacket", "outer")) cut = "waist";
  else if (jsig(g, "close_light_jacket", "outer") || (g.warmth ?? 3) <= 2) cut = "close_light";
  else cut = "roomy";
  return {
    class: cls,
    cut,
    weight: cls === "mid" ? heuristicWeight(g, cls) : heuristicWeight(g, cls),
    seasons: ["spring", "summer", "fall", "winter"],
    formality: cls === "mid" ? null : heuristicFormality(g, cls),
    overChunky: cut === "roomy",
    suedeFamily: SUEDE.has(g.id),
    confirm: CONFIRM.has(g.id),
    outerEligible: OUTER_ELIGIBLE_SET.has(g.id),
    countsAsJacket: cls !== "mid" && cls !== null,
  };
}

const ROW_INFO = new Map<string, JacketInfo>();
const INFO_MEMO = new WeakMap<Plate, { stamp: string; info: JacketInfo }>();

export function jacketInfo(g: Plate): JacketInfo {
  const row = BY_ID.get(g.id);
  if (row) {
    let info = ROW_INFO.get(g.id);
    if (!info) {
      info = fromRow(row);
      ROW_INFO.set(g.id, info);
    }
    return info;
  }
  const stamp = plateStamp(g);
  const hit = INFO_MEMO.get(g);
  if (hit && hit.stamp === stamp) return hit.info;
  const info = fromHeuristic(g);
  INFO_MEMO.set(g, { stamp, info });
  return info;
}

/** Classification wins over the stored category. Null means no override. */
export function wearSlot(g: Plate): "top" | "mid" | "outer" | "bottom" | "shoe" | null {
  const info = jacketInfo(g);
  if (info.outerEligible) return "top";
  if (info.class === "mid") return "mid";
  if (
    info.class === "sport_coat_soft" ||
    info.class === "sport_coat_structured" ||
    info.class === "casual" ||
    info.class === "coat"
  ) {
    return "outer";
  }
  return null;
}

export function slotPieces(pieces: Plate[]): Partial<Record<string, Plate>> {
  const ps: Partial<Record<string, Plate>> = {};
  const dual: Plate[] = [];
  const put = (s: string, g: Plate) => {
    if (!ps[s]) {
      ps[s] = g;
      return;
    }
    if ((s === "top" || s === "outer") && !ps.mid) ps.mid = g;
  };
  for (const g of pieces) {
    const info = jacketInfo(g);
    if (info.outerEligible) {
      dual.push(g);
      continue;
    }
    put(wearSlot(g) ?? slotOfPlate(g), g);
  }
  for (const g of dual) {
    if (ps.top && !ps.outer) ps.outer = g;
    else if (!ps.top) ps.top = g;
    else if (!ps.mid) ps.mid = g;
  }
  /* A blazer under a casual outer is the mid. Only looks that already hold two upper layers can be that stack. */
  if (ps.outer && ps.mid) {
    const cover = casualCover(ps.outer) ? ps.outer : casualCover(ps.mid) ? ps.mid : undefined;
    const coat =
      sportCoat(ps.outer) || sportCoatPiece(ps.outer) ? ps.outer : sportCoat(ps.mid) || sportCoatPiece(ps.mid) ? ps.mid : undefined;
    if (cover && coat && cover.id !== coat.id) {
      ps.outer = cover;
      ps.mid = coat;
    }
  }
  return ps;
}

/** A blazer or sport coat worn under a field, chore, suede, shearling, toggle or wool plaid jacket. */
export function blazerUnderCover(pieces: readonly Plate[]): boolean {
  const cover = pieces.find((g) => casualCover(g));
  const coat = pieces.find((g) => sportCoat(g) || sportCoatPiece(g));
  return Boolean(cover && coat && cover.id !== coat.id);
}

function plateText(g: Plate): string {
  return `${g.material ?? ""} ${g.subtype ?? ""} ${g.name ?? ""}`.toLowerCase();
}

/** A knit or fleece, including one filed under outerwear. Not a jacket. */
function knitOrFleeceLayer(g: Plate): boolean {
  if (KNIT_LAYER_IDS.has(g.id)) return true;
  const subtype = (g.subtype ?? "").toLowerCase();
  const material = (g.material ?? "").toLowerCase();
  if (/fleece|cardigan/.test(subtype) || /fleece/.test(material)) return true;
  if (/\bknit\b/.test(material) || /\bknit\b/.test(subtype)) return true;
  if (/zip(?:-|\s)?sweater/.test(subtype)) return true;
  return false;
}

function suedeOrShearling(g: Plate): boolean {
  if (SUEDE.has(g.id) || SHEARLING_IDS.has(g.id)) return true;
  return /suede|shearling|sherpa/.test(plateText(g));
}

function shearlingOuter(g: Plate): boolean {
  if (SHEARLING_IDS.has(g.id)) return true;
  return /shearling|sherpa/.test(plateText(g));
}

/** Suede shoes: the material or the name says suede. Leather does not. */
function suedeFootwear(g: Plate): boolean {
  const material = (g.material ?? "").toLowerCase();
  const name = (g.name ?? "").toLowerCase();
  return material.includes("suede") || name.includes("suede");
}

export function countsAsOuter(g: Plate | undefined): boolean {
  if (!g || knitOrFleeceLayer(g)) return false;
  const info = jacketInfo(g);
  return Boolean(info.countsAsJacket && info.class && info.class !== "mid");
}

/** One season colder, for the wind gate only. Summer stays summer. Winter stays winter. */
function stepColder(season: string): string {
  if (season === "spring") return "fall";
  if (season === "fall") return "winter";
  return season;
}

type IdSeason = { id: string; seasons?: string[] };

function approvedIds(code: string): IdSeason[] {
  const key = HOUSE_BY_CODE[code] ?? profileKey(code) ?? code;
  const profile = approvedProfile(key) as unknown as {
    allowed_jackets?: { joe_plate_ids?: Array<string | { id: string; seasons?: string[] }> };
  };
  const raw = profile?.allowed_jackets?.joe_plate_ids ?? [];
  return raw.map((item) => (typeof item === "string" ? { id: item } : { id: item.id, seasons: item.seasons }));
}

const ADDITION_ROWS = new Map<string, IdSeason[]>();

/** Built from static rule JSON; read-only to callers. */
function additionRows(code: string): IdSeason[] {
  let rows = ADDITION_ROWS.get(code);
  if (!rows) {
    rows = buildAdditionRows(code);
    ADDITION_ROWS.set(code, rows);
  }
  return rows;
}

function buildAdditionRows(code: string): IdSeason[] {
  const out: IdSeason[] = [];
  for (const row of ADDS) {
    if (row.type !== "allowed_jackets_update") continue;
    const houses = (row.house ?? "").split(",").map((s) => s.trim());
    if (!houses.includes(code)) continue;
    for (const item of row.add_joe_plate_ids ?? []) out.push({ id: item.id, seasons: item.seasons });
  }
  for (const item of JACKET_DEFAULTS[code] ?? []) out.push(item);
  return out;
}

const ALLOW_CACHE = new Map<string, string[]>();

export function allowedJackets(house: string, season: string): string[] {
  const code = houseCode(house);
  const key = `${code}|${season}`;
  const hit = ALLOW_CACHE.get(key);
  if (hit) return hit;
  const map = new Map<string, string[] | undefined>();
  for (const item of approvedIds(code)) {
    if (!map.has(item.id)) map.set(item.id, item.seasons);
  }
  for (const item of additionRows(code)) {
    if (item.seasons?.length) map.set(item.id, item.seasons);
    else if (!map.has(item.id)) map.set(item.id, undefined);
  }
  const ids: string[] = [];
  for (const [id, limit] of map) {
    const plate = BY_ID.get(id);
    /* Only a classified jacket can be allowed. The Khaki varsity is a top; its addition rows are moot. */
    if (!plate) continue;
    let seasons = plate.seasons?.length ? [...plate.seasons] : ["spring", "summer", "fall", "winter"];
    if (limit?.length) seasons = seasons.filter((s) => limit.includes(s));
    if (!seasons.includes(season)) continue;
    ids.push(id);
  }
  ids.sort();
  ALLOW_CACHE.set(key, ids);
  return ids;
}

export function isJacketAddition(house: string, id: string, season: string): boolean {
  const code = houseCode(house);
  return additionRows(code).some((item) => {
    if (item.id !== id) return false;
    if (item.seasons?.length && !item.seasons.includes(season)) return false;
    const plate = BY_ID.get(id);
    if (plate?.seasons?.length && !plate.seasons.includes(season)) return false;
    return true;
  });
}

export function fwEligibleJackets(): string[] {
  const codes = fwCodes();
  const out: string[] = [];
  for (const plate of CLASS_PLATES) {
    if (plate.counts_as_jacket === false) continue;
    const seasons = plate.seasons ?? [];
    if (!seasons.includes("fall") && !seasons.includes("winter")) continue;
    const listed = (["fall", "winter"] as const).some((season) =>
      seasons.includes(season) && codes.some((code) => allowedJackets(code, season).includes(plate.id)),
    );
    if (listed) out.push(plate.id);
  }
  return out;
}

/**
 * The season jacket rules use. A winter month with a frozen or measured daily high at or
 * above MILD_WINTER_F dresses as fall. A bucket degree is not a high: pass what jacketTempOf
 * returns, which is undefined for one. Never turns a season into spring or summer.
 */
export function jacketSeason(season: string, highF?: number): string {
  const sea = season.toLowerCase();
  if (sea !== "winter") return sea;
  if (typeof highF === "number" && Number.isFinite(highF) && highF >= WEATHER_THRESHOLDS.MILD_WINTER_F) return "fall";
  return "winter";
}

/** Frozen daily high when one was passed, otherwise the jacket temperature. */
function jacketHigh(ctx: JacketCtx): number | undefined {
  if (typeof ctx.highF === "number" && Number.isFinite(ctx.highF)) return ctx.highF;
  if (typeof ctx.tempF === "number" && Number.isFinite(ctx.tempF)) return ctx.tempF;
  return undefined;
}

export function jacketRequired(
  occasion: string,
  season: string,
  tempF?: number,
  cond?: JacketConditions,
): boolean {
  const occ = occasion.toLowerCase();
  if (occ === "comfy") return false;
  /*
   * A family chip has no weekday/out/weekend split. Fall and winter still ask
   * for a jacket, waived at or above 72F, the same thresholds as a dressed day.
   * Wind still steps one season colder. Spring and summer do not require one.
   */
  if (isStyleFamily(occ)) {
    const sea = jacketSeason(season, tempF);
    const wet = cond?.wet === true;
    const windy = cond?.windy === true;
    const gate = windy ? stepColder(sea) : sea;
    if (gate !== "fall" && gate !== "winter") return false;
    if (wet || windy) return true;
    if (tempF != null && tempF >= 72) return false;
    return true;
  }
  const sea = jacketSeason(season, tempF);
  const wet = cond?.wet === true;
  const windy = cond?.windy === true;
  /* Wind is one step colder for this gate only. Wet fall also puts a jacket on weekend and travel. */
  const gate = windy ? stepColder(sea) : sea;
  let hard = false;
  if ((occ === "weekday" || occ === "out") && (gate === "fall" || gate === "winter")) hard = true;
  if ((occ === "weekend" || occ === "travel") && gate === "winter") hard = true;
  if (wet && sea === "fall" && (occ === "weekend" || occ === "travel")) hard = true;
  if (!hard) return false;
  if (wet || windy) return true;
  if (tempF != null && tempF >= 72 && (occ === "weekday" || occ === "out")) return false;
  return true;
}

export function supersededStylist(h: { id: string; severity: string }): boolean {
  if (h.id === "XC-TEX-2" && h.severity === "soft") return true;
  return supersededHit(h.id);
}

/* Per-plate scores below read plate fields and static rule JSON only; built once per plate object. */
function topScore(g: Plate): number {
  return plateMemo(g, "jackets.topScore", topScoreOf);
}

function topScoreOf(g: Plate): number {
  const b = blob(g);
  if (hasText(b, ["dress shirt"])) return 4;
  if (
    jsig(g, "tee_graphic", "top") ||
    jsig(g, "tee_plain", "top") ||
    jsig(g, "athletic_layer", "top") ||
    jsig(g, "sweat_fleece_top", "top") ||
    hasText(b, ["hoodie"])
  ) {
    return 1;
  }
  if (jsig(g, "chunky_knit", "top") || jsig(g, "zip_knit", "top")) return 2;
  if (
    hasText(b, ["flannel", "denim shirt", "printed", "henley", "camp", "bowling"]) ||
    (hasText(b, ["polo"]) && hasText(b, ["short-sleeve", "short sleeve"]))
  ) {
    return 2;
  }
  return 3;
}

function bottomScore(g: Plate): number {
  return plateMemo(g, "jackets.bottomScore", bottomScoreOf);
}

function bottomScoreOf(g: Plate): number {
  if (jsig(g, "distressed_or_frayed", "bottom") || jsig(g, "knit_lounge_pant", "bottom") || whiteOrStriped(g)) return 1;
  if (jsig(g, "tailored_trouser", "bottom")) return 4;
  if (jsig(g, "denim_bottom", "bottom")) return 2;
  return 3;
}

function shoeScore(g: Plate): number {
  return plateMemo(g, "jackets.shoeScore", shoeScoreOf);
}

function shoeScoreOf(g: Plate): number {
  if (jsig(g, "athletic_or_fashion_sneaker", "shoe")) return 1;
  if (jsig(g, "clean_leather_sneaker", "shoe") || jsig(g, "mule", "shoe") || hasText(blob(g), ["boot"])) return 2;
  if (hasText(blob(g), ["loafer", "moccasin"])) {
    const suede = (g.material ?? "").toLowerCase().includes("suede");
    if (suede && !hasText(blob(g), ["tassel", "woven"])) return 3;
    return 4;
  }
  return 2;
}

function outerScore(g: Plate): number {
  return jacketInfo(g).formality ?? 2;
}

const SPREAD_MAX: Record<string, number> = { weekday: 2, out: 2, weekend: 3, travel: 3, comfy: 2 };
const FAMILIES = ["corduroy", "cotton", "wool", "suede", "linen"];

function matFam(g: Plate): string | null {
  const m = (g.material ?? "").toLowerCase();
  for (const f of FAMILIES) if (m.includes(f)) return f;
  return null;
}

function subclassOf(g: Plate): string {
  return (BY_ID.get(g.id)?.subclass ?? "").toLowerCase();
}

function graphicOrCollegiate(g: Plate): boolean {
  return plateMemo(g, "jackets.graphicOrCollegiate", graphicOrCollegiateOf);
}

function graphicOrCollegiateOf(g: Plate): boolean {
  const sub = subclassOf(g);
  if (sub.includes("varsity")) return true;
  return hasText(blob(g), ["varsity", "letterman", "collegiate", "graphic"]);
}

function sportCoat(g: Plate | undefined): boolean {
  if (!g) return false;
  return plateMemo(g, "jackets.sportCoat", sportCoatOf);
}

function sportCoatOf(g: Plate): boolean {
  const cls = jacketInfo(g).class;
  if (cls === "sport_coat_soft" || cls === "sport_coat_structured") return true;
  const sub = subclassOf(g);
  if (sub.includes("sport coat") || sub.includes("blazer")) return true;
  return hasText(blob(g), ["sport coat", "sportcoat", "blazer"]);
}

/** Either piece may be the jacket. The words and the jacket subclass decide, not one id. */
export function coatSharesLookWithGraphic(pieces: Plate[]): boolean {
  const coats = pieces.filter((g) => sportCoat(g));
  const marks = pieces.filter((g) => graphicOrCollegiate(g));
  return coats.some((coat) => marks.some((mark) => mark.id !== coat.id));
}

/**
 * JKT-LAY-2, as Joe set it on Oct 15 2026: a sport coat takes a shirt or a fine knit, never a
 * chunky cable. Pass for a woven shirt, a polo, a fine knit, a zip knit, a cardigan or a resort
 * shirt; fail for a chunky or cable knit, the graphic or collegiate cases, and a plain tee or
 * henley under a structured sport coat (the dated rule document's hard case, kept: Oct 21 2026).
 * A plain tee or henley under a soft sport coat passes. The document's other soft cases (a zip
 * knit, a cardigan, a resort shirt, an unrated top) are superseded: nothing scores, and these
 * are not fails.
 */
/**
 * What a blazer refuses under it. JKT-LAY-1 already names chunky, athletic and
 * fleece through the signals. The words cover a fair isle, a cable, a textured
 * knit, a ribbed warmth-4 sweater, a hoodie and a fleece when a signal misses.
 * A ribbed polo is not this.
 */
function heavyUnderBlazer(g: Plate, worn: string): boolean {
  if (jsig(g, "chunky_knit", worn) || jsig(g, "athletic_layer", worn) || jsig(g, "sweat_fleece_top", worn)) return true;
  const b = blob(g);
  if (hasText(b, ["hoodie", "fleece", "cable", "chunky", "fair isle", "fairisle", "textured"])) return true;
  const ribbed = /\bribb?ed\b/i.test(b) || (g.material ?? "").toLowerCase().includes("rib");
  if (ribbed && (g.warmth ?? 0) >= 4 && !hasText(b, ["polo"])) return true;
  return false;
}

function underHit(g: Plate, worn: string, outer: Plate, ctx: JacketCtx, hits: JacketHit[]) {
  void ctx;
  const push = (why: string) => {
    hits.push({ id: "JKT-LAY-2", severity: "hard", delta: 0, why });
  };
  if (graphicOrCollegiate(g)) {
    push(`graphic or collegiate ${g.name} under a sport coat`);
    return;
  }
  if (jsig(g, "tee_graphic", worn)) {
    push(`graphic tee ${g.name} under a sport coat`);
    return;
  }
  if (jsig(g, "tee_plain", worn) || jsig(g, "henley", worn)) {
    if (jacketInfo(outer).class === "sport_coat_structured") push(`${g.name} under a structured sport coat`);
    return;
  }
  if (jsig(g, "chunky_knit", worn) || hasText(blob(g), ["cable", "chunky", "aran", "fisherman"])) {
    push(`chunky or cable knit ${g.name} under a sport coat`);
  }
}

export function jacketHits(ps: Partial<Record<string, Plate>>, ctx: JacketCtx): JacketHit[] {
  const hits: JacketHit[] = [];
  const hit = (id: string, severity: "hard" | "soft", delta: number, why: string) => {
    if (severity === "soft" && delta === 0) return;
    hits.push({ id, severity, delta, why });
  };
  const occ = (ctx.occasion || "weekday").toLowerCase();
  const season = (ctx.season || "fall").toLowerCase();
  const top = ps.top;
  const mid = ps.mid;
  const outer = ps.outer;
  const bottom = ps.bottom;
  const shoe = ps.shoe;
  const info = outer ? jacketInfo(outer) : NONE;
  /* The sport coat is the mid when a casual outer covers it, and the outer when it is worn alone. */
  const coat = [mid, outer].find((g): g is Plate => Boolean(g && sportCoat(g)));
  const coatInfo = coat ? jacketInfo(coat) : NONE;
  const tailored = Boolean(coat && (coatInfo.class === "sport_coat_soft" || coatInfo.class === "sport_coat_structured"));
  const casual = Boolean(outer && !sportCoat(outer) && (info.class === "casual" || info.class === "coat"));

  /* Any blazer, including one whose class is not filled in: no heavy sweater under it. */
  if (coat) {
    for (const [worn, g] of [["top", top], ["mid", mid]] as const) {
      if (!g || g.id === coat.id) continue;
      if (heavyUnderBlazer(g, worn)) {
        hit("JKT-LAY-1", "hard", 0, `heavy sweater ${g.name} under sport coat ${coat.name}`);
      }
    }
  }

  if (tailored && coat) {
    if (top && top.id !== coat.id) underHit(top, "top", coat, { ...ctx, occasion: occ, season }, hits);
    if (mid && mid.id !== coat.id) underHit(mid, "mid", coat, { ...ctx, occasion: occ, season }, hits);
    if (bottom) {
      if (jsig(bottom, "knit_lounge_pant", "bottom")) hit("JKT-LAY-3", "hard", 0, `track or lounge ${bottom.name} with a sport coat`);
      if (jsig(bottom, "distressed_or_frayed", "bottom")) hit("JKT-LAY-3", "hard", 0, `distressed ${bottom.name} with a sport coat`);
      if (whiteOrStriped(bottom)) hit("JKT-LAY-3", "hard", 0, `white or striped denim ${bottom.name} with a sport coat`);
      if (jsig(bottom, "denim_bottom", "bottom") && !whiteOrStriped(bottom) && !jsig(bottom, "distressed_or_frayed", "bottom")) {
        const w = wash(bottom);
        if (w === 1) hit("JKT-LAY-3", "hard", 0, `light-wash jean ${bottom.name} with a sport coat`);
        else if (w === 0 || w === 2) {
          /* Joe 2026-10-18: jeans can go with a blazer sometimes if it works. A mark-down, never a block. */
          if (occ === "weekend" || occ === "travel") hit("JKT-LAY-3", "soft", -10, `ecru or mid jean ${bottom.name} with a sport coat`);
          else hit("JKT-LAY-3", "soft", -15, `ecru or mid jean ${bottom.name} with a sport coat`);
        }
      }
    }
    if (shoe) {
      if (jsig(shoe, "athletic_or_fashion_sneaker", "shoe")) hit("JKT-LAY-4", "hard", 0, `athletic sneaker ${shoe.name} with a sport coat`);
      else if (jsig(shoe, "clean_leather_sneaker", "shoe")) {
        if (occ === "weekend" || occ === "travel") hit("JKT-LAY-4", "soft", -5, `clean leather sneaker ${shoe.name} with a sport coat`);
        else hit("JKT-LAY-4", "hard", 0, `clean leather sneaker ${shoe.name} with a sport coat`);
      }
      if (jsig(shoe, "mule", "shoe")) {
        hit("JKT-LAY-4", "soft", season === "summer" ? -5 : -10, `mules ${shoe.name} with a sport coat`);
      }
    }
  }

  const piled = [top, mid, outer, bottom, shoe].filter((g): g is Plate => Boolean(g));
  if (coatSharesLookWithGraphic(piled)) {
    hit("JKT-LAY-8", "hard", 0, "a graphic or collegiate piece cannot share a look with a sport coat");
  }

  if (casual && outer) {
    const chunky = ([["top", top], ["mid", mid]] as const).filter((pair): pair is ["top" | "mid", Plate] => {
      const [worn, g] = pair;
      return Boolean(g && jsig(g, "chunky_knit", worn));
    });
    if (chunky.length && !oversizedOf(outer)) {
      const regular = chunky.every(([, g]) => (g.fit ?? "").toLowerCase() === "regular");
      if (info.cut === "roomy") {
        /* roomy is allowed over a chunky knit */
      } else if (info.cut === "waist" && harringtonPiece(outer)) {
        /* A Harrington is a light shell. The waist cut's regular-knit allowance is for a trucker. */
        hit("JKT-LAY-5", "hard", 0, `close or light jacket ${outer.name} over a chunky knit`);
      } else if (info.cut === "waist") {
        if (!regular) hit("JKT-LAY-5", "hard", 0, `waist jacket ${outer.name} over a relaxed chunky knit`);
      } else if (info.cut === "close_light" || (outer.warmth ?? 3) <= 2) {
        hit("JKT-LAY-5", "hard", 0, `close or light jacket ${outer.name} over a chunky knit`);
      }
    }
    if (bottom && jsig(bottom, "tailored_trouser", "bottom")) {
      const b = blob(outer);
      if (
        hasText(b, ["denim jacket", "trucker", "jean jacket", "varsity", "letterman", "toggle", "parka", "anorak"]) ||
        (outer.material ?? "").toLowerCase().includes("denim")
      ) {
        hit("JKT-FORM-2", "soft", -10, `${outer.name} over tailored ${bottom.name}`);
      }
    }
    if (bottom) {
      const fm = matFam(outer);
      const bm = matFam(bottom);
      const od = dominant(outer);
      const bd = dominant(bottom);
      if (fm && fm === bm && od && od === bd) hit("JKT-LAY-7", "soft", -10, `${outer.name} matches ${bottom.name}`);
    }
  }

  if (tailored && coat && bottom) {
    const fm = matFam(coat);
    const bm = matFam(bottom);
    const od = dominant(coat);
    const bd = dominant(bottom);
    if (fm && fm === bm && od && od === bd) hit("JKT-LAY-7", "soft", -10, `${coat.name} matches ${bottom.name}`);
  }

  const scores: number[] = [];
  if (top) scores.push(topScore(top));
  if (outer && countsAsOuter(outer)) scores.push(outerScore(outer));
  if (bottom) scores.push(bottomScore(bottom));
  if (shoe) scores.push(shoeScore(shoe));
  if (scores.length >= 2) {
    const spread = Math.max(...scores) - Math.min(...scores);
    const limit = SPREAD_MAX[occ] ?? 3;
    const over = spread - limit;
    if (over >= 2) hit("JKT-FORM-1", "hard", 0, `formality spread ${spread} on ${occ}`);
    else if (over === 1) hit("JKT-FORM-1", "soft", -10, `formality spread ${spread} > ${limit} on ${occ}`);
  }
  if (occ === "comfy" && tailored) hit("JKT-FORM-1", "hard", 0, "sport coat on Comfy");
  if (outer && countsAsOuter(outer)) {
    const s = outerScore(outer);
    if (occ === "out" && s === 1) hit("JKT-FORM-1", "soft", -15, `technical jacket ${outer.name} on Out`);
    if (occ === "out" && s === 2) hit("JKT-FORM-1", "soft", -5, `utility jacket ${outer.name} on Out`);
    if (occ === "weekday" && s === 1) hit("JKT-FORM-1", "soft", -10, `technical jacket ${outer.name} on Weekday`);
  }

  const covered = countsAsOuter(outer);
  const wet = ctx.wet === true;
  const windy = ctx.windy === true;
  const high = jacketHigh(ctx);
  const coatSeason = jacketSeason(season, high);
  const hardNeed = jacketRequired(occ, season, high, { wet: ctx.wet, windy: ctx.windy });
  const hot = high != null && high >= 72 && (occ === "weekday" || occ === "out") && !wet && !windy;
  if (!covered) {
    if (hot && (occ === "weekday" || occ === "out") && (coatSeason === "fall" || coatSeason === "winter")) {
      hit("JKT-COV-1", "soft", -10, `${occ}/${coatSeason} jacket waived above 72F`);
    } else if (hardNeed) {
      hit("JKT-COV-1", "hard", 0, `${occ}/${coatSeason}: no jacket or coat`);
    } else if (occ === "weekend" && coatSeason === "fall") {
      const heavy = [top, mid].some((g) => g && (g.warmth ?? 0) >= 4 && jsig(g, "chunky_knit", g === mid ? "mid" : "top"));
      const weightMid = [top, mid].some((g) => g && jsig(g, "outerwear_weight_mid", g === mid ? "mid" : "top"));
      if (weightMid) {
        /* waived */
      } else if (heavy) hit("JKT-COV-1", "soft", -5, "Weekend/fall: heavy knit, jacket still preferred");
      else hit("JKT-COV-1", "soft", -15, "Weekend/fall: no jacket");
    } else if (occ === "travel" && coatSeason === "fall") {
      hit("JKT-COV-1", "soft", -10, "Travel/fall: no jacket");
    }
  }

  /* Warmth is the outermost non-blazer piece: the casual jacket when one covers a sport coat. */
  const warmthOuter = outer && mid && sportCoat(outer) && casualCover(mid) ? mid : outer;
  const warmthMid = warmthOuter === mid ? outer : mid;
  const warmthInfo = warmthOuter ? jacketInfo(warmthOuter) : NONE;
  if (warmthOuter && countsAsOuter(warmthOuter) && coatSeason === "winter") {
    const heavy = warmthInfo.weight === "heavy";
    const light = warmthInfo.weight === "light";
    if (!heavy && light && !warmthMid) hit("JKT-COV-2", "soft", -15, `light outer ${warmthOuter.name} with no mid in winter`);
    const sum = (top?.warmth ?? 0) + (warmthMid?.warmth ?? 0) + (warmthOuter.warmth ?? 0);
    if (!heavy && sum < 6) hit("JKT-COV-2", "soft", -10, `winter warmth ${sum} < 6`);
  }

  if (outer && covered && wet && suedeOrShearling(outer)) {
    hit("JKT-WET-1", "hard", 0, `suede or shearling ${outer.name} on a wet day`);
  }
  if (shoe && wet && suedeFootwear(shoe)) {
    hit("JKT-WET-2", "soft", -15, `suede shoes ${shoe.name} on a wet day`);
  }

  if (outer && countsAsOuter(outer) && !oversizedOf(outer)) {
    for (const g of [top, mid]) {
      if (!g || g.id === outer.id) continue;
      if (oversizedOf(g)) {
        hit("JKT-LAY-9", "hard", 0, `${g.name} is oversized; it only goes under an oversized jacket`);
      }
    }
  }

  if (outer && covered) {
    const heavy = info.weight === "heavy" || hasText(blob(outer), ["shearling", "sherpa"]);
    const warmShearling =
      coatSeason === "fall" &&
      !wet &&
      shearlingOuter(outer) &&
      typeof ctx.highF === "number" &&
      ctx.highF >= WEATHER_THRESHOLDS.WARM_SHEARLING_F;
    if (warmShearling) {
      /* A soft hit fails the look, the same as any other soft hit. Probability v2 does not rank by the delta. */
      hit("JKT-COV-3", "soft", -20, `shearling ${outer.name} on a warm fall day`);
    } else if (heavy && (coatSeason === "spring" || coatSeason === "summer")) {
      hit("JKT-COV-3", "hard", 0, `heavy ${outer.name} in ${coatSeason}`);
    } else if (heavy && coatSeason === "fall") {
      hit("JKT-COV-3", "soft", -5, `heavy ${outer.name} in fall`);
    }
    if (coatSeason === "winter" && hasText(`${blob(outer)} ${(outer.colors ?? []).join(" ")}`, ["mint"])) {
      hit("JKT-COV-3", "soft", -10, `pastel outer ${outer.name} in winter`);
    }
  }

  return hits;
}
