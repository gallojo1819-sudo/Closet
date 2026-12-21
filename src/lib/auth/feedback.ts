/**
 * Feedback notes. Text plus an optional category. No rating, no score.
 * Persistence is a structured server log; this file is the validation and the daily cap.
 */
import { SIGNED_OUT } from "./ai-quota.ts";
import { BETA_CLOSED } from "./beta-access.ts";

export const FEEDBACK_MAX = 2000;
export const FEEDBACK_DAILY_CAP = 10;
export const FEEDBACK_CATEGORIES = ["bug", "idea", "look"] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export type FeedbackInput = {
  text?: unknown;
  category?: unknown;
  route?: unknown;
  viewport?: unknown;
  ua?: unknown;
  commit?: unknown;
};

export type FeedbackOk = {
  ok: true;
  text: string;
  category: FeedbackCategory | null;
  route: string;
  viewport: { w: number; h: number } | null;
  ua: string;
  commit: string | null;
};

export type FeedbackErr = { ok: false; error: string };

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseFeedbackCategory(raw: unknown): FeedbackCategory | null | "bad" {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") return "bad";
  const v = raw.trim().toLowerCase();
  if (v === "bug" || v === "idea" || v === "look") return v;
  return "bad";
}

export function validateFeedback(input: FeedbackInput): FeedbackOk | FeedbackErr {
  const text = asString(input.text).trim();
  if (!text) return { ok: false, error: "Write a note first." };
  if (text.length > FEEDBACK_MAX) return { ok: false, error: "Keep it under 2000 characters." };
  const category = parseFeedbackCategory(input.category);
  if (category === "bad") return { ok: false, error: "Pick Bug, Idea, or Look issue." };
  const route = asString(input.route).slice(0, 200);
  let viewport: { w: number; h: number } | null = null;
  if (input.viewport && typeof input.viewport === "object") {
    const v = input.viewport as { w?: unknown; h?: unknown };
    const w = typeof v.w === "number" && Number.isFinite(v.w) ? Math.round(v.w) : NaN;
    const h = typeof v.h === "number" && Number.isFinite(v.h) ? Math.round(v.h) : NaN;
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) viewport = { w, h };
  }
  const ua = asString(input.ua).slice(0, 400);
  const commitRaw = asString(input.commit).trim();
  const commit = commitRaw ? commitRaw.slice(0, 64) : null;
  return { ok: true, text, category, route, viewport, ua, commit };
}

export type FeedbackCaller = {
  callerId: string | null;
  email: string | null;
  tier: "owner" | "beta" | "denied" | "signed_out";
};

export type SendFeedbackResult = { ok: true } | { ok: false; error: string };

/**
 * Shared handler body: signed-out and denied never log. Tests call this with a fake caller.
 * Rate limit is in-memory per instance (10 per user per UTC day).
 */
export async function handleSendFeedback(opts: {
  caller: FeedbackCaller;
  input: FeedbackInput;
  store: Map<string, number>;
  now?: number;
  log?: (line: string) => void;
  webhook?: (payload: Record<string, unknown>) => Promise<void>;
}): Promise<SendFeedbackResult> {
  if (!opts.caller.callerId || opts.caller.tier === "signed_out") {
    return { ok: false, error: SIGNED_OUT };
  }
  if (opts.caller.tier === "denied") {
    return { ok: false, error: BETA_CLOSED };
  }
  const parsed = validateFeedback(opts.input);
  if (!parsed.ok) return parsed;
  const slot = takeFeedbackSlot(opts.store, opts.caller.callerId, opts.now ?? Date.now());
  if (!slot.ok) return slot;
  const payload = {
    kind: "closet_feedback",
    userId: opts.caller.callerId,
    email: opts.caller.email,
    category: parsed.category,
    text: parsed.text,
    route: parsed.route,
    viewport: parsed.viewport,
    ua: parsed.ua,
    commit: parsed.commit,
    at: new Date(opts.now ?? Date.now()).toISOString(),
  };
  (opts.log ?? console.log)(JSON.stringify(payload));
  if (opts.webhook) {
    try {
      await opts.webhook(payload);
    } catch {
      /* best-effort */
    }
  }
  return { ok: true };
}

/** In-memory per instance: 10 notes per user per UTC day. A cold start resets the count. */
export function takeFeedbackSlot(
  store: Map<string, number>,
  userId: string,
  now: number,
  cap: number = FEEDBACK_DAILY_CAP,
): { ok: true } | { ok: false; error: string } {
  const day = new Date(now).toISOString().slice(0, 10);
  const suffix = `|${day}`;
  for (const key of [...store.keys()]) {
    if (!key.endsWith(suffix)) store.delete(key);
  }
  const key = `${userId}${suffix}`;
  const used = store.get(key) ?? 0;
  if (used >= cap) return { ok: false, error: "That's enough notes for today." };
  store.set(key, used + 1);
  return { ok: true };
}
