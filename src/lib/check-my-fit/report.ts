/**
 * The Check my fit report. Pure: no React, no store, no model call.
 * Every line that leaves here has already lost scores, links, shopping words,
 * house names and rule ids. A swap that is not an owned, live, un-vetoed piece
 * is dropped, so the sheet never points at something he does not own.
 */
import { livePool } from "../rack.ts";
import { DELETED_SNEAKERS } from "../stylist/deleted.ts";
import { emptyTaste, pieceVetoIds, type TasteMemory } from "../taste.ts";
import type { Garment } from "../types.ts";
import { HOUSE_WORDS, RULE_ID } from "../outfit-check.ts";

export type FitSwap = { outId?: string; inId: string };

export type CheckMyFitReport = {
  works: string[];
  layering: string[];
  fit: string[];
  elevate: string[];
  swaps: FitSwap[];
  /** False when the photo is clothes only, with no person in frame. Absent means a person was in frame. */
  hasPerson?: boolean;
};

export const FIT_SECTIONS = ["works", "layering", "fit", "elevate"] as const;
export type FitSection = (typeof FIT_SECTIONS)[number];

/** One section shows at most three lines. The sheet shows at most two swaps. */
export const FIT_LINES = 3;
export const FIT_SWAPS = 2;

/** Fresh each call: a /g literal keeps lastIndex and would skip the next line. */
function scrubFitLine(raw: string): string {
  return raw
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/\b\d{1,3}\s*\/\s*10\b/gi, " ")
    .replace(/\b\d{1,3}\s*%/gi, " ")
    .replace(/\b\d{1,3}\s*percent\b/gi, " ")
    .replace(/\b(?:scores?|ratings?|grades?)\b/gi, " ")
    .replace(/\b(?:[1-5]|one|two|three|four|five)\s+stars?\b/gi, " ")
    .replace(/\b(?:buy|buying|shop|shops|shopping|store|stores|purchase|retail)\b/gi, " ")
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

/** A coaching line with the banned words cut out, or null when nothing readable is left. */
export function cleanFitLine(raw: string): string | null {
  const line = scrubFitLine(raw)
    .replace(/\s+/g, " ")
    .replace(/\s+([,.])/g, "$1")
    .trim();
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
  if (/\b(?:scores?|ratings?|grades?)\b/i.test(line) || /\b(?:[1-5]|one|two|three|four|five)\s+stars?\b/i.test(line)) return null;
  return line;
}

function linesOf(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const line = cleanFitLine(item);
    if (!line || out.some((have) => have.toLowerCase() === line.toLowerCase())) continue;
    out.push(line);
    if (out.length >= FIT_LINES) break;
  }
  return out;
}

function swapOf(raw: unknown): FitSwap | null {
  const row = asRecord(raw);
  if (!row) return null;
  const inId = typeof row.inId === "string" ? row.inId.trim() : "";
  if (!inId) return null;
  const outRaw = typeof row.outId === "string" ? row.outId.trim() : "";
  return outRaw ? { outId: outRaw, inId } : { inId };
}

/**
 * Keep a swap only when every id it names is in the live closet, not deleted,
 * and not vetoed. A bad outId is dropped with the swap: the suggestion would
 * name a piece he does not have.
 */
export function keepOwnedSwaps(
  swaps: readonly FitSwap[],
  pool: readonly Garment[],
  taste: TasteMemory = emptyTaste(),
): FitSwap[] {
  const live = new Set(livePool([...pool]).map((g) => g.id));
  const deleted = new Set<string>(DELETED_SNEAKERS);
  const vetoed = pieceVetoIds(taste);
  const out: FitSwap[] = [];
  const seen = new Set<string>();
  for (const swap of swaps) {
    if (!live.has(swap.inId) || deleted.has(swap.inId) || vetoed.has(swap.inId)) continue;
    if (swap.outId && (!live.has(swap.outId) || deleted.has(swap.outId) || vetoed.has(swap.outId))) continue;
    if (swap.outId === swap.inId) continue;
    const key = `${swap.outId ?? ""}>${swap.inId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(swap.outId ? { outId: swap.outId, inId: swap.inId } : { inId: swap.inId });
    if (out.length >= FIT_SWAPS) break;
  }
  return out;
}

/** Sanitise every line. When a closet is passed, swaps shrink to owned pieces. */
export function shapeFitReport(
  report: CheckMyFitReport,
  pool?: readonly Garment[],
  taste: TasteMemory = emptyTaste(),
): CheckMyFitReport {
  const swaps = (report.swaps ?? [])
    .map((swap) => swapOf(swap))
    .filter((swap): swap is FitSwap => Boolean(swap));
  return {
    works: linesOf(report.works),
    layering: linesOf(report.layering),
    fit: linesOf(report.fit),
    elevate: linesOf(report.elevate),
    swaps: pool ? keepOwnedSwaps(swaps, pool, taste) : swaps.slice(0, FIT_SWAPS),
    ...(typeof report.hasPerson === "boolean" ? { hasPerson: report.hasPerson } : {}),
  };
}

/** The model's JSON, or null when it is not a report. Lines are sanitised. */
export function parseFitReport(
  text: string,
  pool?: readonly Garment[],
  taste?: TasteMemory,
): CheckMyFitReport | null {
  const body = jsonObject(text);
  if (!body) return null;
  const swaps: FitSwap[] = [];
  if (Array.isArray(body.swaps)) {
    for (const item of body.swaps) {
      const swap = swapOf(item);
      if (swap) swaps.push(swap);
    }
  }
  return shapeFitReport(
    {
      works: linesOf(body.works),
      layering: linesOf(body.layering),
      fit: linesOf(body.fit),
      elevate: linesOf(body.elevate),
      swaps,
    },
    pool,
    taste,
  );
}
