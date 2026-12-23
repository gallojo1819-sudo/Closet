/**
 * Tailor preview's server function. The core (tailor-check/preview-core.ts) has the
 * POST and the gate injected. Signed-out is refused first, then the image, then
 * eligibility, then the key, then one callerGate on the image bucket. One edit, no retry.
 */
import { createServerFn } from "@tanstack/react-start";
import { finishEdit, imageFromEditJson } from "./ai";
import { ONME_TIMEOUT_MS } from "./ai-budget";
import { SIGNED_OUT } from "./auth/ai-quota";
import { callerGate, closetCaller } from "./auth/closet-caller";
import { IMAGINE_EDIT_URL } from "./tryon/model";
import {
  tailorPreviewCore,
  type TailorPreviewInput,
  type TailorPreviewPost,
  type TailorPreviewResult,
} from "./tailor-check/preview-core";

export const tailorPreview = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: TailorPreviewInput) => input)
  .handler(async ({ data, context }): Promise<TailorPreviewResult> => {
    /* Signed out spends nothing. Image, eligibility and key are checked next. The one image unit is taken inside the core, after those checks, and still before any fetch. */
    const identify = async () => (context.callerId ? { ok: true as const } : { ok: false as const, error: SIGNED_OUT });
    const gate = () => callerGate(context, "tailorPreview");
    return tailorPreviewCore(data, {
      post: tailorPreviewPost,
      identify,
      gate,
      hasKey: Boolean(process.env.XAI_API_KEY),
      readImage: async (json, timeoutMs) => finishEdit(await imageFromEditJson(json, timeoutMs)),
    });
  });

/** The key is read at call time and never leaves this function. The body is not logged. */
async function tailorPreviewPost(body: unknown, signal?: AbortSignal): ReturnType<TailorPreviewPost> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) return { ok: false, json: null, error: "Set XAI_API_KEY." };
  let res: Response;
  try {
    res = await fetch(IMAGINE_EDIT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: signal ?? AbortSignal.timeout(ONME_TIMEOUT_MS),
    });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    return { ok: false, json: null, error: name === "AbortError" || name === "TimeoutError" ? "xAI request timed out" : "xAI request failed" };
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, json, ...(res.ok ? {} : { error: errorLine(json, res.status) }) };
}

function errorLine(json: unknown, status: number): string {
  if (json && typeof json === "object") {
    const o = json as { error?: unknown };
    if (typeof o.error === "string" && o.error.trim()) return o.error.trim();
    if (o.error && typeof o.error === "object") {
      const m = (o.error as { message?: unknown }).message;
      if (typeof m === "string" && m.trim()) return m.trim();
    }
  }
  return `xAI request failed (${status})`;
}
