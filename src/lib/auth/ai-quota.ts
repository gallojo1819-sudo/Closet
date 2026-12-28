/**
 * Per-account AI quota, pure. No Supabase, no TanStack, no Vite: node --test loads it as is.
 * The durable counter lives in the ai_quota_take RPC; this file holds the buckets, the
 * limits, and the in-memory fallback one serverless instance uses when the RPC is missing.
 */

import { BETA_CLOSED, type AccessTier } from "./beta-access.ts";

export type AiBucket = "chat" | "vision" | "image" | "search" | "lens" | "outfit_check" | "tryon" | "cleanup";

/**
 * Every server function that spends a key, by the bucket it draws on. aiStatus is gated but not bucketed.
 * `cleanup` is not listed: printGarment stays on `image`, and the cleanup branch takes `cleanup` itself.
 */
export const AI_FN_BUCKET: Record<string, AiBucket> = {
  askStylist: "chat",
  trendLayer: "chat",
  composeChapter: "chat",
  judgeChapter: "chat",
  describeCover: "chat",
  tagGarment: "vision",
  classifyScan: "vision",
  scanGroup: "vision",
  judgeHeldPlate: "vision",
  judgeSingleGarment: "vision",
  identifyPiece: "vision",
  printGarment: "image",
  extractGarment: "image",
  recolorCover: "image",
  onMePreview: "image",
  tryOnPass: "tryon",
  onMePass: "tryon",
  findOfficialCover: "search",
  matchUploadCover: "search",
  lensVisualMatches: "lens",
  searchOfficial: "search",
  fetchListing: "search",
  checkOutfit: "outfit_check",
  askAboutLook: "outfit_check",
  tailorCheck: "outfit_check",
  tailorPreview: "image",
};

export type AiLimit = { hour: number; day: number };

/* Sized so one 30-piece add session (about 4 vision, 2 image and 1 search call per piece) stays under the hour. */
const DEFAULT_LIMITS: Record<AiBucket, AiLimit> = {
  chat: { hour: 60, day: 300 },
  vision: { hour: 300, day: 1500 },
  image: { hour: 150, day: 600 },
  search: { hour: 100, day: 400 },
  lens: { hour: 40, day: 80 },
  /* One garment pass is one unit, dedicated or grok. A three-piece look is three. */
  tryon: { hour: 30, day: 90 },
  /* One photo check or one look ask is one unit. 20 a day, shared, is the approved cap. */
  outfit_check: { hour: 20, day: 20 },
  /* Opt-in clean-up only. About 5¢ each, so 60 a day is about $3. Taken beside the image bucket. */
  cleanup: { hour: 30, day: 60 },
};

export const HOUR_SECONDS = 3600;
export const DAY_SECONDS = 86400;

/**
 * JOE SETS THIS.
 * Soft extra on top of the durable cleanup bucket (30 an hour, 60 a day, about $3 a day).
 * This map lives on one server instance: a cold start resets it, and other instances do not share it.
 * The real ceiling is the cleanup bucket, taken through ai_quota_take. Raise or lower the number here.
 * This is not an environment variable.
 */
export const CLEANUP_MONTHLY_CAP = 200;

/** Owner Lens searches per UTC month. Beta uses BETA via lensMonthlyCapFor. */
export const LENS_MONTHLY_CAP = 400;
export const BETA_LENS_MONTHLY_CAP = 60;

export function lensMonthlyCapFor(tier: "owner" | "beta" | "denied"): number {
  return tier === "beta" ? BETA_LENS_MONTHLY_CAP : LENS_MONTHLY_CAP;
}

/** UTC month. Increments only when allowed. Same shape as the clean-up month cap. */
export function takeLensMonth(
  store: Map<string, number>,
  userId: string,
  now: number,
  cap: number = LENS_MONTHLY_CAP,
): { ok: true } | { ok: false } {
  const month = cleanupMonthKey(now);
  const suffix = `|${month}`;
  for (const key of [...store.keys()]) {
    if (!key.endsWith(suffix)) store.delete(key);
  }
  const key = `${userId}|lens|${month}`;
  const used = store.get(key) ?? 0;
  if (used >= cap) return { ok: false };
  store.set(key, used + 1);
  return { ok: true };
}

