/**
 * Soft monthly extra. One map per instance: a cold start resets it, and it is not shared
 * across instances. The durable ceiling is the cleanup bucket (30/hour, 60/day) via takeQuota.
 * The number Joe sets is CLEANUP_MONTHLY_CAP in ai-quota.ts.
 */
import { CLEANUP_MONTHLY_CAP, takeCleanupMonth } from "./ai-quota.ts";

const months = new Map<string, number>();

export const CLEANUP_MONTH_LIMIT = "Clean-up limit reached for this month.";

export function takeCleanupMonthFor(userId: string | null): { ok: true } | { ok: false; error: string } {
  if (!userId) return { ok: false, error: CLEANUP_MONTH_LIMIT };
  const taken = takeCleanupMonth(months, userId, Date.now(), CLEANUP_MONTHLY_CAP);
  if (!taken.ok) return { ok: false, error: CLEANUP_MONTH_LIMIT };
  return { ok: true };
}
