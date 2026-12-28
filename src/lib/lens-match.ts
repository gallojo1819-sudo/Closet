/**
 * Client-callable Lens match. The handler gates the caller, then loads the
 * server-only lookup. A refusal is a miss so the upload path can fall back.
 */
import { createServerFn } from "@tanstack/react-start";
import { callerGate, closetCaller } from "./auth/closet-caller.ts";
import type { LensCoverHit, LensCoverMiss } from "./lens-search.server.ts";

export type LensMatchResult = LensCoverHit | LensCoverMiss;

export const lensVisualMatches = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { photo: string; noun?: string }) => input)
  .handler(async ({ data, context }): Promise<LensMatchResult> => {
    const gate = await callerGate(context, "lensVisualMatches");
    if (!gate.ok) return { ok: false, brands: [], reason: "quota" };
    if (!data.photo) return { ok: false, brands: [], reason: "miss" };
    const { runLensVisual } = await import("./lens-search.server.ts");
    return runLensVisual(data, context);
  });