/** UTC month, so the cap resets on the first of the month. */
export function cleanupMonthKey(now: number): string {
  const d = new Date(now);
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${d.getUTCFullYear()}-${month}`;
}

/**
 * One Clean it up render against the monthly cap. Increments only when allowed.
 * Drops other months so the map does not grow. The server holds the map; this function is pure.
 */
export function takeCleanupMonth(
  store: Map<string, number>,
  userId: string,
  now: number,
  cap: number = CLEANUP_MONTHLY_CAP,
): { ok: true } | { ok: false } {
  const month = cleanupMonthKey(now);
  const suffix = `|${month}`;
  for (const key of [...store.keys()]) {
    if (!key.endsWith(suffix)) store.delete(key);
  }
  const key = `${userId}|cleanup|${month}`;
  const used = store.get(key) ?? 0;
  if (used >= cap) return { ok: false };
  store.set(key, used + 1);
  return { ok: true };
}

/**
 * Durable day bucket first, then the in-memory month, then the edit.
 * A denied day never calls the edit.
 */
export async function runCleanupPrint<T>(input: {
  callerId: string | null;
  takeDay: () => Promise<QuotaTake>;
  takeMonth: () => { ok: true } | { ok: false; error: string };
  edit: () => Promise<T>;
  limitCopy?: (retryAfterSec: number) => string;
}): Promise<T | { ok: false; error: string }> {
  if (!input.callerId) return { ok: false, error: SIGNED_OUT };
  const day = await input.takeDay();
  if (!day.ok) return { ok: false, error: (input.limitCopy ?? limitMessage)(day.retryAfterSec) };
  const month = input.takeMonth();
  if (!month.ok) return month;
  return input.edit();
}

function envNumber(name: string): number | null {
  if (typeof process === "undefined" || !process.env) return null;
  const raw = process.env[name];
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

/** Defaults, with AI_LIMIT_<BUCKET>_HOUR / _DAY overrides read on the server only. */
export function readAiLimits(): Record<AiBucket, AiLimit> {
  const out = {} as Record<AiBucket, AiLimit>;
  for (const bucket of Object.keys(DEFAULT_LIMITS) as AiBucket[]) {
    const upper = bucket.toUpperCase();
    out[bucket] = {
      hour: envNumber(`AI_LIMIT_${upper}_HOUR`) ?? DEFAULT_LIMITS[bucket].hour,
      day: envNumber(`AI_LIMIT_${upper}_DAY`) ?? DEFAULT_LIMITS[bucket].day,
    };
  }
  return out;
}

export const AI_LIMITS: Record<AiBucket, AiLimit> = readAiLimits();

/* Tighter than the owner: a 30-piece group add is about 4 vision calls per piece. */
const DEFAULT_BETA_LIMITS: Record<AiBucket, AiLimit> = {
  chat: { hour: 30, day: 100 },
  vision: { hour: 120, day: 400 },
  image: { hour: 40, day: 120 },
  search: { hour: 30, day: 80 },
  lens: { hour: 8, day: 12 },
  tryon: { hour: 5, day: 15 },
  outfit_check: { hour: 10, day: 15 },
  cleanup: { hour: 10, day: 20 },
};

/** Defaults, with AI_BETA_LIMIT_<BUCKET>_HOUR / _DAY overrides read on the server only. */
export function readBetaLimits(): Record<AiBucket, AiLimit> {
  const out = {} as Record<AiBucket, AiLimit>;
  for (const bucket of Object.keys(DEFAULT_BETA_LIMITS) as AiBucket[]) {
    const upper = bucket.toUpperCase();
    out[bucket] = {
      hour: envNumber(`AI_BETA_LIMIT_${upper}_HOUR`) ?? DEFAULT_BETA_LIMITS[bucket].hour,
      day: envNumber(`AI_BETA_LIMIT_${upper}_DAY`) ?? DEFAULT_BETA_LIMITS[bucket].day,
    };
  }
  return out;
}

export const BETA_LIMITS: Record<AiBucket, AiLimit> = readBetaLimits();

/** Owner keeps today's caps. Beta uses the tighter table. Denied never reaches a take. */
export function limitsForTier(tier: AccessTier): Record<AiBucket, AiLimit> {
  if (tier === "beta") return BETA_LIMITS;
  return AI_LIMITS;
}

/** The start of the window holding `now` (ms since epoch), in ms. */
export function windowStart(now: number, seconds: number): number {
  const size = seconds * 1000;
  return Math.floor(now / size) * size;
}

export type QuotaTake = { ok: true } | { ok: false; retryAfterSec: number };

function keyOf(userId: string, bucket: AiBucket, kind: "h" | "d", start: number): string {
  return `${userId}|${bucket}|${kind}|${start}`;
}

function startOfKey(key: string): number {
  const n = Number(key.slice(key.lastIndexOf("|") + 1));
  return Number.isFinite(n) ? n : 0;
}

/**
 * The in-memory counter for one instance. Checks the hour and the day window,
 * increments only when both allow, and prunes keys older than two days.
 */
export function takeLocal(
  store: Map<string, number>,
  userId: string,
  bucket: AiBucket,
  now: number,
  limits: Record<AiBucket, AiLimit> = AI_LIMITS,
): QuotaTake {
  const stale = now - 2 * DAY_SECONDS * 1000;
  for (const key of [...store.keys()]) {
    if (startOfKey(key) < stale) store.delete(key);
  }
  const hourStart = windowStart(now, HOUR_SECONDS);
  const dayStart = windowStart(now, DAY_SECONDS);
  const hourKey = keyOf(userId, bucket, "h", hourStart);
  const dayKey = keyOf(userId, bucket, "d", dayStart);
  const hourUsed = store.get(hourKey) ?? 0;
  const dayUsed = store.get(dayKey) ?? 0;
  const limit = limits[bucket];
  if (hourUsed >= limit.hour) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((hourStart + HOUR_SECONDS * 1000 - now) / 1000)) };
  }
  if (dayUsed >= limit.day) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((dayStart + DAY_SECONDS * 1000 - now) / 1000)) };
  }
  store.set(hourKey, hourUsed + 1);
  store.set(dayKey, dayUsed + 1);
  return { ok: true };
}

export const SIGNED_OUT = "Sign in to use this.";

/** "Too many requests. Try again in 12 min." */
export function limitMessage(retryAfterSec: number): string {
  const sec = Math.max(1, Math.ceil(retryAfterSec));
  if (sec < 60) return "Too many requests. Try again in a minute.";
  const min = Math.ceil(sec / 60);
  if (min < 120) return `Too many requests. Try again in ${min} min.`;
  const hr = Math.ceil(min / 60);
  return `Too many requests. Try again in ${hr} hr.`;
}

/** "You've hit today's beta limit for this. Try again in 12 min." */
export function betaLimitMessage(retryAfterSec: number): string {
  const sec = Math.max(1, Math.ceil(retryAfterSec));
  if (sec < 60) return "You've hit today's beta limit for this. Try again in a minute.";
  const min = Math.ceil(sec / 60);
  if (min < 120) return `You've hit today's beta limit for this. Try again in ${min} min.`;
  const hr = Math.ceil(min / 60);
  return `You've hit today's beta limit for this. Try again in ${hr} hr.`;
}

export function limitMessageForTier(tier: AccessTier, retryAfterSec: number): string {
  return tier === "beta" ? betaLimitMessage(retryAfterSec) : limitMessage(retryAfterSec);
}

/** A gate answer the client should not retry. */
export function isGateMessage(error: string | undefined | null): boolean {
  if (!error) return false;
  return (
    error === SIGNED_OUT ||
    error === BETA_CLOSED ||
    error.startsWith("Too many requests") ||
    error.startsWith("You've hit today's beta limit")
  );
}
