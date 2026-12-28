/**
 * Soft monthly Lens cap. One map per instance: a cold start resets it.
 * Owner 400 searches a month. Beta 60. Not an environment variable.
 */
import { takeLensMonth, lensMonthlyCapFor } from "./ai-quota.ts";
import type { AccessTier } from "./beta-access.ts";

const months = new Map<string, number>();

export function takeLensMonthFor(
  userId: string | null,
  tier: AccessTier = "owner",
): { ok: true } | { ok: false } {
  if (!userId) return { ok: false };
  return takeLensMonth(months, userId, Date.now(), lensMonthlyCapFor(tier));
}
