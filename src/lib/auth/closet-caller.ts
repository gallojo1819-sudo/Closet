import { createMiddleware } from "@tanstack/react-start";
import { AI_FN_BUCKET, SIGNED_OUT, limitMessageForTier } from "./ai-quota.ts";
import { BETA_CLOSED, callerAccessTier, type AccessTier } from "./beta-access.ts";

/**
 * Who is calling a server function that spends a key. Closet accounts are Supabase Auth,
 * so the client forwards the session's access token and the server verifies it. A missing
 * or bad token is not an error here: `callerId` is null and each handler returns its own
 * failure shape. The Check tab's photo call reuses this under the "vision" bucket.
 *
 *   export const askStylist = createServerFn({ method: "POST" })
 *     .middleware([closetCaller])
 *     .validator(...)
 *     .handler(async ({ data, context }) => {
 *       const gate = await callerGate(context, "askStylist");
 *       if (!gate.ok) return { ok: false, error: gate.error };
 *       ...
 */
export type CallerContext = {
  callerId: string | null;
  sbToken: string | null;
  callerEmail: string | null;
};

export const closetCaller = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    let sbToken: string | undefined;
    try {
      const { getSupabase } = await import("../cloud/client");
      const sb = getSupabase();
      if (sb) sbToken = (await sb.auth.getSession()).data.session?.access_token ?? undefined;
    } catch {
      sbToken = undefined;
    }
    return next({ sendContext: { sbToken } });
  })
  .server(async ({ next, context }) => {
    // ONLY `*.server` modules here. This file is dual client/server.
    const { assertSameSiteRequest } = await import("./isolation.server");
    const { verifyCaller } = await import("./closet-caller.server");
    assertSameSiteRequest();
    const raw = (context as { sbToken?: unknown } | undefined)?.sbToken;
    const caller = await verifyCaller(typeof raw === "string" ? raw : undefined);
    return next({
      context: {
        callerId: caller.userId,
        sbToken: caller.token,
        callerEmail: caller.email,
      } satisfies CallerContext,
    });
  });

export type GateResult = { ok: true } | { ok: false; error: string };

type TakeQuotaFn = (
  callerId: string,
  token: string | null,
  bucket: (typeof AI_FN_BUCKET)[string],
  tier: AccessTier,
) => Promise<{ ok: true } | { ok: false; retryAfterSec: number }>;

let takeQuotaForTests: TakeQuotaFn | null = null;

/** Tests stub the quota take so a denied caller can be shown never to reach it. */
export function setTakeQuotaForTests(fn: TakeQuotaFn | null): void {
  takeQuotaForTests = fn;
}

export function tierOfContext(context: Partial<CallerContext> | null | undefined): AccessTier {
  const env = typeof process !== "undefined" ? process.env : {};
  return callerAccessTier(context?.callerId ?? null, context?.callerEmail ?? null, env);
}

/**
 * Signed out: a refusal. Denied invite: BETA_CLOSED, before any quota take or paid call.
 * Signed in and allowed: one take from the function's bucket, or a plain rate-limit line.
 * A function with no bucket (aiStatus) is gated but not counted.
 */
export async function callerGate(
  context: Partial<CallerContext> | null | undefined,
  fnName: string,
): Promise<GateResult> {
  const callerId = context?.callerId ?? null;
  if (!callerId) return { ok: false, error: SIGNED_OUT };
  const tier = tierOfContext(context);
  if (tier === "denied") return { ok: false, error: BETA_CLOSED };
  const bucket = AI_FN_BUCKET[fnName];
  if (!bucket) return { ok: true };
  const take =
    takeQuotaForTests ??
    (async (id, token, b, t) => {
      const { takeQuota } = await import("./closet-caller.server");
      return takeQuota(id, token, b, t);
    });
  const taken = await take(callerId, context?.sbToken ?? null, bucket, tier);
  if (taken.ok) return { ok: true };
  return { ok: false, error: limitMessageForTier(tier, taken.retryAfterSec) };
}
