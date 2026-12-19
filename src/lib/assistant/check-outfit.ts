/**
 * Photo check, pure core. One vision call reads the picture, then the existing text loop
 * judges the matched pieces. The image is an argument to the injected POST and is never
 * stored, logged, or written into a note. The gate is taken once for the whole check.
 */
/* tools.ts first: it imports lookbook.ts ahead of legal.ts, the order the engine resolves in. */
import { assistantRegistry } from "./tools.ts";
import { CHECK_FRAME_MAX, CHECK_FRAMES_MAX_BYTES, CHECK_PHOTO_MAX_BYTES, CHECK_SERVER_MS } from "../ai-budget.ts";
import { SIGNED_OUT } from "../auth/ai-quota.ts";
import type { GateResult } from "../auth/closet-caller.ts";
import { dataUrlBytes, CHECK_FRAMES_COUNT_TEXT, CHECK_FRAMES_OVERSIZE_TEXT, CHECK_MODEL_TEXT, CHECK_NO_KEY_TEXT, CHECK_OVERSIZE_TEXT, CHECK_TIMEOUT_TEXT, CHECK_TYPE_TEXT, CHECK_UNCLEAR_TEXT, unmatchedLine } from "../outfit-check-copy.ts";
import { parseFitReport, shapeFitReport, type CheckMyFitReport } from "../check-my-fit/report.ts";
import { checkVerdict, HOUSE_WORDS, POSSIBLE_MIX, RULE_ID, type CheckCtx } from "../outfit-check.ts";
import { livePool } from "../rack.ts";
import { memoryNotes, type StylistNote } from "../stylist-notes/notes.ts";
import { notesBlock, relevantNotes } from "../stylist-notes/rank.ts";
import type { StylistPageContext } from "../stylist-page.ts";
import { NOT_IN_CLOSET } from "../stylist-page.ts";
import { seasonFromWeather } from "../season.ts";
import { emptyTaste, normalizeTaste, occasionFromPrompt, type TasteMemory } from "../taste.ts";
import { tasteProfileBlock } from "../taste-learn.ts";
import { STORED_OCCASIONS, type Garment, type Occasion, type Season } from "../types.ts";
import { todayISO } from "../utils.ts";
import { finalTextLines, runAssistant, type Model } from "./loop.ts";
import { toModelTools, type AssistantCtx } from "./registry.ts";
import { buildAssistantSystem } from "./system.ts";
import {
  AssistantModelError,
  AssistantTimeoutError,
  readUsage,
  xaiChatJson,
  xaiModel,
  xaiVisionJson,
  type XaiPost,
} from "./xai-adapter.ts";

/** grok-4.5, then 4.3, then 4. The same order the text assistant uses. */
export const CHECK_MODELS = ["grok-4.5", "grok-4.3", "grok-4"] as const;
/** grok-4.3, then 4.5, then 4. Fast vision order, grok-4.3 first. */
export const CHECK_VISION_MODELS = ["grok-4.3", "grok-4.5", "grok-4"] as const;
export const CHECK_MAX_STEPS = 4;
export const MAX_FIXES = 3;

/** grok-4.5 list prices, USD per 1M tokens (docs.x.ai/docs/models, 2026-11-06). */
export const GROK45_IN_PER_M = 2;
export const GROK45_OUT_PER_M = 6;
/** A single check above this is logged as a flag. The 10-check mean is read after real checks. */
export const CHECK_FLAG_USD = 0.3;

const SEEN_SLOTS = ["top", "mid", "outer", "bottom", "shoe", "accessory"] as const;
type SeenSlot = (typeof SEEN_SLOTS)[number];
type Worn = "tucked" | "untucked" | "n/a";
type Confidence = "high" | "low";

const FIT_WORDS = ["slim", "regular", "relaxed", "oversized", "unclear"] as const;
const LENGTH_WORDS = ["cropped", "regular", "long", "unclear"] as const;
const BREAK_WORDS = ["no break", "slight", "stacked", "unclear"] as const;
const SHOULDER_WORDS = ["on", "dropped", "unclear"] as const;
const MIX_WORDS = ["cohesive", "intentional high-low", "clashing", "unclear"] as const;
const YES_NO = ["yes", "no", "unclear"] as const;

export type FitWord = (typeof FIT_WORDS)[number];
export type LengthWord = (typeof LENGTH_WORDS)[number];
export type BreakWord = (typeof BREAK_WORDS)[number];
export type ShoulderWord = (typeof SHOULDER_WORDS)[number];
export type MixWord = (typeof MIX_WORDS)[number];
export type YesNoUnclear = (typeof YES_NO)[number];

export const WEAR_CONTEXTS = ["everyday", "work", "night", "weekend"] as const;
export type WearContext = (typeof WEAR_CONTEXTS)[number];

/** How long the notes read may take before the check goes on without them. */
export const CHECK_NOTES_MS = 3000;

export type SeenPiece = {
  what: string;
  slot: SeenSlot;
  id: string | null;
  confidence: Confidence;
  worn: Worn;
  hemBelowOuter: boolean | null;
  fit: FitWord;
  length: LengthWord;
  sleeve: string;
  pantWidth: string;
  break: BreakWord;
  shoulder: ShoulderWord;
  bulkUnderOuter: YesNoUnclear;
  outerOpen: YesNoUnclear;
  mix: MixWord;
};

