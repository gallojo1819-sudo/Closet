import { useState } from "react";
import { Loader2 } from "lucide-react";
import { GarmentImg } from "@/components/closet/gimg";
import { TasteButtons } from "@/components/closet/taste-buttons";
import { ensureLookOnMe, ON_ME_BUSY_SHORT, ON_ME_TRYON_CLIENT_MS, onMeErrorText } from "@/components/closet/on-me";
import { openRefPhotoDialog } from "@/components/shell/top-bar";
import { lookFeedbackId, swapFeedbackId } from "@/lib/taste-learn";
import type { CheckMyFitReport, FitSwap } from "@/lib/check-my-fit/report";
import { unmatchedLine } from "@/lib/outfit-check-copy";
import { pieceLabel } from "@/lib/piece-label";
import { useCloset } from "@/lib/store";
import { tryOnResultNote, type DressSource } from "@/lib/try-on";
import type { Garment } from "@/lib/types";

const SECTIONS = [
  { key: "works", title: "What works", fallback: "Nothing in the colour or the balance stands out from this photo.", attr: "data-fit-works" },
  { key: "layering", title: "Layering", fallback: "The photo doesn't show the layers clearly.", attr: "data-fit-layering" },
  { key: "fit", title: "Fit & proportion", fallback: "The photo doesn't show how these sit.", attr: "data-fit-fit" },
  { key: "elevate", title: "How to elevate it", fallback: "Wear it as it is.", attr: "data-fit-elevate" },
] as const;

const SEE_IT_ON_ME_LABEL = "See it on me";
const SET_TRYON_PHOTO_LABEL = "Set your try-on photo";

function linesFor(report: CheckMyFitReport, key: (typeof SECTIONS)[number]["key"], fallback: string): string[] {
  const lines = report[key].filter(Boolean);
  return lines.length ? lines : [fallback];
}

function isWearable(garment: Garment): boolean {
  return garment.category === "top" || garment.category === "bottom" || garment.category === "outerwear" || garment.category === "dress";
}

function PlateRow({ garment, pool, attr, value }: { garment: Garment; pool: readonly Garment[]; attr: string; value: string }) {
  return (
    <div {...{ [attr]: value }} className="flex items-center gap-3 border border-hairline bg-paper px-2 py-2">
      <GarmentImg garment={garment} alt="" separate className="size-12 shrink-0 photo-ground object-contain" />
      <p className="min-w-0 text-sm">{pieceLabel(garment, [...pool])}</p>
    </div>
  );
}

function FrameStrip({ image, images }: { image: string; images?: readonly string[] }) {
  const frames = images?.length ? images : [image];
  if (frames.length <= 1) {
    return <img src={frames[0] ?? image} alt="" data-fit-photo className="size-20 shrink-0 border border-hairline bg-paper-deep object-cover" />;
  }
  return (
    <div data-fit-frames className="flex shrink-0 gap-1">
      {frames.map((frame, index) => (
        <img
          key={`${index}-${frame.slice(-12)}`}
          src={frame}
          alt=""
          data-fit-frame={index}
          className="size-14 border border-hairline bg-paper-deep object-cover"
        />
      ))}
    </div>
  );
}

