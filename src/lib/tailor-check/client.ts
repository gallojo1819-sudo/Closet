/**
 * The sheet's side of a tailor check: wait for the server. A miss shows a plain line.
 */
import { CHECK_DEADLINE_MS } from "../ai-budget.ts";
import { askWithDeadline } from "../stylist-session.ts";
import { TAILOR_TIMEOUT_TEXT } from "./copy.ts";
import type { TailorCheckInput, TailorCheckResult } from "./core.ts";

export type TailorCheckCaller = (input: TailorCheckInput) => Promise<TailorCheckResult>;

/** The server reply, or the timeout line once CHECK_DEADLINE_MS has passed. */
export async function submitTailorCheck(
  input: TailorCheckInput,
  deps: { check: TailorCheckCaller; deadlineMs?: number },
): Promise<TailorCheckResult> {
  const res = await askWithDeadline(deps.check(input), deps.deadlineMs ?? CHECK_DEADLINE_MS);
  if (res === null) return { ok: false, error: TAILOR_TIMEOUT_TEXT, reason: "timeout" };
  return res;
}