/** Observed fit when the photo, or the model, did not say. */
export const UNCLEAR_OBSERVED = {
  fit: "unclear",
  length: "unclear",
  sleeve: "unclear",
  pantWidth: "unclear",
  break: "unclear",
  shoulder: "unclear",
  bulkUnderOuter: "unclear",
  outerOpen: "unclear",
  mix: "unclear",
} as const satisfies Pick<
  SeenPiece,
  "fit" | "length" | "sleeve" | "pantWidth" | "break" | "shoulder" | "bulkUnderOuter" | "outerOpen" | "mix"
>;

export type CheckOutfitInput = {
  image: string;
  /** 1–4 JPEG or PNG frames of the same outfit. Absent: the single `image` is the photo. */
  images?: string[];
  garments?: Garment[];
  page?: StylistPageContext;
  weatherF?: number;
  taste?: TasteMemory;
  /** "fit" is Check my fit. Omitted and "chat" stay the dock's verdict-and-fixes reply. */
  mode?: "fit" | "chat";
  /** Where he is wearing it. Absent: judge the look on its own terms. */
  wearContext?: WearContext;
};

export type CheckTokens = { in: number; out: number; reasoning: number; calls: number };

export type CheckOutfitResult =
  | {
      ok: true;
      text: string;
      garmentIds: string[];
      occasion: Occasion;
      /** Set on mode "fit". The sheet renders this, not the chat lines. */
      report?: CheckMyFitReport;
      /** Pieces the photo showed that are not in the closet. */
      unmatched?: string[];
      /** A hard miss that loose formality does not waive, in plain words. */
      hardMiss?: string;
      /** False when Phase A saw clothes with no person in frame. Absent or true otherwise. */
      hasPerson?: boolean;
      tokens?: CheckTokens;
      estUsd?: number;
    }
  | { ok: false; error: string; reason: "signed_out" | "quota" | "no_key" | "timeout" | "model" | "image" };

export type CheckOutfitDeps = {
  post: XaiPost;
  /** Spends one outfit_check unit. Called only after the photo and the key are accepted. */
  gate: () => Promise<GateResult>;
  /** Signed-out check that does not spend a unit. Runs before the photo is judged. */
  identify?: () => Promise<GateResult>;
  hasKey: boolean;
  now?: () => number;
  date?: string;
  /** When true, the result carries token counts. The server sets this off in production. */
  dev?: boolean;
  serverMs?: number;
  /** Active stylist notes. The server passes loadActiveNotes. Absent in tests that do not care. */
  loadNotes?: () => Promise<StylistNote[]>;
};

const RATING = /\b(?:\d{1,3}\s*\/\s*10|\d{1,3}\s*%\s*match|scores?|ratings?|grades?)\b/gi;
const SHOP = /\b(?:buy|shop|shops|shopping|store|stores|purchase)\b/gi;
const URL = /\b(?:https?:\/\/|www\.)\S+/gi;
const VERDICT = /^(?:works|almost|doesn't work yet|does not work yet)\b/i;

/** grok-4.5 list prices. Reasoning tokens are billed at the output rate, on top of completion tokens. */
export function estimateCheckUsd(inputTokens: number, outputTokens: number, reasoningTokens = 0): number {
  const reasoned = Number.isFinite(reasoningTokens) ? Math.max(0, reasoningTokens) : 0;
  return (inputTokens / 1_000_000) * GROK45_IN_PER_M + ((outputTokens + reasoned) / 1_000_000) * GROK45_OUT_PER_M;
}

function formatUsd(inputTokens: number, outputTokens: number, reasoningTokens = 0): string {
  return estimateCheckUsd(inputTokens, outputTokens, reasoningTokens).toFixed(4);
}

/** One verdict line and at most three fixes. Ratings, links and shopping words are cut. */
export function shapeOutfitReply(raw: string): string {
  const lines = raw
    .replace(RATING, " ")
    .replace(URL, " ")
    .replace(SHOP, " ")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => /[a-z]/i.test(line));
  if (!lines.length) return "";
  const verdictAt = lines.findIndex((line) => VERDICT.test(line));
  const verdict = verdictAt >= 0 ? lines[verdictAt]! : lines[0]!;
  const rest = lines.filter((_, i) => i !== (verdictAt >= 0 ? verdictAt : 0));
  return [verdict, ...rest.slice(0, MAX_FIXES)].join("\n");
}

/** The model reply, plus a plain line for each unmatched piece the reply does not already name. */
export function mergeOutfitReply(modelText: string, unmatched: readonly string[]): string {
  const shaped = modelText.trim() ? shapeOutfitReply(modelText) : "";
  const lines = shaped.split("\n").filter(Boolean);
  const forced = unmatched
    .map((name) => name.trim())
    .filter((name) => name && !shaped.toLowerCase().includes(name.toLowerCase()))
    .map((name) => unmatchedLine(name));
  const verdict = lines[0] ?? (forced.length ? "Almost." : "");
  const fixes = lines.slice(1);
  const room = Math.max(0, MAX_FIXES - forced.length);
  return [verdict, ...fixes.slice(0, room), ...forced.slice(0, MAX_FIXES)].filter(Boolean).join("\n");
}

