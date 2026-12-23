/**
 * The Tailor check report. Pure: no React, no store, no model call.
 * Every line that leaves here has already lost scores, links, shopping words,
 * house names, rule ids and money. Structural mismatches are forced to size_or_return.
 */
import { HOUSE_WORDS, RULE_ID } from "../outfit-check.ts";
import { TAILOR_NOTHING_TEXT, TAILOR_PHOTO_NOTE } from "./copy.ts";

export const TAILOR_KINDS = [
  "suit_jacket",
  "sport_coat",
  "blazer",
  "trousers",
  "jeans",
  "chinos",
  "shirt",
  "blouse",
  "knit",
  "dress",
  "skirt",
  "jumpsuit",
  "coat",
  "casual_jacket",
  "other",
] as const;
export type TailorKind = (typeof TAILOR_KINDS)[number];

export const TAILOR_ACTIONS = [
  "hem",
  "shorten_sleeve",
  "lengthen_sleeve",
  "take_in_waist",
  "let_out_waist",
  "take_in_sides",
  "taper_leg",
  "shorten_body",
  "lengthen_body",
  "take_in_shoulder",
  "narrow_shoulder",
  "dart",
  "other",
] as const;
export type TailorAction = (typeof TAILOR_ACTIONS)[number];

export const TAILOR_PARTS = ["head", "shoulders", "sleeves", "cuffs", "waist", "hem", "shoes", "feet"] as const;
export type TailorPart = (typeof TAILOR_PARTS)[number];

export type TailorFixable = "tailor" | "size_or_return";

export type TailorCall = {
  garment: string;
  kind: TailorKind;
  action: TailorAction;
  amount: string | null;
  target: string;
  instruction: string;
  fixable: TailorFixable;
  observation: string;
};

export type TailorReport = {
  status: "ok" | "needs_better_photo" | "nothing_to_alter";
  canFix: TailorCall[];
  sizeOrReturn: TailorCall[];
  fitsWell: string[];
  cannotJudge: TailorPart[];
  photoNote: string | null;
};

export const TAILOR_CALLS_MAX = 8;
export const TAILOR_FITS_MAX = 4;

