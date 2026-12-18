import { useEffect, useRef, useState } from "react";
import { Overlay } from "@/components/closet/overlay";
import { PhotoSourceInputs } from "@/components/ui/photo-source";
import { CheckMyFitResult } from "@/components/check-my-fit/check-my-fit-result";
import { CHECK_DEADLINE_MS } from "@/lib/ai-budget";
import { extractVideoFrames } from "@/lib/check-my-fit/video-frames";
import { checkOutfit } from "@/lib/outfit-check-ask";
import { prepareOutfitPhoto, submitOutfitCheck } from "@/lib/outfit-check-client";
import { CHECK_FIT_LOADING_TEXT, CHECK_MODEL_TEXT } from "@/lib/outfit-check-copy";
import { livePool } from "@/lib/rack";
import { readStylistPage } from "@/lib/stylist-page";
import { useCloset } from "@/lib/store";
import { emptyTaste } from "@/lib/taste";
import type { CheckOutfitInput, CheckOutfitResult, WearContext } from "@/lib/assistant/check-outfit";
import { cn } from "@/lib/utils";

const CHIPS: { id: WearContext; label: string }[] = [
  { id: "everyday", label: "Everyday" },
  { id: "work", label: "Work" },
  { id: "night", label: "Night out" },
  { id: "weekend", label: "Weekend" },
];

const UPLOAD_SHORT_VIDEO_LABEL = "Upload short video";

async function defaultCheck(input: CheckOutfitInput): Promise<CheckOutfitResult> {
  return checkOutfit({ data: input });
}

/**
 * The photo check. mode "fit" asks for the four coaching sections. The photo
 * stays in this component: it is not written into the thread or the closet.
 */
export function CheckMyFitSheet({
  mode = "fit",
  image,
  onClose,
  check = defaultCheck,
}: {
  mode?: "fit" | "chat";
  /** A JPEG data URL already prepared by the dock. */
  image?: string | null;
  onClose: () => void;
  check?: (input: CheckOutfitInput) => Promise<CheckOutfitResult>;
}) {
  const garmentsAll = useCloset((s) => s.garments);
  const taste = useCloset((s) => s.taste) ?? emptyTaste();
  const garments = livePool(garmentsAll);
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const garmentsRef = useRef(garments);
  const tasteRef = useRef(taste);
  const wearRef = useRef<WearContext | null>(null);
  garmentsRef.current = garments;
  tasteRef.current = taste;
  const [frames, setFrames] = useState<string[]>(image ? [image] : []);
  const [wear, setWear] = useState<WearContext | null>(null);
  const [phase, setPhase] = useState<"pick" | "checking" | "result" | "error">(image ? "checking" : "pick");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<CheckOutfitResult, { ok: true }> | null>(null);
  const [runId, setRunId] = useState(0);
  wearRef.current = wear;
  const shot = frames[0] ?? null;

  useEffect(() => {
    if (!frames.length) return;
    let cancel = false;
    const wearNow = wearRef.current;
    setPhase("checking");
    setError(null);
    const here = readStylistPage();
    const input: CheckOutfitInput = {
      image: frames[0]!,
      ...(frames.length > 1 ? { images: frames } : {}),
      garments: garmentsRef.current,
      page: here,
      taste: tasteRef.current ?? emptyTaste(),
      mode,
      ...(wearNow ? { wearContext: wearNow } : {}),
      ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
    };
    void submitOutfitCheck(input, { check, deadlineMs: CHECK_DEADLINE_MS })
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
        setError(CHECK_MODEL_TEXT);
        setPhase("error");
      });
    return () => {
      cancel = true;
    };
  }, [frames, runId, mode, check]);

  const onFile = async (file: File) => {
    const prepared = await prepareOutfitPhoto(file);
    if (!prepared.ok) {
      setError(prepared.error);
      setPhase("error");
      return;
    }
    setResult(null);
    setFrames([prepared.image]);
  };

  const onVideo = async (file: File) => {
    setResult(null);
    setError(null);
    setFrames([]);
    setPhase("checking");
    const extracted = await extractVideoFrames(file);
    if (!extracted.ok) {
      setError(extracted.error);
      setPhase("error");
      return;
    }
    setFrames(extracted.frames);
  };

  const pieces = (result?.garmentIds ?? [])
    .map((id) => garments.find((g) => g.id === id))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));

  return (
    <Overlay onClose={onClose} zClass="z-[80]">
      <div data-check-my-fit-sheet data-fit-mode={mode} className="space-y-5 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-editorial text-3xl tracking-tight">Check my fit</h2>
          </div>
          <button type="button" onClick={onClose} className="micro text-ink-soft hover:text-ink">
            Close
          </button>
        </div>
        <div>
          <p className="micro text-ink-soft">Where are you wearing it?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                data-fit-chip={chip.id}
                aria-pressed={wear === chip.id}
                onClick={() => setWear((current) => (current === chip.id ? null : chip.id))}
                className={cn(
                  "micro min-h-[44px] border px-3 py-2",
                  wear === chip.id ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
        {phase !== "checking" ? (
          <div data-fit-picker className="flex flex-wrap gap-2">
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
            <button
              type="button"
              data-fit-video
              className="micro h-11 min-h-[44px] flex-1 border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
              onClick={() => videoRef.current?.click()}
            >
              {UPLOAD_SHORT_VIDEO_LABEL}
            </button>
            <PhotoSourceInputs camRef={camRef} libRef={libRef} onFile={(file) => void onFile(file)} />
            <input
              ref={videoRef}
              type="file"
              accept="video/*"
              aria-label={UPLOAD_SHORT_VIDEO_LABEL}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void onVideo(file);
              }}
            />
          </div>
        ) : null}
        {phase === "checking" ? (
          <p data-fit-loading className="text-sm text-ink-soft">
            {CHECK_FIT_LOADING_TEXT}
          </p>
        ) : null}
        {phase === "error" && error ? (
          <p data-fit-error className="text-sm text-ink">
            {error}
          </p>
        ) : null}
        {phase === "result" && result?.report && shot ? (
          <CheckMyFitResult
            image={shot}
            images={frames}
            pieces={pieces}
            pool={garments}
            unmatched={result.unmatched ?? []}
            report={result.report}
            {...(result.hardMiss ? { hardMiss: result.hardMiss } : {})}
          />
        ) : null}
        {frames.length && phase !== "checking" ? (
          <button
            type="button"
            data-fit-again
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
