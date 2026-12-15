/**
 * Server-only monthly Clean it up counter. The number Joe sets is CLEANUP_MONTHLY_CAP
 * in ai-quota.ts. One map per instance, same floor as the hour/day fallback: a new
 * instance starts at zero, and the hour/day image bucket still applies on every call.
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
