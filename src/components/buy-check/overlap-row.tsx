import { GarmentTile } from "@/components/closet/tile";
import type { BuyCandidate } from "@/lib/buy-check/candidate";
import type { Garment } from "@/lib/types";

export function OverlapRow({
  candidate,
  matches,
}: {
  candidate: BuyCandidate;
  matches: Garment[];
}) {
  return (
    <div className="flex gap-3 overflow-x-auto pb-1" data-buy-overlap>
      <figure className="w-24 shrink-0">
        <img
          src={candidate.imageSrc}
          alt={candidate.piece.name}
          className="aspect-[4/5] w-full object-cover photo-ground"
        />
        <figcaption className="mt-1 text-xs text-ink-soft truncate">{candidate.piece.name}</figcaption>
      </figure>
      {matches.map((g) => (
        <div key={g.id} className="w-24 shrink-0">
          <GarmentTile garment={g} />
        </div>
      ))}
    </div>
  );
}
