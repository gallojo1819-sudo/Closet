import { createClient } from "@supabase/supabase-js";
import { readSupabaseEnv } from "../cloud/env.ts";
import { rpcFailurePlan } from "../cloud/commit.ts";
import {
  DAY_SECONDS,
  HOUR_SECONDS,
  limitsForTier,
  takeLocal,
  type AiBucket,
  type QuotaTake,
} from "./ai-quota.ts";
import { DEV_CALLER_ID, callerAccessTier, type AccessTier } from "./beta-access.ts";

/**
 * Server half of `closetCaller` (`.server.ts`: never shipped to the browser).
 * Verifies the caller's Supabase access token and takes one unit of quota.
 * No service-role key: the quota RPC runs as the caller, under RLS.
 */

/** The caller when no Supabase env is set outside production: local dev with no account. */
export const DEV_CALLER = DEV_CALLER_ID;

export type VerifiedCaller = { userId: string | null; token: string | null; email: string | null };

type ClaimsAuth = {
  getClaims?: (jwt: string) => Promise<{
    data: { claims?: { sub?: unknown; email?: unknown } } | null;
    error: unknown;
  }>;
  getUser: (jwt: string) => Promise<{ data: { user: { id: string; email?: string | null } | null }; error: unknown }>;
};

function serverClient(url: string, key: string, token?: string) {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(token ? { global: { headers: { Authorization: `Bearer ${token}` } } } : {}),
  });
}

function emailOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

async function emailFromUser(auth: ClaimsAuth, token: string): Promise<string | null> {
  const { data, error } = await auth.getUser(token);
  if (error || !data.user?.id) return null;
  return emailOf(data.user.email);
}

/** The verified user id and email, or null. Never throws, never logs the token. Never trusts a client-sent email. */
export async function verifyCaller(token?: string | null): Promise<VerifiedCaller> {
  const { url, key } = readSupabaseEnv();
  if (!url || !key) {
    /* No account env: local dev. In production this fails closed. */
    if (process.env.VERCEL_ENV !== "production") return { userId: DEV_CALLER, token: null, email: null };
    return { userId: null, token: null, email: null };
  }
  if (!token) return { userId: null, token: null, email: null };
  try {
    const auth = serverClient(url, key).auth as unknown as ClaimsAuth;
    if (typeof auth.getClaims === "function") {
      const { data, error } = await auth.getClaims(token);
      const sub = data?.claims?.sub;
      if (!error && typeof sub === "string" && sub) {
        const claimed = emailOf(data?.claims?.email);
        const email = claimed ?? (await emailFromUser(auth, token));
        return { userId: sub, token, email };
      }
      return { userId: null, token: null, email: null };
    }
    const { data, error } = await auth.getUser(token);
    if (error || !data.user?.id) return { userId: null, token: null, email: null };
    return { userId: data.user.id, token, email: emailOf(data.user.email) };
  } catch {
    return { userId: null, token: null, email: null };
  }
}

/* The per-instance fallback. Vercel spreads calls over instances, so this is a floor, not the law. */
const local = new Map<string, number>();
/** Null until the RPC answers once. False after it reported missing: the instance stops asking. */
let rpcOk: boolean | null = null;

type TakeRow = { ok?: boolean; used?: number; limit?: number; reset_at?: string; reason?: string };

function secondsUntil(resetAt: string | undefined, now: number, windowSeconds: number): number {
  const at = resetAt ? Date.parse(resetAt) : NaN;
  if (Number.isFinite(at) && at > now) return Math.ceil((at - now) / 1000);
  return windowSeconds;
}

/** Which counter this instance is using right now. For logs and tests. */
export function quotaStore(): "rpc" | "local" | "unknown" {
  if (rpcOk === true) return "rpc";
  if (rpcOk === false) return "local";
  return "unknown";
}

export function tierForCaller(callerId: string, email: string | null): AccessTier {
  return callerAccessTier(callerId, email, process.env);
}

/**
 * One take for the hour and the day window. The RPC when it is there; otherwise the
 * local counter. A missing function is remembered for the life of the instance. An
 * RPC hiccup never blocks the caller and never opens the gate past the local limit.
 * Limits follow the caller's tier: owner keeps today's caps, beta uses BETA_LIMITS.
 */
export async function takeQuota(
  callerId: string,
  token: string | null,
  bucket: AiBucket,
  tier: AccessTier = "owner",
): Promise<QuotaTake> {
  const now = Date.now();
  const limits = limitsForTier(tier === "denied" ? "owner" : tier);
  const fallback = () => takeLocal(local, callerId, bucket, now, limits);
  if (callerId === DEV_CALLER || !token || rpcOk === false) return fallback();
  const { url, key } = readSupabaseEnv();
  if (!url || !key) return fallback();
  const windowLimits = limits[bucket];
  try {
    const sb = serverClient(url, key, token);
    const windows: [number, number][] = [
      [HOUR_SECONDS, windowLimits.hour],
      [DAY_SECONDS, windowLimits.day],
    ];
    for (const [seconds, limit] of windows) {
      const { data, error } = await sb.rpc("ai_quota_take", {
        p_bucket: bucket,
        p_window_seconds: seconds,
        p_limit: limit,
      });
      if (error) {
        if (rpcFailurePlan(error) === "fallback") rpcOk = false;
        return fallback();
      }
      rpcOk = true;
      const row = (data ?? {}) as TakeRow;
      if (row.reason === "signed_out") return fallback();
      if (!row.ok) return { ok: false, retryAfterSec: secondsUntil(row.reset_at, now, seconds) };
    }
    return { ok: true };
  } catch {
    return fallback();
  }
}
