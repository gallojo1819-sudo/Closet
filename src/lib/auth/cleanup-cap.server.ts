/**
 * Soft monthly extra. One map per instance: a cold start resets it, and it is not shared
 * across instances. The durable ceiling is the cleanup bucket via takeQuota.
 * Owner stays at CLEANUP_MONTHLY_CAP (200). Beta uses BETA_CLEANUP_MONTHLY_CAP (40).
 */
import { CLEANUP_MONTHLY_CAP, takeCleanupMonth } from "./ai-quota.ts";
import type { AccessTier } from "./beta-access.ts";

const months = new Map<string, number>();

export const CLEANUP_MONTH_LIMIT = "Clean-up limit reached for this month.";

/** Beta monthly clean-up cap. Owner stays at 200. */
export const BETA_CLEANUP_MONTHLY_CAP = 40;

export function cleanupMonthlyCapFor(tier: AccessTier): number {
  return tier === "beta" ? BETA_CLEANUP_MONTHLY_CAP : CLEANUP_MONTHLY_CAP;
}

export function takeCleanupMonthFor(
  userId: string | null,
  tier: AccessTier = "owner",
): { ok: true } | { ok: false; error: string } {
  if (!userId) return { ok: false, error: CLEANUP_MONTH_LIMIT };
  const taken = takeCleanupMonth(months, userId, Date.now(), cleanupMonthlyCapFor(tier));
  if (!taken.ok) return { ok: false, error: CLEANUP_MONTH_LIMIT };
  return { ok: true };
}