const KIND_SET = new Set<string>(TAILOR_KINDS);
const ACTION_SET = new Set<string>(TAILOR_ACTIONS);
const PART_SET = new Set<string>(TAILOR_PARTS);
const STRUCTURED = new Set<TailorKind>(["suit_jacket", "sport_coat", "blazer", "coat"]);
const AMOUNT_OK = /^(about |around )?\d{1,2}(\s?\d\/\d|\/\d|\.\d{1,2})?\s?(inch|inches|in|cm|")?$/i;
const FRACTION_OK = /^(about |around )?\d\/\d(\s?(inch|inches|in|cm|"))?$/i;
export const STRUCTURAL_OBS =
  /\b(?:dropped shoulders?|shoulder divots?|pulling lapels?|lapels? (?:that )?pull|collar gap|body (?:is )?too short|too short (?:in the )?body|jacket (?:is )?too short|coat (?:is )?too short|shoulders? (?:are |is )?too wide|over-?wide shoulders?|shoulders? past the shoulder)\b/i;

const ACTION_PART: Record<TailorAction, TailorPart | null> = {
  hem: "hem",
  shorten_sleeve: "sleeves",
  lengthen_sleeve: "sleeves",
  take_in_waist: "waist",
  let_out_waist: "waist",
  take_in_sides: "waist",
  taper_leg: "hem",
  shorten_body: "hem",
  lengthen_body: "hem",
  take_in_shoulder: "shoulders",
  narrow_shoulder: "shoulders",
  dart: "waist",
  other: null,
};

const ACTION_PHRASE: Record<TailorAction, string> = {
  hem: "hem",
  shorten_sleeve: "shorten sleeves",
  lengthen_sleeve: "lengthen sleeves",
  take_in_waist: "take in the waist",
  let_out_waist: "let out the waist",
  take_in_sides: "take in the sides",
  taper_leg: "taper the leg",
  shorten_body: "shorten the body",
  lengthen_body: "lengthen the body",
  take_in_shoulder: "take in the shoulders",
  narrow_shoulder: "narrow the shoulders",
  dart: "add a dart",
  other: "alter",
};

/** Fresh each call: a /g literal keeps lastIndex and would skip the next line. */
function scrubTailorLine(raw: string): string {
  return raw
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/\b\d{1,3}\s*\/\s*10\b/gi, " ")
    .replace(/\b\d{1,3}\s*%/gi, " ")
    .replace(/\b\d{1,3}\s*percent\b/gi, " ")
    .replace(/\b(?:scores?|ratings?|grades?)\b/gi, " ")
    .replace(/\b(?:[1-5]|one|two|three|four|five)[-\s]+stars?\b/gi, " ")
    .replace(/\b(?:buy|buying|shop|shops|shopping|store|stores|purchase|retail)\b/gi, " ")
    .replace(/[$£€]/g, " ")
    .replace(/\b(?:dollars?|costs?|prices?|estimates?)\b/gi, " ")
    .replace(new RegExp(HOUSE_WORDS.source, "g"), " ")
    .replace(new RegExp(RULE_ID.source, "g"), " ");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function jsonObject(text: string): Record<string, unknown> | null {
  const fenced = text.replace(/```(?:json)?/gi, "");
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return asRecord(JSON.parse(fenced.slice(start, end + 1)));
  } catch {
    return null;
  }
}

/** Collapse leftover punctuation after a banned token is cut out. */
function tidyTailorPunctuation(line: string): string {
  return line
    .replace(/\s+/g, " ")
    .replace(/\s+([,.])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .trim();
}

/** A tailor line with the banned words cut out, or null when nothing readable is left. */
export function cleanTailorLine(raw: string): string | null {
  const line = tidyTailorPunctuation(scrubTailorLine(raw));
  if (!/[a-z]/i.test(line)) return null;
  const words = line
    .replace(/[^a-z\s]/gi, " ")
    .split(/\s+/)
    .filter(Boolean);
  const filler = /^(?:a|an|the|this|that|these|those|at|for|from|to|of|and|or|it|its|with|in|on|see)$/i;
  if (!words.length || words.every((word) => filler.test(word))) return null;
  if (HOUSE_WORDS.test(line) || RULE_ID.test(line)) return null;
  if (/\b(?:https?:\/\/|www\.)\S+/i.test(line)) return null;
  if (/\b(?:buy|buying|shop|shops|shopping|store|stores|purchase|retail)\b/i.test(line)) return null;
  if (/\b\d{1,3}\s*\/\s*10\b/i.test(line) || /\b\d{1,3}\s*%/.test(line)) return null;
  if (/\b(?:scores?|ratings?|grades?)\b/i.test(line) || /\b(?:[1-5]|one|two|three|four|five)[-\s]+stars?\b/i.test(line)) return null;
  if (/[$£€]/.test(line) || /\b(?:dollars?|costs?|prices?|estimates?)\b/i.test(line)) return null;
  return line;
}

function asKind(raw: unknown): TailorKind {
  return typeof raw === "string" && KIND_SET.has(raw) ? (raw as TailorKind) : "other";
}

function asAction(raw: unknown): TailorAction {
  return typeof raw === "string" && ACTION_SET.has(raw) ? (raw as TailorAction) : "other";
}

function asFixable(raw: unknown): TailorFixable {
  return raw === "size_or_return" ? "size_or_return" : "tailor";
}

function asPart(raw: unknown): TailorPart | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase().replace(/\s+/g, "_");
  if (PART_SET.has(key)) return key as TailorPart;
  if (key === "cuff") return "cuffs";
  if (key === "sleeve") return "sleeves";
  if (key === "shoulder") return "shoulders";
  if (key === "shoe") return "shoes";
  if (key === "foot") return "feet";
  return null;
}

function keepAmount(raw: unknown, visible: unknown): string | null {
  if (visible !== true) return null;
  if (typeof raw !== "string") return null;
  const amount = raw.trim();
  if (!amount) return null;
  if (AMOUNT_OK.test(amount) || FRACTION_OK.test(amount)) return amount;
  return null;
}

function hiddenParts(raw: unknown): TailorPart[] {
  if (!Array.isArray(raw)) return [];
  const out: TailorPart[] = [];
  for (const item of raw) {
    const part = asPart(item);
    if (!part || out.includes(part)) continue;
    out.push(part);
  }
  return out;
}

function partHidden(action: TailorAction, hidden: ReadonlySet<TailorPart>): boolean {
  const part = ACTION_PART[action];
  if (part && hidden.has(part)) return true;
  if ((action === "shorten_sleeve" || action === "lengthen_sleeve") && hidden.has("cuffs")) return true;
  if ((action === "hem" || action === "taper_leg") && (hidden.has("shoes") || hidden.has("feet"))) return true;
  return false;
}

function structuralFixable(kind: TailorKind, action: TailorAction, observation: string, instruction: string, target: string): boolean {
  if (STRUCTURED.has(kind) && (action === "narrow_shoulder" || action === "take_in_shoulder")) return true;
  const blob = `${observation} ${instruction} ${target}`;
  return STRUCTURAL_OBS.test(blob);
}

/** True when this call is a structural mismatch a tailor cannot fix. */
export function isStructuralTailorCall(call: {
  kind: TailorKind;
  action: TailorAction;
  observation?: string;
  instruction?: string;
  target?: string;
}): boolean {
  return structuralFixable(call.kind, call.action, call.observation ?? "", call.instruction ?? "", call.target ?? "");
}

/** True when `raw` matches the existing tailor amount format. */
export function tailorAmountOk(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const amount = raw.trim();
  if (!amount) return false;
  return AMOUNT_OK.test(amount) || FRACTION_OK.test(amount);
}

function observationOf(raw: unknown, fallback: string): string {
  if (Array.isArray(raw)) {
    let first: string | null = null;
    let laterStructural: string | null = null;
    for (const item of raw) {
      if (typeof item !== "string") continue;
      const line = cleanTailorLine(item);
      if (!line) continue;
      if (!first) {
        first = line;
        continue;
      }
      if (!laterStructural && STRUCTURAL_OBS.test(line)) laterStructural = line;
    }
    if (first && laterStructural && first !== laterStructural) return `${first} ${laterStructural}`;
    if (first) return first;
  }
  if (typeof raw === "string") {
    const line = cleanTailorLine(raw);
    if (line) return line;
  }
  return fallback;
}

function callOf(
  garment: string,
  kind: TailorKind,
  observations: unknown,
  raw: unknown,
  hidden: ReadonlySet<TailorPart>,
): TailorCall | null {
  const row = asRecord(raw);
  if (!row) return null;
  const action = asAction(row.action);
  if (partHidden(action, hidden)) return null;
  const observation = observationOf(row.observation ?? observations, "");
  const target = typeof row.target === "string" ? (cleanTailorLine(row.target) ?? "") : "";
  const instruction = typeof row.instruction === "string" ? (cleanTailorLine(row.instruction) ?? "") : "";
  if (!target && !instruction && !observation) return null;
  let fixable = asFixable(row.fixable);
  if (structuralFixable(kind, action, observation, instruction, target)) fixable = "size_or_return";
  return {
    garment,
    kind,
    action,
    amount: keepAmount(row.amount, row.amountVisible),
    target,
    instruction,
    fixable,
    observation,
  };
}

function emptyReport(status: TailorReport["status"], cannotJudge: TailorPart[], photoNote: string | null): TailorReport {
  return { status, canFix: [], sizeOrReturn: [], fitsWell: [], cannotJudge, photoNote };
}

/** Sanitise a model object into a TailorReport. Never throws. */
export function shapeTailorReport(raw: unknown): TailorReport {
  const body = asRecord(raw);
  if (!body) return emptyReport("needs_better_photo", [], TAILOR_PHOTO_NOTE);
  const photo = asRecord(body.photo) ?? {};
  const cannotJudge = hiddenParts(photo.cannotJudge ?? body.cannotJudge);
  const hidden = new Set(cannotJudge);
  const personVisible = photo.personVisible !== false;
  const fullLength = photo.fullLength !== false;
  if (!personVisible || !fullLength) {
    return emptyReport("needs_better_photo", cannotJudge, TAILOR_PHOTO_NOTE);
  }

  const canFix: TailorCall[] = [];
  const sizeOrReturn: TailorCall[] = [];
  const garments = Array.isArray(body.garments) ? body.garments : [];
  for (const item of garments) {
    const row = asRecord(item);
    if (!row) continue;
    const garment = typeof row.garment === "string" ? cleanTailorLine(row.garment) : null;
    if (!garment) continue;
    const kind = asKind(row.kind);
    const calls = Array.isArray(row.calls) ? row.calls : [];
    for (const call of calls) {
      const shaped = callOf(garment, kind, row.observations, call, hidden);
      if (!shaped) continue;
      if (shaped.fixable === "size_or_return") sizeOrReturn.push(shaped);
      else canFix.push(shaped);
      if (canFix.length + sizeOrReturn.length >= TAILOR_CALLS_MAX) break;
    }
    if (canFix.length + sizeOrReturn.length >= TAILOR_CALLS_MAX) break;
  }

  const fitsWell: string[] = [];
  if (Array.isArray(body.fitsWell)) {
    for (const item of body.fitsWell) {
      if (typeof item !== "string") continue;
      const line = cleanTailorLine(item);
      if (!line || fitsWell.some((have) => have.toLowerCase() === line.toLowerCase())) continue;
      fitsWell.push(line);
      if (fitsWell.length >= TAILOR_FITS_MAX) break;
    }
  }

  if (!canFix.length && !sizeOrReturn.length && !cannotJudge.length) {
    return { status: "nothing_to_alter", canFix: [], sizeOrReturn: [], fitsWell, cannotJudge, photoNote: null };
  }
  return { status: "ok", canFix, sizeOrReturn, fitsWell, cannotJudge, photoNote: null };
}

/** The model's JSON, or null when it is not a report. Lines are sanitised. */
export function parseTailorReport(text: string): TailorReport | null {
  const body = jsonObject(text);
  if (!body) return null;
  return shapeTailorReport(body);
}

export function tailorActionPhrase(action: TailorAction): string {
  return ACTION_PHRASE[action];
}

export function tailorCallLine(call: TailorCall): string {
  const amount = call.amount ? ` ${call.amount}` : "";
  const target = call.target ? ` Target: ${call.target}.` : "";
  return `${call.garment}: ${tailorActionPhrase(call.action)}${amount}.${target}`.replace(/\.\./g, ".");
}

export function tailorNothingText(): string {
  return TAILOR_NOTHING_TEXT;
}

export function tailorPartLabel(part: TailorPart): string {
  switch (part) {
    case "head":
      return "Head";
    case "shoulders":
      return "Shoulders";
    case "sleeves":
      return "Sleeves";
    case "cuffs":
      return "Cuffs";
    case "waist":
      return "Waist";
    case "hem":
      return "Hem";
    case "shoes":
      return "Shoes";
    case "feet":
      return "Feet";
    default: {
      const never: never = part;
      return never;
    }
  }
}
