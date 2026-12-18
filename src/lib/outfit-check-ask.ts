/**
 * The photo check's server function. The core (assistant/check-outfit.ts) has the POST and
 * the gate injected. Signed-out is refused first, then every frame is validated, then one
 * callerGate for the whole check, textually before any fetch. Frames stay in this request:
 * they are not logged, stored, or written into a note.
 */
import { createServerFn } from "@tanstack/react-start";
import { SIGNED_OUT } from "./auth/ai-quota";
import { callerGate, closetCaller } from "./auth/closet-caller";
import { checkOutfitCore, type CheckOutfitInput, type CheckOutfitResult } from "./assistant/check-outfit";
import type { XaiPost } from "./assistant/xai-adapter";

const XAI_CHAT_URL = "https://api.x.ai/v1/chat/completions";

export const checkOutfit = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: CheckOutfitInput) => input)
  .handler(async ({ data, context }): Promise<CheckOutfitResult> => {
    /* Signed out spends nothing. Frames are validated next. The one outfit_check unit is taken inside the core, after the frames and the key are accepted, and still before any fetch. */
    const identify = async () => (context.callerId ? { ok: true as const } : { ok: false as const, error: SIGNED_OUT });
    const gate = () => callerGate(context, "checkOutfit");
    /* Dynamic so the notes server module stays out of the browser bundle, same as assistant-ask.ts. */
    const loadNotes = async () => {
      const { loadActiveNotes } = await import("./stylist-notes/notes.server");
      return loadActiveNotes(context.callerId, context.sbToken);
    };
    return checkOutfitCore(data, {
      post: checkOutfitPost,
      identify,
      gate,
      loadNotes,
      hasKey: Boolean(process.env.XAI_API_KEY),
      dev: process.env.NODE_ENV !== "production",
    });
  });

/** The key is read at call time and never leaves this function. The body is not logged. */
async function checkOutfitPost(body: unknown, signal?: AbortSignal): ReturnType<XaiPost> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) return { ok: false, json: null, error: "Set XAI_API_KEY." };
  let res: Response;
  try {
    res = await fetch(XAI_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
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
