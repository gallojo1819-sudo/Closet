import { GarmentImg } from "@/components/closet/gimg";
import { TasteButtons } from "@/components/closet/taste-buttons";
import { lookFeedbackId, swapFeedbackId } from "@/lib/taste-learn";
import type { CheckMyFitReport, FitSwap } from "@/lib/check-my-fit/report";
import { unmatchedLine } from "@/lib/outfit-check-copy";
import { pieceLabel } from "@/lib/piece-label";
import type { Garment } from "@/lib/types";

const SECTIONS = [
  { key: "works", title: "What works", fallback: "Nothing in the colour or the balance stands out from this photo.", attr: "data-fit-works" },
  { key: "layering", title: "Layering", fallback: "The photo doesn't show the layers clearly.", attr: "data-fit-layering" },
  { key: "fit", title: "Fit & proportion", fallback: "The photo doesn't show how these sit.", attr: "data-fit-fit" },
  { key: "elevate", title: "How to elevate it", fallback: "Wear it as it is.", attr: "data-fit-elevate" },
] as const;

function linesFor(report: CheckMyFitReport, key: (typeof SECTIONS)[number]["key"], fallback: string): string[] {
  const lines = report[key].filter(Boolean);
  return lines.length ? lines : [fallback];
}

function PlateRow({ garment, pool, attr, value }: { garment: Garment; pool: readonly Garment[]; attr: string; value: string }) {
  return (
    <div {...{ [attr]: value }} className="flex items-center gap-3 border border-hairline bg-paper px-2 py-2">
      <GarmentImg garment={garment} alt="" className="size-12 shrink-0 bg-paper-deep object-contain" />
      <p className="min-w-0 text-sm">{pieceLabel(garment, [...pool])}</p>
    </div>
  );
}

/**
 * The coaching the sheet paints after a check. Swaps are owned pieces only;
 * the report has already dropped anything else.
 */
export function CheckMyFitResult({
  image,
  pieces,
  pool,
  unmatched,
  report,
  hardMiss,
}: {
  image: string;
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
  return (
    <div data-fit-result className="space-y-5">
      <div className="flex gap-3">
        <img src={image} alt="" data-fit-photo className="size-20 shrink-0 border border-hairline bg-paper-deep object-cover" />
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