function normalizeSlot(raw: string): SeenSlot | null {
  switch (raw) {
    case "top":
    case "mid":
    case "outer":
    case "bottom":
    case "shoe":
    case "accessory":
      return raw;
    case "outerwear":
    case "jacket":
      return "outer";
    case "footwear":
    case "shoes":
      return "shoe";
    default:
      return null;
  }
}

function normalizeWorn(raw: unknown): Worn {
  if (raw === "tucked" || raw === "untucked" || raw === "n/a") return raw;
  return "n/a";
}

function wordOf<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim().toLowerCase();
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function yesNoOf(raw: unknown): YesNoUnclear {
  if (raw === true || raw === "yes") return "yes";
  if (raw === false || raw === "no") return "no";
  return wordOf(raw, YES_NO, "unclear");
}

function shortObserved(raw: unknown): string {
  if (typeof raw !== "string") return "unclear";
  const clean = raw.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!clean || /\b(?:https?:\/\/|www\.)/i.test(clean)) return "unclear";
  return clean;
}

export function wearLabel(wear: WearContext): string {
  switch (wear) {
    case "everyday":
      return "Everyday";
    case "work":
      return "Work";
    case "night":
      return "Night out";
    case "weekend":
      return "Weekend";
    default: {
      const neverWear: never = wear;
      return neverWear;
    }
  }
}

/** A chip's occasion for the hard-rule check. Everyday stays off the office gate. */
export function wearOccasion(wear: WearContext): Occasion {
  switch (wear) {
    case "everyday":
    case "weekend":
      return "weekend";
    case "work":
      return "weekday";
    case "night":
      return "out";
    default: {
      const neverWear: never = wear;
      return neverWear;
    }
  }
}

