/**
 * Tailor check, pure core. One vision call reads the mirror photo. The image is an
 * argument to the injected POST and is never stored, logged, or written into a note.
 * The gate is taken once for the whole check, after signed-out, image and key checks.
 */
import { CHECK_FRAMES_MAX_BYTES, CHECK_SERVER_MS } from "../ai-budget.ts";
import { SIGNED_OUT } from "../auth/ai-quota.ts";
import type { GateResult } from "../auth/closet-caller.ts";
import { CHECK_VISION_MODELS, estimateCheckUsd } from "../assistant/check-outfit.ts";
import {
  AssistantModelError,
  AssistantTimeoutError,
  readUsage,
  xaiVisionJson,
  type XaiPost,
} from "../assistant/xai-adapter.ts";
import { dataUrlBytes, CHECK_OVERSIZE_TEXT, CHECK_TYPE_TEXT } from "../outfit-check-copy.ts";
import { isWardrobeMode, type WardrobeMode } from "../wardrobe-mode.ts";
import { TAILOR_MODEL_TEXT, TAILOR_NO_KEY_TEXT, TAILOR_TIMEOUT_TEXT } from "./copy.ts";
import { TAILOR_USER, tailorSystem } from "./prompt.ts";
import { parseTailorReport, type TailorReport } from "./report.ts";

export const TAILOR_MAX_TOKENS = 1400;

export type TailorBreakPref = "none" | "slight" | "half" | "full";

export type TailorCheckInput = {
  image: string;
  wardrobe?: WardrobeMode;
  breakPref?: TailorBreakPref;
};

export type TailorTokens = { in: number; out: number; reasoning: number; calls: number };

export type TailorCheckResult =
  | { ok: true; report: TailorReport; tokens?: TailorTokens; estUsd?: number }
  | { ok: false; error: string; reason: "signed_out" | "quota" | "no_key" | "timeout" | "model" | "image" };

export type TailorCheckDeps = {
  post: XaiPost;
  gate: () => Promise<GateResult>;
  identify?: () => Promise<GateResult>;
  hasKey: boolean;
  now?: () => number;
  dev?: boolean;
  serverMs?: number;
};

const BREAK_PREFS = new Set<string>(["none", "slight", "half", "full"]);

function formatUsd(inputTokens: number, outputTokens: number, reasoningTokens = 0): string {
  return estimateCheckUsd(inputTokens, outputTokens, reasoningTokens).toFixed(4);
}

function gateReason(error: string): "signed_out" | "quota" {
  return error === SIGNED_OUT ? "signed_out" : "quota";
}

function imageProblem(image: string): string | null {
  if (!/^data:image\/(jpeg|jpg|png|webp)(;|,)/i.test(image)) return CHECK_TYPE_TEXT;
  if (dataUrlBytes(image) > CHECK_FRAMES_MAX_BYTES) return CHECK_OVERSIZE_TEXT;
  return null;
}

function wardrobeOf(raw: unknown): WardrobeMode | undefined {
  return isWardrobeMode(raw) ? raw : undefined;
}

function userText(input: TailorCheckInput): string {
  const pref = typeof input.breakPref === "string" && BREAK_PREFS.has(input.breakPref) ? input.breakPref : null;
  if (!pref) return TAILOR_USER;
  return `${TAILOR_USER} The wearer prefers a ${pref} break.`;
}

/**
 * Run one tailor check. Signed-out is refused first. A bad image or a missing key
 * returns before any quota unit is taken. The one unit is taken after those checks
 * and before the model POST.
 */
export async function tailorCheckCore(input: TailorCheckInput, deps: TailorCheckDeps): Promise<TailorCheckResult> {
  if (deps.identify) {
    const who = await deps.identify();
    if (!who.ok) return { ok: false, error: who.error, reason: gateReason(who.error) };
  }
  const imageError = imageProblem(input.image);
  if (imageError) return { ok: false, error: imageError, reason: "image" };
  if (!deps.hasKey) return { ok: false, error: TAILOR_NO_KEY_TEXT, reason: "no_key" };

  const gate = await deps.gate();
  if (!gate.ok) return { ok: false, error: gate.error, reason: gateReason(gate.error) };

  const tally = { in: 0, out: 0, reasoning: 0, calls: 0 };
  let logged = false;
  const log = (result: TailorCheckResult): TailorCheckResult => {
    if (logged) return result;
    logged = true;
    const est = estimateCheckUsd(tally.in, tally.out, tally.reasoning);
    const line = `[closet] tailorCheck tokens in=${tally.in} out=${tally.out} reasoning=${tally.reasoning} calls=${tally.calls} est_usd=${formatUsd(tally.in, tally.out, tally.reasoning)}`;
    console.log(line);
    if (deps.dev && result.ok) {
      return { ...result, tokens: { ...tally }, estUsd: est };
    }
    return result;
  };

  const now = deps.now ?? Date.now;
  const started = now();
  const budget = deps.serverMs ?? CHECK_SERVER_MS;
  const deadlineAt = started + budget;
  const controller = new AbortController();
  const remaining = () => Math.max(0, deadlineAt - now());
  const post: XaiPost = async (body, signal) => {
    const r = await deps.post(body, signal);
    if (r.ok) {
      tally.calls += 1;
      const usage = readUsage(r.json);
      if (usage) {
        tally.in += usage.promptTokens;
        tally.out += usage.completionTokens;
        tally.reasoning += usage.reasoningTokens;
      }
    }
    return r;
  };

  try {
    if (remaining() === 0) return log({ ok: false, error: TAILOR_TIMEOUT_TEXT, reason: "timeout" });
    const timer = setTimeout(() => controller.abort(), remaining());
    try {
      const vision = await xaiVisionJson(post, {
        models: CHECK_VISION_MODELS,
        image: input.image,
        system: tailorSystem(wardrobeOf(input.wardrobe)),
        text: userText(input),
        signal: controller.signal,
        maxTokens: TAILOR_MAX_TOKENS,
      });
      if (controller.signal.aborted || now() >= deadlineAt) return log({ ok: false, error: TAILOR_TIMEOUT_TEXT, reason: "timeout" });
      const report = parseTailorReport(vision.text);
      if (!report) throw new AssistantModelError("tailor");
      return log({ ok: true, report });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (err instanceof AssistantTimeoutError || controller.signal.aborted) {
      return log({ ok: false, error: TAILOR_TIMEOUT_TEXT, reason: "timeout" });
    }
    if (err instanceof AssistantModelError) return log({ ok: false, error: TAILOR_MODEL_TEXT, reason: "model" });
    return log({ ok: false, error: TAILOR_MODEL_TEXT, reason: "model" });
  }
}
