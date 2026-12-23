import { useEffect, useRef, useState } from "react";
import { CHECK_DEADLINE_MS } from "@/lib/ai-budget";
import { askWithDeadline } from "@/lib/stylist-session";
import { tailorPreview } from "@/lib/tailor-preview-ask";
import {
  TAILOR_AFTER_LABEL,
  TAILOR_BEFORE_LABEL,
  TAILOR_PREVIEW_CAPTION,
  TAILOR_PREVIEW_DRIFT,
  TAILOR_PREVIEW_FAILED,
  TAILOR_PREVIEW_LABEL,
  TAILOR_PREVIEW_LOADING,
  TAILOR_PREVIEW_RETRY,
  TAILOR_PREVIEW_TIMEOUT,
} from "@/lib/tailor-check/copy";
import { previewDrifted } from "@/lib/tailor-check/preview-guard";
import type { TailorPreviewInput, TailorPreviewResult } from "@/lib/tailor-check/preview-core";
import type { TailorReport } from "@/lib/tailor-check/report";

export type TailorPreviewCaller = (input: TailorPreviewInput) => Promise<TailorPreviewResult>;
export type TailorPreviewGuard = (before: string, after: string) => Promise<boolean>;

async function defaultPreview(input: TailorPreviewInput): Promise<TailorPreviewResult> {
  return tailorPreview({ data: input });
}

function failLine(result: Extract<TailorPreviewResult, { ok: false }>): string {
  if (result.reason === "quota" || result.reason === "signed_out") return result.error;
  if (result.reason === "timeout") return TAILOR_PREVIEW_TIMEOUT;
  return TAILOR_PREVIEW_FAILED;
}

/**
 * Opt-in before/after of the same mirror photo. The edit runs only on tap.
 * The preview stays in this component and is dropped when the photo or report changes.
 */
export function TailorPreview({
  image,
  report,
  preview = defaultPreview,
  guard = previewDrifted,
}: {
  image: string;
  report: TailorReport;
  preview?: TailorPreviewCaller;
  guard?: TailorPreviewGuard;
}) {
  const eligible = report.status === "ok" && report.canFix.length >= 1;
  const [phase, setPhase] = useState<"idle" | "loading" | "ready" | "error" | "drift">("idle");
  const [after, setAfter] = useState<string | null>(null);
  const [side, setSide] = useState<"before" | "after">("before");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const runId = useRef(0);

  useEffect(() => {
    runId.current += 1;
    busy.current = false;
    setPhase("idle");
    setAfter(null);
    setSide("before");
    setError(null);
  }, [image, report]);

  if (!eligible) return null;

  const run = async () => {
    if (busy.current || phase === "loading") return;
    busy.current = true;
    const id = runId.current;
    setPhase("loading");
    setError(null);
    setAfter(null);
    try {
      const res = await askWithDeadline(
        preview({ image, status: report.status, calls: report.canFix }),
        CHECK_DEADLINE_MS,
      );
      if (id !== runId.current) return;
      if (res === null) {
        setError(TAILOR_PREVIEW_TIMEOUT);
        setPhase("error");
        return;
      }
      if (!res.ok) {
        setError(failLine(res));
        setPhase("error");
        return;
      }
      const drifted = await guard(image, res.image);
      if (id !== runId.current) return;
      if (drifted) {
        setError(TAILOR_PREVIEW_DRIFT);
        setPhase("drift");
        return;
      }
      setAfter(res.image);
      setSide("before");
      setPhase("ready");
    } catch {
      if (id !== runId.current) return;
      setError(TAILOR_PREVIEW_FAILED);
      setPhase("error");
    } finally {
      if (id === runId.current) busy.current = false;
    }
  };

  const showButton = phase === "idle" || phase === "error" || phase === "drift";

  return (
    <div className="space-y-3">
      {showButton ? (
        <button
          type="button"
          data-tailor-preview-btn
          onClick={() => void run()}
          className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
        >
          {phase === "idle" ? TAILOR_PREVIEW_LABEL : TAILOR_PREVIEW_RETRY}
        </button>
      ) : null}
      {phase === "loading" ? (
        <p data-tailor-preview-loading className="text-sm text-ink-soft">
          {TAILOR_PREVIEW_LOADING}
        </p>
      ) : null}
      {error ? (
        <p data-tailor-preview-error className="text-sm text-ink">
          {error}
        </p>
      ) : null}
      {phase === "ready" && after ? (
        <div data-tailor-preview className="space-y-2">
          <div className="hidden gap-3 md:grid md:grid-cols-2">
            <figure>
              <img
                src={image}
                alt=""
                data-tailor-preview-before
                className="w-full border border-hairline bg-paper-deep object-cover"
              />
              <figcaption className="mt-1 text-sm text-ink-soft">{TAILOR_BEFORE_LABEL}</figcaption>
            </figure>
            <figure>
              <img
                src={after}
                alt=""
                data-tailor-preview-after
                className="w-full border border-hairline bg-paper-deep object-cover"
              />
              <figcaption className="mt-1 text-sm text-ink-soft">{TAILOR_AFTER_LABEL}</figcaption>
            </figure>
          </div>
          <div className="md:hidden">
            <div data-tailor-preview-toggle className="mb-2 flex gap-2">
              <button
                type="button"
                aria-pressed={side === "before"}
                onClick={() => setSide("before")}
                className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
              >
                {TAILOR_BEFORE_LABEL}
              </button>
              <button
                type="button"
                aria-pressed={side === "after"}
                onClick={() => setSide("after")}
                className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
              >
                {TAILOR_AFTER_LABEL}
              </button>
            </div>
            {side === "before" ? (
              <img
                src={image}
                alt=""
                data-tailor-preview-before
                className="w-full border border-hairline bg-paper-deep object-cover"
              />
            ) : (
              <img
                src={after}
                alt=""
                data-tailor-preview-after
                className="w-full border border-hairline bg-paper-deep object-cover"
              />
            )}
          </div>
          <p className="text-sm text-ink-soft">{TAILOR_PREVIEW_CAPTION}</p>
        </div>
      ) : null}
    </div>
  );
}
