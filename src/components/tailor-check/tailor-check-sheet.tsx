import { useEffect, useRef, useState } from "react";
import { Overlay } from "@/components/closet/overlay";
import { PhotoSourceInputs } from "@/components/ui/photo-source";
import { TailorCheckResult } from "@/components/tailor-check/tailor-check-result";
import { CHECK_DEADLINE_MS } from "@/lib/ai-budget";
import { tailorCheck } from "@/lib/tailor-check-ask";
import { submitTailorCheck } from "@/lib/tailor-check/client";
import { TAILOR_HELP, TAILOR_LOADING_TEXT, TAILOR_MODEL_TEXT } from "@/lib/tailor-check/copy";
import type { TailorCheckInput, TailorCheckResult as TailorResult } from "@/lib/tailor-check/core";
import { precheckTailorPhoto, prepareTailorPhoto } from "@/lib/tailor-check/photo";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";

async function defaultCheck(input: TailorCheckInput): Promise<TailorResult> {
  return tailorCheck({ data: input });
}

/**
 * The tailor photo check. The photo stays in this component: it is not written
 * into the thread, the closet, or any store.
 */
export function TailorCheckSheet({
  image,
  onClose,
  check = defaultCheck,
  prepare = prepareTailorPhoto,
  precheck = precheckTailorPhoto,
}: {
  /** A JPEG data URL already prepared. Tests pass this. */
  image?: string | null;
  onClose: () => void;
  check?: (input: TailorCheckInput) => Promise<TailorResult>;
  prepare?: typeof prepareTailorPhoto;
  precheck?: typeof precheckTailorPhoto;
}) {
  const wardrobe = useCurrentWardrobeMode();
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const wardrobeRef = useRef(wardrobe);
  wardrobeRef.current = wardrobe;
  const [shot, setShot] = useState<string | null>(image ?? null);
  const [phase, setPhase] = useState<"pick" | "checking" | "result" | "error">(image ? "checking" : "pick");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<TailorResult, { ok: true }> | null>(null);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    if (!shot) return;
    let cancel = false;
    setPhase("checking");
    setError(null);
    const input: TailorCheckInput = { image: shot, wardrobe: wardrobeRef.current };
    void submitTailorCheck(input, { check, deadlineMs: CHECK_DEADLINE_MS })
      .then((res) => {
        if (cancel) return;
        if (!res.ok) {
          setError(res.error);
          setPhase("error");
          return;
        }
        setResult(res);
        setPhase("result");
      })
      .catch(() => {
        if (cancel) return;
        setError(TAILOR_MODEL_TEXT);
        setPhase("error");
      });
    return () => {
      cancel = true;
    };
  }, [shot, runId, check]);

  const onFile = async (file: File) => {
    const prepared = await prepare(file);
    if (!prepared.ok) {
      setShot(null);
      setResult(null);
      setError(prepared.error);
      setPhase("error");
      return;
    }
    const ready = await precheck(prepared.image);
    if (!ready.ok) {
      setShot(null);
      setResult(null);
      setError(ready.error);
      setPhase("error");
      return;
    }
    setResult(null);
    setShot(prepared.image);
  };

  return (
    <Overlay onClose={onClose} zClass="z-[80]">
      <div data-tailor-check-sheet className="space-y-5 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-editorial text-3xl tracking-tight">Tailor check</h2>
            <p className="mt-2 text-sm text-ink-soft">{TAILOR_HELP}</p>
          </div>
          <button type="button" onClick={onClose} className="micro text-ink-soft hover:text-ink">
            Close
          </button>
        </div>
        {phase !== "checking" ? (
          <div data-tailor-picker className="flex flex-wrap gap-2">
            <button
              type="button"
              className="micro h-11 min-h-[44px] flex-1 border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
              onClick={() => camRef.current?.click()}
            >
              Take photo
            </button>
            <button
              type="button"
              className="micro h-11 min-h-[44px] flex-1 border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
              onClick={() => libRef.current?.click()}
            >
              Choose from Photos
            </button>
            <PhotoSourceInputs camRef={camRef} libRef={libRef} onFile={(file) => void onFile(file)} />
          </div>
        ) : null}
        {phase === "checking" ? (
          <p data-tailor-loading className="text-sm text-ink-soft">
            {TAILOR_LOADING_TEXT}
          </p>
        ) : null}
        {phase === "error" && error ? (
          <p data-tailor-error className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        {phase === "result" && result?.report && shot ? <TailorCheckResult image={shot} report={result.report} /> : null}
        {shot && phase !== "checking" ? (
          <button
            type="button"
            data-tailor-again
            onClick={() => setRunId((n) => n + 1)}
            className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
          >
            Check again
          </button>
        ) : null}
      </div>
    </Overlay>
  );
}
