/**
 * Invite check and feedback. Both sit behind closetCaller. Neither spends an AI key.
 */
import { createServerFn } from "@tanstack/react-start";
import { closetCaller } from "./closet-caller.ts";
import { callerAccessTier } from "./beta-access.ts";
import { handleSendFeedback, type FeedbackInput, type SendFeedbackResult } from "./feedback.ts";

export type BetaAccessTier = "owner" | "beta" | "denied" | "signed_out";

export const betaAccess = createServerFn({ method: "GET" })
  .middleware([closetCaller])
  .handler(async ({ context }): Promise<{ tier: BetaAccessTier }> => {
    const callerId = context.callerId ?? null;
    if (!callerId) return { tier: "signed_out" };
    const env = typeof process !== "undefined" ? process.env : {};
    return { tier: callerAccessTier(callerId, context.callerEmail ?? null, env) };
  });

const feedbackSlots = new Map<string, number>();

export type { SendFeedbackResult };

async function postFeedbackWebhook(payload: Record<string, unknown>): Promise<void> {
  const url = typeof process !== "undefined" ? process.env.FEEDBACK_WEBHOOK_URL : undefined;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    /* best-effort: a webhook miss does not fail the note */
  }
}

export const sendFeedback = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: FeedbackInput) => input)
  .handler(async ({ data, context }): Promise<SendFeedbackResult> => {
    const callerId = context.callerId ?? null;
    const env = typeof process !== "undefined" ? process.env : {};
    const tier = callerId
      ? callerAccessTier(callerId, context.callerEmail ?? null, env)
      : "signed_out";
    return handleSendFeedback({
      caller: {
        callerId,
        email: context.callerEmail ?? null,
        tier: callerId ? tier : "signed_out",
      },
      input: data ?? {},
      store: feedbackSlots,
      webhook: postFeedbackWebhook,
    });
  });