function jsonObject(text: string): unknown {
  const fenced = text.replace(/```(?:json)?/gi, "");
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** False only when the model said there is no person. Unclear or missing stays true. */
export function parseHasPerson(raw: unknown): boolean {
  if (raw === false || raw === "false" || raw === "no") return false;
  return true;
}

/** Parse the vision JSON. Ids that are not in the pool are dropped. One piece per slot. */
export function parseSeen(text: string, pool: readonly Garment[]): { matched: SeenPiece[]; unmatched: string[]; hasPerson: boolean } | null {
  const body = jsonObject(text);
  if (!body || typeof body !== "object") return null;
  const row = body as { seen?: unknown; unmatched?: unknown; mix?: unknown; has_person?: unknown };
  const hasPerson = parseHasPerson(row.has_person);
  const outfitMix = wordOf(row.mix, MIX_WORDS, "unclear");
  const owned = new Set(pool.map((g) => g.id));
  const parsed: SeenPiece[] = [];
  if (Array.isArray(row.seen)) {
    for (const item of row.seen) {
      if (!item || typeof item !== "object") continue;
      const rec = item as {
        what?: unknown;
        slot?: unknown;
        id?: unknown;
        confidence?: unknown;
        worn?: unknown;
        hem_below_outer?: unknown;
        fit?: unknown;
        length?: unknown;
        sleeve?: unknown;
        pant_width?: unknown;
        break?: unknown;
        shoulder?: unknown;
        bulk_under_outer?: unknown;
        outer_open?: unknown;
        mix?: unknown;
      };
      const slot = typeof rec.slot === "string" ? normalizeSlot(rec.slot.trim().toLowerCase()) : null;
      if (!slot) continue;
      const what = typeof rec.what === "string" ? rec.what.replace(/\s+/g, " ").trim().slice(0, 80) : "";
      const idRaw = rec.id === null || rec.id === "null" ? null : typeof rec.id === "string" ? rec.id.trim() : null;
      const id = idRaw && owned.has(idRaw) ? idRaw : null;
      const confidence: Confidence = rec.confidence === "high" ? "high" : "low";
      const hem = rec.hem_below_outer === true ? true : rec.hem_below_outer === false ? false : null;
      const mix = wordOf(rec.mix, MIX_WORDS, "unclear");
      parsed.push({
        what,
        slot,
        id,
        confidence,
        worn: normalizeWorn(rec.worn),
        hemBelowOuter: hem,
        fit: wordOf(rec.fit, FIT_WORDS, "unclear"),
        length: wordOf(rec.length, LENGTH_WORDS, "unclear"),
        sleeve: shortObserved(rec.sleeve),
        pantWidth: shortObserved(rec.pant_width),
        break: wordOf(rec.break, BREAK_WORDS, "unclear"),
        shoulder: wordOf(rec.shoulder, SHOULDER_WORDS, "unclear"),
        bulkUnderOuter: yesNoOf(rec.bulk_under_outer),
        outerOpen: yesNoOf(rec.outer_open),
        mix: mix === "unclear" ? outfitMix : mix,
      });
    }
  }
  const bySlot = new Map<SeenSlot, SeenPiece>();
  for (const piece of parsed) {
    const prev = bySlot.get(piece.slot);
    if (!prev || (prev.confidence === "low" && piece.confidence === "high")) bySlot.set(piece.slot, piece);
  }
  const matched = SEEN_SLOTS.map((slot) => bySlot.get(slot)).filter((piece): piece is SeenPiece => Boolean(piece?.id));
  const unmatched: string[] = [];
  if (Array.isArray(row.unmatched)) {
    for (const name of row.unmatched) {
      if (typeof name !== "string") continue;
      const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
      if (clean && !unmatched.some((have) => have.toLowerCase() === clean.toLowerCase())) unmatched.push(clean);
    }
  }
  return { matched, unmatched: unmatched.slice(0, MAX_FIXES), hasPerson };
}

export function closetListText(pool: readonly Garment[]): string {
  const header = "id | label | category | subtype | colors";
  const lines = pool.map((g) => {
    const colors = (g.colors ?? []).join(", ");
    return `${g.id} | ${g.name} | ${g.category} | ${g.subtype} | ${colors}`;
  });
  return [header, ...lines].join("\n");
}

export function phaseASystem(frameCount = 1): string {
  const look =
    frameCount > 1
      ? "You look at several photos of the same outfit, angles of one look (front, side, back, motion), and match each visible garment to the closet list. Read drape, back length, sleeve and pant break, and oversized balance across the angles."
      : "You look at one photo of clothes, worn or laid out, and match each visible garment to the closet list.";
  return [
    look,
    "JSON only, no prose. Do not invent a garment that is not visible.",
    "Set has_person to false when no person is in the frame, true when someone is wearing the clothes, and true when you cannot tell.",
    "No shopping, links, prices, brands, house names or scores.",
  ].join(" ");
}

export function phaseAUserText(pool: readonly Garment[], frameCount = 1): string {
  const angles =
    frameCount > 1
      ? "These pictures are angles of the same outfit. Match each garment once. Use every angle for drape, back length, sleeve and pant break, and oversized balance."
      : "This is one photo of the outfit.";
  return [
    "Closet, one piece per line:",
    closetListText(pool),
    "",
    angles,
    'Return JSON only: {"has_person":true,"seen":[{"what":"blue plaid flannel shirt","slot":"top|mid|outer|bottom|shoe|accessory","id":"g_… or null","confidence":"high|low","worn":"tucked|untucked|n/a","hem_below_outer":true,"fit":"slim|regular|relaxed|oversized|unclear","length":"cropped|regular|long|unclear","sleeve":"unclear","pant_width":"unclear","break":"no break|slight|stacked|unclear","shoulder":"on|dropped|unclear","bulk_under_outer":"yes|no|unclear","outer_open":"yes|no|unclear","mix":"cohesive|intentional high-low|clashing|unclear"}],"unmatched":["a piece you can see that is not in the list"]}',
    "has_person is false when the clothes are laid out with nobody in frame, else true. seen is what is worn or laid out, in wear order. id is a closet id when you are sure, else null. An unknown fit value is unclear. unmatched names what you see that is not in the closet.",
  ].join("\n");
}

export function observedSentence(matched: readonly SeenPiece[]): string {
  const bits: string[] = [];
  for (const row of matched) {
    const name = row.what || "a piece";
    if (row.worn === "untucked" && row.hemBelowOuter === true) bits.push(`the ${name} is worn untucked and hangs below the outer layer`);
    else if (row.worn === "untucked") bits.push(`the ${name} is worn untucked`);
    else if (row.worn === "tucked") bits.push(`the ${name} is worn tucked`);
    else if (row.hemBelowOuter === true) bits.push(`the ${name} hangs below the outer layer`);
    if (row.fit !== "unclear") bits.push(`the ${name} fits ${row.fit}`);
    if (row.length !== "unclear") bits.push(`the ${name} length is ${row.length}`);
    if (row.sleeve !== "unclear") bits.push(`the ${name} sleeve is ${row.sleeve}`);
    if (row.pantWidth !== "unclear") bits.push(`the ${name} pant width is ${row.pantWidth}`);
    if (row.break !== "unclear") bits.push(`the ${name} break is ${row.break}`);
    if (row.shoulder !== "unclear") bits.push(`the ${name} shoulder is ${row.shoulder}`);
    if (row.bulkUnderOuter === "yes") bits.push(`the ${name} is bulky under the outer`);
    if (row.outerOpen === "yes") bits.push(`the ${name} is worn open`);
    else if (row.outerOpen === "no" && row.slot === "outer") bits.push(`the ${name} is worn closed`);
  }
  const mix = matched.find((row) => row.mix !== "unclear")?.mix;
  if (mix) bits.push(`the mix reads ${mix}`);
  return bits.length ? bits.join("; ") : "no tuck or hem was clear in the photo";
}

export function phaseBSystem(pool: readonly Garment[], page: StylistPageContext | undefined, observed: string): string {
  return [
    buildAssistantSystem({ pool, ...(page ? { page } : {}) }),
    [
      "PHOTO CHECK",
      "You are checking a photo of an outfit. Call closet_check_look on the matched ids, then closet_suggest_swap if it does not work.",
      `Observed: ${observed}`,
      "Reply with one short verdict line and at most 3 fixes, each a tuck, length, shoe or color change, or a swap to an owned piece by name.",
      "The verdict line is one of: Works. Almost. Doesn't work yet.",
      "Name any piece that is not in the closet in plain words. Never shopping, links, prices, brands, house names, rule ids or scores.",
    ].join("\n"),
  ].join("\n\n");
}

export function phaseBUser(matched: readonly SeenPiece[], unmatched: readonly string[]): string {
  const lines = ["Check this outfit.", "Matched pieces:"];
  if (!matched.length) lines.push("none");
  for (const row of matched) {
    const hem = row.hemBelowOuter === null ? "unclear" : row.hemBelowOuter ? "yes" : "no";
    lines.push(
      `- ${row.id} | ${row.what} | ${row.slot} | worn ${row.worn} | hem_below_outer ${hem} | fit ${row.fit} | length ${row.length} | sleeve ${row.sleeve} | pant_width ${row.pantWidth} | break ${row.break} | shoulder ${row.shoulder} | bulk_under_outer ${row.bulkUnderOuter} | outer_open ${row.outerOpen} | mix ${row.mix}`,
    );
  }
  lines.push("Unmatched:");
  if (!unmatched.length) lines.push("none");
  for (const name of unmatched) lines.push(`- ${name}`);
  lines.push("Call closet_check_look on the matched ids.");
  return lines.join("\n");
}

/**
 * Check my fit, phase B. Not the verdict-and-fixes prompt: four coaching sections
 * and owned swaps, with formality judged as a mix rather than a failure.
 */
export function fitSystem(args: {
  observed: string;
  notes: string;
  likes?: string;
  wearContext?: WearContext;
  possibleMix?: string;
  hardMiss?: string;
  hasPerson?: boolean;
}): string {
  const where = args.wearContext
    ? `He is wearing this for ${wearLabel(args.wearContext)}. Keep the judgement loose: a mix can work when it looks intentional.`
    : "No occasion was chosen. Judge the look on its own terms, not against an occasion.";
  const mix = args.possibleMix
    ? `${POSSIBLE_MIX}. A mixed or high-low look is judged on whether it looks intentional and balanced. Formality spread alone is not a failure.`
    : "A mixed or high-low look is judged on whether it looks intentional and balanced. Formality spread alone is not a failure.";
  const hard = args.hardMiss
    ? `Hard miss, say it in plain words and do not call the look a pass: ${args.hardMiss}`
    : "No hard miss from the closet rules.";
  const clothesOnly = args.hasPerson === false;
  const fitLine = clothesOnly
    ? "fit: no person is in the photo. In Fit & proportion, say plainly that body fit and drape cannot be judged until the clothes are worn. Still note piece-to-piece proportions, such as an oversized top with wide pants. Do not guess how the clothes sit on a body."
    : "fit: how the pieces sit on the body. Oversized top against pant width, shoulder line, sleeve and hem length, trouser break on the shoe. Concrete moves: half-tuck or tuck, cuff or roll a sleeve or hem, a straighter or more tapered pant, a longer or more cropped outer, shoes with more weight. When the photo cannot show something, say so.";
  return [
    clothesOnly
      ? "You are coaching clothes laid out with no person in the photo. He already owns these pieces. Coach matching, layering and swaps as usual."
      : "You are coaching one photo of an outfit he already owns.",
    "JSON only, no prose around it.",
    where,
    mix,
    hard,
    "Return JSON: {\"works\":[\"\"],\"layering\":[\"\"],\"fit\":[\"\"],\"elevate\":[\"\"],\"swaps\":[{\"outId\":\"g_…\",\"inId\":\"g_…\"}]}",
    "Each of works, layering, fit and elevate is 1 to 3 plain lines.",
    "works: colour, texture and balance.",
    "layering: lengths, an untucked hem below the outer, bulk under a jacket, whether the outer is open or closed, and whether a collar shows.",
    fitLine,
    "elevate: 1 to 3 styling tweaks, plus up to 2 swaps. A swap's inId is a closet id. outId is the owned piece it replaces, when there is one. If a piece is not owned, coach how to wear it. Never suggest buying.",
    "No scores, ratings, stars, percentages, links, prices, brands, house names, rule ids or shopping words.",
    args.notes,
    args.likes,
    `Observed: ${args.observed}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function fitUser(matched: readonly SeenPiece[], unmatched: readonly string[]): string {
  const lines = ["Coach this outfit.", "Matched pieces:"];
  if (!matched.length) lines.push("none");
  for (const row of matched) {
    const hem = row.hemBelowOuter === null ? "unclear" : row.hemBelowOuter ? "yes" : "no";
    lines.push(
      `- ${row.id} | ${row.what} | ${row.slot} | worn ${row.worn} | hem_below_outer ${hem} | fit ${row.fit} | length ${row.length} | sleeve ${row.sleeve} | pant_width ${row.pantWidth} | break ${row.break} | shoulder ${row.shoulder} | bulk_under_outer ${row.bulkUnderOuter} | outer_open ${row.outerOpen} | mix ${row.mix}`,
    );
  }
  lines.push("Unmatched, not in the closet. Coach how to wear each one. Do not suggest buying:");
  if (!unmatched.length) lines.push("none");
  for (const name of unmatched) lines.push(`- ${name}`);
  return lines.join("\n");
}

function reportText(report: CheckMyFitReport, unmatched: readonly string[]): string {
  const lines = [...report.works, ...report.layering, ...report.fit, ...report.elevate, ...unmatched.map((name) => unmatchedLine(name))];
  const text = lines.map((line) => line.trim()).filter(Boolean).join("\n");
  return text || CHECK_UNCLEAR_TEXT;
}

async function notesWithin(load: (() => Promise<StylistNote[]>) | undefined, ms: number): Promise<StylistNote[]> {
  if (!load || ms <= 0) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<StylistNote[]>((resolve) => {
    timer = setTimeout(() => resolve([]), ms);
  });
  try {
    return await Promise.race([load().catch(() => [] as StylistNote[]), late]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function seedNotes(rows: readonly StylistNote[]) {
  const notes = memoryNotes();
  for (const row of rows) {
    if (row.supersededAt !== null) continue;
    await notes.insert({ text: row.text, kind: row.kind, topic: row.topic, source: row.source }, row.createdAt);
  }
  return notes;
}

function tokensOf(chars: number): number {
  return Math.ceil(chars / 4);
}

/** Character counts and a 4-characters-per-token estimate. No model call. */
export function outfitPromptSizes(pool: readonly Garment[], page?: StylistPageContext): {
  phaseASystemChars: number;
  phaseAUserChars: number;
  phaseAChars: number;
  phaseATokens: number;
  phaseBSystemChars: number;
  phaseBUserChars: number;
  phaseBToolChars: number;
  phaseBChars: number;
  phaseBTokens: number;
  closetLines: number;
} {
  const phaseASystemChars = phaseASystem().length;
  const phaseAUserChars = phaseAUserText(pool).length;
  const phaseAChars = phaseASystemChars + phaseAUserChars;
  const observed = "the shirt is worn untucked and hangs below the vest";
  const phaseBSystemChars = phaseBSystem(pool, page, observed).length;
  const phaseBUserChars = phaseBUser([], []).length;
  const phaseBToolChars = JSON.stringify(toModelTools(assistantRegistry)).length;
  const phaseBChars = phaseBSystemChars + phaseBUserChars + phaseBToolChars;
  return {
    phaseASystemChars,
    phaseAUserChars,
    phaseAChars,
    phaseATokens: tokensOf(phaseAChars),
    phaseBSystemChars,
    phaseBUserChars,
    phaseBToolChars,
    phaseBChars,
    phaseBTokens: tokensOf(phaseBChars),
    closetLines: pool.length + 1,
  };
}

function isOccasion(raw: unknown): raw is Occasion {
  /* Stored ids only. A family chip is not an occasion for this check yet. */
  return typeof raw === "string" && STORED_OCCASIONS.some((o) => o.id === raw);
}

function askOccasion(page: StylistPageContext | undefined): Occasion {
  return isOccasion(page?.occasion) ? page.occasion : occasionFromPrompt("");
}

function finite(n: unknown): number | undefined {
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function imageProblem(image: string): string | null {
  if (!/^data:image\/(jpeg|jpg|png|webp)(;|,)/i.test(image)) return CHECK_TYPE_TEXT;
  if (dataUrlBytes(image) > CHECK_PHOTO_MAX_BYTES) return CHECK_OVERSIZE_TEXT;
  return null;
}

function frameProblem(image: string): string | null {
  if (!/^data:image\/(jpeg|jpg|png)(;|,)/i.test(image)) return CHECK_TYPE_TEXT;
  return null;
}

/** The frames this check will send. A provided `images` list wins, even when it is empty. */
export function checkFrames(input: CheckOutfitInput): string[] {
  if (Array.isArray(input.images)) return input.images;
  return [input.image];
}

/**
 * Count, type and total size of every frame. Runs before the quota unit.
 * A lone `image` keeps the older 1.5 MB photo cap. A frames list uses the 2.4 MB total.
 */
export function framesProblem(input: CheckOutfitInput): string | null {
  const listed = Array.isArray(input.images);
  const frames = checkFrames(input);
  if (listed) {
    if (frames.length < 1 || frames.length > CHECK_FRAME_MAX) return CHECK_FRAMES_COUNT_TEXT;
    let total = 0;
    for (const frame of frames) {
      const bad = frameProblem(frame);
      if (bad) return bad;
      total += dataUrlBytes(frame);
    }
    if (total > CHECK_FRAMES_MAX_BYTES) return CHECK_FRAMES_OVERSIZE_TEXT;
    return null;
  }
  return imageProblem(input.image);
}

function unclearText(unmatched: readonly string[]): string {
  const lines = unmatched.map((name) => unmatchedLine(name));
  lines.push(CHECK_UNCLEAR_TEXT);
  return lines.join("\n");
}

function gateReason(error: string): "signed_out" | "quota" {
  return error === SIGNED_OUT ? "signed_out" : "quota";
}

function seasonOf(raw: string | undefined, weatherF?: number, date?: string): Season {
  switch (raw) {
    case "spring":
    case "summer":
    case "fall":
    case "winter":
      return raw;
    default: {
      const when = date && /^\d{4}-\d{2}-\d{2}/.test(date) ? new Date(`${date.slice(0, 10)}T12:00:00`) : new Date();
      return seasonFromWeather(weatherF, when);
    }
  }
}

function fitCheckCtx(input: CheckOutfitInput, weatherF: number | undefined, date?: string): CheckCtx {
  const cond = input.page?.conditions;
  const conditions = cond
    ? {
        ...(typeof cond.highF === "number" ? { highF: cond.highF } : {}),
        ...(typeof cond.wet === "boolean" ? { wet: cond.wet } : {}),
        ...(typeof cond.windy === "boolean" ? { windy: cond.windy } : {}),
      }
    : undefined;
  return {
    occasion: input.wearContext ? wearOccasion(input.wearContext) : "weekend",
    season: seasonOf(input.page?.season, weatherF, date),
    ...(weatherF !== undefined ? { weatherF } : {}),
    ...(conditions && Object.keys(conditions).length ? { conditions } : {}),
  };
}

function rememberedBlock(rows: readonly StylistNote[], pool: readonly Garment[], matched: readonly SeenPiece[], unmatched: readonly string[], wear?: WearContext): string {
  const prompt = [wear ? wearLabel(wear) : "", ...matched.map((row) => row.what), ...unmatched].filter(Boolean).join(" ");
  return notesBlock(relevantNotes(rows, { prompt, garments: [...pool] }), [...pool]);
}

/**
 * Run one check. A signed-out caller is refused first. A photo of the wrong type, an
 * oversized photo, or a missing key returns before any quota unit is taken. The one unit
 * is taken after those checks and before any model POST.
 */
export async function checkOutfitCore(input: CheckOutfitInput, deps: CheckOutfitDeps): Promise<CheckOutfitResult> {
  if (deps.identify) {
    const who = await deps.identify();
    if (!who.ok) return { ok: false, error: who.error, reason: gateReason(who.error) };
  }
  const imageError = framesProblem(input);
  if (imageError) return { ok: false, error: imageError, reason: "image" };
  if (!deps.hasKey) return { ok: false, error: CHECK_NO_KEY_TEXT, reason: "no_key" };

  const gate = await deps.gate();
  if (!gate.ok) return { ok: false, error: gate.error, reason: gateReason(gate.error) };

  const tally = { in: 0, out: 0, reasoning: 0, calls: 0 };
  let logged = false;
  const log = (result: CheckOutfitResult): CheckOutfitResult => {
    if (logged) return result;
    logged = true;
    const est = estimateCheckUsd(tally.in, tally.out, tally.reasoning);
    const line = `[closet] checkOutfit tokens in=${tally.in} out=${tally.out} reasoning=${tally.reasoning} calls=${tally.calls} est_usd=${formatUsd(tally.in, tally.out, tally.reasoning)}`;
    console.log(line);
    if (est > CHECK_FLAG_USD) console.log(`[closet] checkOutfit flag est_usd=${est.toFixed(4)} above 0.30`);
    if (deps.dev && result.ok) {
      return { ...result, tokens: { ...tally }, estUsd: est };
    }
    return result;
  };

  const now = deps.now ?? Date.now;
  const started = now();
  const budget = deps.serverMs ?? CHECK_SERVER_MS;
  const deadlineAt = started + budget;
  const controller = new AbortController();
  const remaining = () => Math.max(0, deadlineAt - now());
  const post: XaiPost = async (body, signal) => {
    const r = await deps.post(body, signal);
    if (r.ok) {
      tally.calls += 1;
      const usage = readUsage(r.json);
      if (usage) {
        tally.in += usage.promptTokens;
        tally.out += usage.completionTokens;
        tally.reasoning += usage.reasoningTokens;
      }
    }
    return r;
  };

  try {
    if (remaining() === 0) return log({ ok: false, error: CHECK_TIMEOUT_TEXT, reason: "timeout" });

    const pool = livePool(input.garments ?? []);
    const occasion = askOccasion(input.page);
    const taste = input.taste ? normalizeTaste(input.taste) : emptyTaste();
    const weatherF = finite(input.page?.weatherF) ?? finite(input.weatherF);
    /* Notes are only needed in Phase B. Start the read beside Phase A; notesWithin never rejects. */
    const notesPromise = notesWithin(deps.loadNotes, Math.min(CHECK_NOTES_MS, remaining())).catch(() => [] as StylistNote[]);
    const timer = setTimeout(() => controller.abort(), remaining());
    const fitMode = input.mode === "fit";
    const frames = checkFrames(input);

    try {
      const vision = await xaiVisionJson(post, {
        models: CHECK_VISION_MODELS,
        image: frames[0] ?? input.image,
        ...(frames.length > 1 ? { images: frames } : {}),
        system: phaseASystem(frames.length),
        text: phaseAUserText(pool, frames.length),
        signal: controller.signal,
      });
      if (controller.signal.aborted || now() >= deadlineAt) return log({ ok: false, error: CHECK_TIMEOUT_TEXT, reason: "timeout" });

      const parsed = parseSeen(vision.text, pool);
      const matched = parsed?.matched ?? [];
      const unmatched = parsed?.unmatched ?? [];
      const hasPerson = parsed?.hasPerson ?? true;
      if (matched.length < 2) {
        if (fitMode) {
          const report = shapeFitReport(
            { works: [], layering: [], fit: [CHECK_UNCLEAR_TEXT], elevate: [], swaps: [], hasPerson },
            pool,
            taste,
          );
          return log({
            ok: true,
            text: reportText(report, unmatched),
            garmentIds: matched.map((row) => row.id).filter((id): id is string => Boolean(id)),
            occasion: input.wearContext ? wearOccasion(input.wearContext) : occasion,
            report,
            unmatched,
            hasPerson,
          });
        }
        const text = finalTextLines(unclearText(unmatched), pool);
        return log({ ok: true, text: text === NOT_IN_CLOSET ? CHECK_UNCLEAR_TEXT : text, garmentIds: [], occasion, hasPerson });
      }

      const noteRows = await notesPromise;
      if (remaining() === 0 || controller.signal.aborted) return log({ ok: false, error: CHECK_TIMEOUT_TEXT, reason: "timeout" });
      const notes = await seedNotes(noteRows);

      if (fitMode) {
        const verdict = checkVerdict(matched.map((row) => pool.find((g) => g.id === row.id)).filter((g): g is Garment => Boolean(g)), fitCheckCtx(input, weatherF, deps.date), pool, taste, { formality: "loose" });
        const hardMiss = verdict.state === "doesnt" ? verdict.reason : undefined;
        const observed = observedSentence(matched);
        const likes = tasteProfileBlock(taste, { photo: true });
        const coaching = await xaiChatJson(post, {
          models: CHECK_MODELS,
          system: fitSystem({
            observed,
            notes: rememberedBlock(noteRows, pool, matched, unmatched, input.wearContext),
            ...(likes ? { likes } : {}),
            ...(input.wearContext ? { wearContext: input.wearContext } : {}),
            ...(verdict.possibleMix ? { possibleMix: verdict.possibleMix } : {}),
            ...(hardMiss ? { hardMiss } : {}),
            hasPerson,
          }),
          text: fitUser(matched, unmatched),
          signal: controller.signal,
          maxTokens: 900,
        });
        if (controller.signal.aborted || now() >= deadlineAt) return log({ ok: false, error: CHECK_TIMEOUT_TEXT, reason: "timeout" });
        const parsedReport = parseFitReport(coaching.text, pool, taste);
        if (!parsedReport) throw new AssistantModelError("fit");
        const empty = !parsedReport.works.length && !parsedReport.layering.length && !parsedReport.fit.length && !parsedReport.elevate.length;
        const shaped = empty
          ? shapeFitReport({ ...parsedReport, fit: ["The photo doesn't show enough to judge the fit."] }, pool, taste)
          : parsedReport;
        const report = { ...shaped, hasPerson };
        const spoken = [hardMiss, reportText(report, unmatched)].filter(Boolean).join("\n");
        return log({
          ok: true,
          text: spoken,
          garmentIds: matched.map((row) => row.id).filter((id): id is string => Boolean(id)),
          occasion: input.wearContext ? wearOccasion(input.wearContext) : occasion,
          report,
          unmatched,
          hasPerson,
          ...(hardMiss ? { hardMiss } : {}),
        });
      }

      const ctx: AssistantCtx = {
        pool,
        taste,
        page: input.page ?? { route: "today", onScreenLookIds: [] },
        ...(weatherF !== undefined ? { weatherF } : {}),
        notes,
        today: { drop: null, garments: pool, taste },
        date: deps.date ?? todayISO(),
      };
      const observed = observedSentence(matched);
      const inner = xaiModel(post, {
        models: CHECK_MODELS,
        signal: controller.signal,
        beforeCall: async () => {
          if (controller.signal.aborted || now() >= deadlineAt) {
            controller.abort();
            throw new AssistantTimeoutError();
          }
          return true;
        },
      });
      const model: Model = async (messages, tools) => {
        const reply = await inner(messages, tools);
        if (reply.toolCalls?.length) return reply;
        return { ...reply, text: shapeOutfitReply(reply.text ?? "") };
      };
      const run = await runAssistant({
        model,
        registry: assistantRegistry,
        ctx,
        system: phaseBSystem(pool, input.page, observed),
        prompt: phaseBUser(matched, unmatched),
        maxSteps: CHECK_MAX_STEPS,
        keepLines: true,
      });
      const modelText = run.text === NOT_IN_CLOSET ? "" : run.text;
      const merged = mergeOutfitReply(modelText, unmatched);
      const text = merged ? finalTextLines(merged, pool) : NOT_IN_CLOSET;
      const spoken = text === NOT_IN_CLOSET && unmatched.length ? finalTextLines(unclearText(unmatched), pool) : text;
      if (spoken === NOT_IN_CLOSET || RULE_ID.test(spoken) || HOUSE_WORDS.test(spoken)) {
        return log({ ok: true, text: NOT_IN_CLOSET, garmentIds: [], occasion });
      }
      const ids = run.garmentIds.filter((id) => pool.some((g) => g.id === id));
      return log({ ok: true, text: spoken, garmentIds: ids, occasion, hasPerson });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (err instanceof AssistantTimeoutError || controller.signal.aborted) {
      return log({ ok: false, error: CHECK_TIMEOUT_TEXT, reason: "timeout" });
    }
    if (err instanceof AssistantModelError) return log({ ok: false, error: CHECK_MODEL_TEXT, reason: "model" });
    return log({ ok: false, error: CHECK_MODEL_TEXT, reason: "model" });
  }
}
