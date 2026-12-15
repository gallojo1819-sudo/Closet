import { useEffect, useState } from "react";
import {
  CLEAN_UP_BUTTON,
  CLEAN_UP_COST,
  CLEAN_UP_HIDDEN,
  CLEAN_UP_READY,
  USE_ORIGINAL,
  USE_RENDER,
  photoChoicePatch,
  renderChoicePatch,
} from "@/lib/clean-up";
import { blobToDataUrl, getImage, imageKey, isIdbKey } from "@/lib/images";
import { queueCleanUp } from "@/lib/print-queue";
import { useCloset } from "@/lib/store";
import type { Garment } from "@/lib/types";

export type CleanUpPhase = "ask" | "busy" | "compare" | "hidden";

/** Side-by-side, or the cost line before the call. No provider name. */
export function CleanUpPanel({
  phase,
  originalSrc,
  renderSrc,
  note,
  onClean,
  onUseThis,
  onUseOriginal,
}: {
  phase: CleanUpPhase;
  originalSrc: string | null;
  renderSrc: string | null;
  note: string;
  onClean: () => void;
  onUseThis: () => void;
  onUseOriginal: () => void;
}) {
  if (phase === "compare" && renderSrc) {
    return (
      <div data-clean-up="compare" className="border-t border-hairline px-4 py-3">
        <p className="micro text-ink-soft">Nothing changes until you choose.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <figure className="min-w-0">
            <div className="aspect-[4/5] bg-paper-deep">
              {originalSrc ? (
                <img src={originalSrc} alt="Your photo" className="h-full w-full object-contain" />
              ) : null}
            </div>
            <figcaption className="micro mt-1 text-ink-soft">Your photo</figcaption>
            <button
              type="button"
              data-use-original
              onClick={onUseOriginal}
              className="mt-2 min-h-11 w-full border border-hairline py-2 text-xs text-ink"
            >
              {USE_ORIGINAL}
            </button>
          </figure>
          <figure className="min-w-0">
            <div className="aspect-[4/5] bg-paper-deep">
              <img src={renderSrc} alt="Cleaned up" className="h-full w-full object-contain" />
            </div>
            <figcaption className="micro mt-1 text-ink-soft">Cleaned up</figcaption>
            <button
              type="button"
              data-use-render
              onClick={onUseThis}
              className="mt-2 min-h-11 w-full border border-ink bg-ink py-2 text-xs text-paper"
            >
              {USE_RENDER}
            </button>
          </figure>
        </div>
      </div>
    );
  }
  return (
    <div data-clean-up={phase === "hidden" ? "hidden" : phase === "busy" ? "busy" : "ask"} className="border-t border-hairline px-4 py-3">
      {phase === "hidden" && note ? <p className="mb-2 text-sm text-ink-soft">{note}</p> : null}
      {phase === "ask" && note ? <p className="mb-2 text-sm text-ink-soft">{note}</p> : null}
      <p data-clean-up-cost className="micro text-ink-soft">
        {CLEAN_UP_COST}
      </p>
      <button
        type="button"
        data-clean-up-go
        disabled={phase === "busy"}
        onClick={onClean}
        className="mt-2 min-h-11 w-full border border-hairline py-2 text-sm text-ink disabled:text-ink-soft"
      >
        {phase === "busy" ? "Cleaning up…" : CLEAN_UP_BUTTON}
      </button>
    </div>
  );
}

/** Per-piece Clean it up. Group pieces use this same control. */
export function CleanUpControl({
  garment,
  originalSrc,
}: {
  garment: Garment;
  originalSrc: string | null;
}) {
  const updateGarment = useCloset((s) => s.updateGarment);
  const [phase, setPhase] = useState<CleanUpPhase>("ask");
  const [renderSrc, setRenderSrc] = useState<string | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const blob = await getImage(imageKey(garment.id, "r"));
        if (!live || !blob) return;
        const url = await blobToDataUrl(blob);
        if (!live) return;
        setRenderSrc(url);
        setPhase("compare");
      } catch {
        /* no stored render */
      }
    };
    void load();
    const onReady = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id?: string; offered?: boolean }>).detail;
      if (!detail || detail.id !== garment.id) return;
      if (detail.offered) void load();
      else if (live) {
        setPhase("hidden");
        setNote(CLEAN_UP_HIDDEN);
      }
    };
    window.addEventListener(CLEAN_UP_READY, onReady);
    return () => {
      live = false;
      window.removeEventListener(CLEAN_UP_READY, onReady);
    };
  }, [garment.id]);

  const onClean = () => {
    setPhase("busy");
    setNote("");
    void (async () => {
      let original = originalSrc ?? "";
      if (!original) {
        try {
          const key = isIdbKey(garment.imageSrc) ? garment.imageSrc : imageKey(garment.id, "o");
          const blob = await getImage(key);
          original = blob ? await blobToDataUrl(blob) : "";
        } catch {
          original = "";
        }
      }
      if (!original) {
        setPhase("ask");
        setNote("No photo to clean up.");
        return;
      }
      const result = await queueCleanUp(garment.id, original);
      if (result.error && !result.offered) {
        setPhase("ask");
        setNote(result.error);
        return;
      }
      if (!result.offered || !result.writtenKey) {
        setRenderSrc(null);
        setPhase("hidden");
        setNote(CLEAN_UP_HIDDEN);
        return;
      }
      try {
        const blob = await getImage(result.writtenKey);
        const url = blob ? await blobToDataUrl(blob) : null;
        if (!url) {
          setPhase("hidden");
          setNote(CLEAN_UP_HIDDEN);
          return;
        }
        setRenderSrc(url);
        setPhase("compare");
      } catch {
        setPhase("hidden");
        setNote(CLEAN_UP_HIDDEN);
      }
    })();
  };

  return (
    <CleanUpPanel
      phase={phase}
      originalSrc={originalSrc}
      renderSrc={renderSrc}
      note={note}
      onClean={onClean}
      onUseThis={() => updateGarment(garment.id, renderChoicePatch())}
      onUseOriginal={() => updateGarment(garment.id, photoChoicePatch())}
    />
  );
}
