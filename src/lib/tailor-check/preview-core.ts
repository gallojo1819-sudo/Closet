/**
 * Tailor preview, pure core. One image edit of the mirror photo. Signed-out, a bad
 * image, an ineligible report and a missing key spend nothing. The gate is taken
 * once, after those checks, and there is no retry.
 */
import { CHECK_FRAMES_MAX_BYTES, ONME_TIMEOUT_MS } from "../ai-budget.ts";
import { SIGNED_OUT } from "../auth/ai-quota.ts";
import type { GateResult } from "../auth/closet-caller.ts";
import { cleanupEditFields } from "../clean-up.ts";
import { dataUrlBytes, CHECK_OVERSIZE_TEXT, CHECK_TYPE_TEXT } from "../outfit-check-copy.ts";
import { IMAGINE_MODEL } from "../tryon/model.ts";
import {
  TAILOR_PREVIEW_FAILED,
  TAILOR_PREVIEW_NO_KEY,
  TAILOR_PREVIEW_NOT_ELIGIBLE,
  TAILOR_PREVIEW_TIMEOUT,
} from "./copy.ts";
import { previewableTailorCalls, tailorPreviewPrompt } from "./preview-prompt.ts";
import type { TailorCall, TailorReport } from "./report.ts";

export type TailorPreviewInput = {
  image: string;
  status: TailorReport["status"];
  calls: TailorCall[];
};

export type TailorPreviewResult =
  | { ok: true; image: string }
  | {
      ok: false;
      error: string;
      reason: "signed_out" | "quota" | "no_key" | "timeout" | "model" | "image" | "not_eligible";
    };

export type TailorPreviewPost = (
  body: unknown,
  signal?: AbortSignal,
) => Promise<{ ok: boolean; json: unknown; error?: string }>;

export type TailorPreviewRead = (
  json: unknown,
  timeoutMs: number,
) => Promise<{ ok: true; image: string } | { ok: false; error: string }>;

export type TailorPreviewDeps = {
  post: TailorPreviewPost;
  gate: () => Promise<GateResult>;
  identify?: () => Promise<GateResult>;
  hasKey: boolean;
  readImage: TailorPreviewRead;
  now?: () => number;
  timeoutMs?: number;
};

function gateReason(error: string): "signed_out" | "quota" {
  return error === SIGNED_OUT ? "signed_out" : "quota";
}

function imageProblem(image: string): string | null {
  if (!/^data:image\/(jpeg|jpg|png|webp)(;|,)/i.test(image)) return CHECK_TYPE_TEXT;
  if (dataUrlBytes(image) > CHECK_FRAMES_MAX_BYTES) return CHECK_OVERSIZE_TEXT;
  return null;
}

function statusOf(raw: unknown): TailorReport["status"] | null {
  return raw === "ok" || raw === "needs_better_photo" || raw === "nothing_to_alter" ? raw : null;
}

/**
 * Run one tailor preview. Ineligible requests take zero quota and make zero edits.
 */
export async function tailorPreviewCore(input: TailorPreviewInput, deps: TailorPreviewDeps): Promise<TailorPreviewResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  let edits = 0;
  let callCount = 0;
  const log = (result: TailorPreviewResult): TailorPreviewResult => {
    const ms = Math.max(0, now() - started);
    console.log(`[closet] tailorPreview edits=${edits} calls=${callCount} ms=${ms} ok=${result.ok}`);
    return result;
  };

  if (deps.identify) {
    const who = await deps.identify();
    if (!who.ok) return log({ ok: false, error: who.error, reason: gateReason(who.error) });
  }
  const imageError = imageProblem(typeof input.image === "string" ? input.image : "");
  if (imageError) return log({ ok: false, error: imageError, reason: "image" });

  const status = statusOf(input.status);
  const calls = status === "ok" ? previewableTailorCalls(input.calls) : [];
  callCount = calls.length;
  if (status !== "ok" || calls.length < 1) {
    return log({ ok: false, error: TAILOR_PREVIEW_NOT_ELIGIBLE, reason: "not_eligible" });
  }
  if (!deps.hasKey) return log({ ok: false, error: TAILOR_PREVIEW_NO_KEY, reason: "no_key" });

  const gate = await deps.gate();
  if (!gate.ok) return log({ ok: false, error: gate.error, reason: gateReason(gate.error) });

  const timeoutMs = deps.timeoutMs ?? ONME_TIMEOUT_MS;
  const prompt = tailorPreviewPrompt(calls);
  const body = {
    model: IMAGINE_MODEL,
    prompt,
    image: { url: input.image, type: "image_url" as const },
    ...cleanupEditFields(),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    edits = 1;
    const posted = await deps.post(body, controller.signal);
    if (controller.signal.aborted) return log({ ok: false, error: TAILOR_PREVIEW_TIMEOUT, reason: "timeout" });
    if (!posted.ok) {
      const timedOut = /timed out/i.test(posted.error ?? "");
      return log({
        ok: false,
        error: timedOut ? TAILOR_PREVIEW_TIMEOUT : TAILOR_PREVIEW_FAILED,
        reason: timedOut ? "timeout" : "model",
      });
    }
    const got = await deps.readImage(posted.json, timeoutMs);
    if (!got.ok) {
      const timedOut = /timed out/i.test(got.error);
      return log({
        ok: false,
        error: timedOut ? TAILOR_PREVIEW_TIMEOUT : TAILOR_PREVIEW_FAILED,
        reason: timedOut ? "timeout" : "model",
      });
    }
    return log({ ok: true, image: got.image });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "AbortError" || name === "TimeoutError" || controller.signal.aborted) {
      return log({ ok: false, error: TAILOR_PREVIEW_TIMEOUT, reason: "timeout" });
    }
    return log({ ok: false, error: TAILOR_PREVIEW_FAILED, reason: "model" });
  } finally {
    clearTimeout(timer);
  }
}