function SeeItOnMe({ pieces }: { pieces: readonly Garment[] }) {
  const refPhoto = useCloset((s) => s.refPhoto);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [source, setSource] = useState<DressSource | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!refPhoto || !pieces.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const dressed = await ensureLookOnMe("check-fit", [...pieces], ON_ME_TRYON_CLIENT_MS);
      if (useCloset.getState().refPhoto !== refPhoto) return;
      setPreview(dressed.image);
      setSource(dressed.source);
    } catch (e) {
      setError(e instanceof Error ? onMeErrorText(e.message) : "Preview failed.");
    } finally {
      setBusy(false);
    }
  };

  if (!refPhoto) {
    return (
      <button
        type="button"
        data-fit-set-tryon
        onClick={() => openRefPhotoDialog()}
        className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
      >
        {SET_TRYON_PHOTO_LABEL}
      </button>
    );
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        data-fit-see-on-me
        disabled={busy}
        onClick={() => void run()}
        className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink disabled:opacity-40 inline-flex items-center gap-2"
      >
        {busy ? <Loader2 className="size-3 animate-spin" /> : null}
        {busy ? ON_ME_BUSY_SHORT : SEE_IT_ON_ME_LABEL}
      </button>
      {error ? (
        <p data-fit-tryon-error className="text-sm text-ink">
          {error}
        </p>
      ) : null}
      {preview ? (
        <figure data-fit-tryon className="border border-hairline bg-paper">
          <img src={preview} alt="Preview on you" className="w-full" />
          <figcaption className="micro px-3 py-2 text-ink-soft border-t border-hairline">{tryOnResultNote(source)}</figcaption>
        </figure>
      ) : null}
    </div>
  );
}

/**
 * The coaching the sheet paints after a check. Swaps are owned pieces only;
 * the report has already dropped anything else. Try-on runs only after a tap.
 */
export function CheckMyFitResult({
  image,
  images,
  pieces,
  pool,
  unmatched,
  report,
  hardMiss,
}: {
  image: string;
  images?: readonly string[];
  pieces: readonly Garment[];
  pool: readonly Garment[];
  unmatched: readonly string[];
  report: CheckMyFitReport;
  hardMiss?: string;
}) {
  const byId = new Map(pool.map((g) => [g.id, g]));
  const swaps: { swap: FitSwap; garment: Garment }[] = [];
  for (const swap of report.swaps) {
    const garment = byId.get(swap.inId);
    if (garment) swaps.push({ swap, garment });
  }
  const clothesOnly = report.hasPerson === false;
  const wearable = pieces.filter(isWearable);
  return (
    <div data-fit-result className="space-y-5">
      <div className="flex gap-3">
        <FrameStrip image={image} images={images} />
        <div className="min-w-0 flex-1 space-y-2">
          {pieces.length ? (
            pieces.map((g) => <PlateRow key={g.id} garment={g} pool={pool} attr="data-fit-piece" value={g.id} />)
          ) : (
            <p className="text-sm text-ink-soft">No piece in the photo matched your closet.</p>
          )}
        </div>
      </div>
      {unmatched.map((name) => (
        <p key={name} data-fit-unmatched className="text-sm text-ink">
          {unmatchedLine(name)}
        </p>
      ))}
      {hardMiss ? (
        <p data-fit-hard className="text-sm text-ink">
          {hardMiss}
        </p>
      ) : null}
      {clothesOnly && wearable.length >= 1 ? <SeeItOnMe pieces={pieces} /> : null}
      {pieces.length >= 2 ? (
        <TasteButtons
          id={lookFeedbackId(pieces.map((g) => g.id))}
          ids={pieces.map((g) => g.id)}
          source="check_fit"
          pieces={pieces}
        />
      ) : null}
      {SECTIONS.map((section) => (
        <section key={section.key} {...{ [section.attr]: "" }}>
          <h3 className="font-editorial text-xl tracking-tight">{section.title}</h3>
          <ul className="mt-2 space-y-1">
            {linesFor(report, section.key, section.fallback).map((line) => (
              <li key={line} className="text-sm leading-relaxed text-ink">
                {line}
              </li>
            ))}
          </ul>
          {section.key === "elevate" && swaps.length ? (
            <div className="mt-3 space-y-2">
              {swaps.map(({ swap, garment }) => (
                <div key={`${swap.outId ?? ""}>${swap.inId}`} className="space-y-2">
                  <PlateRow garment={garment} pool={pool} attr="data-fit-swap" value={swap.inId} />
                  <TasteButtons
                    id={swapFeedbackId(swap.outId, swap.inId)}
                    ids={[swap.outId, swap.inId].filter((id): id is string => Boolean(id))}
                    source="swap"
                    pieces={[garment]}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
