import { LookCollage } from "@/components/closet/look-collage";
import { paintCandidate } from "@/lib/buy-check/display";
import type { Garment } from "@/lib/types";

export function OutfitCards({ piecesByLook }: { piecesByLook: Garment[][] }) {
  if (!piecesByLook.length) return null;
  return (
    <ul className="grid gap-4 sm:grid-cols-3" data-buy-outfits>
      {piecesByLook.map((pieces, i) => (
        <li key={pieces.map((p) => p.id).join("-") || String(i)} className="bg-card p-2">
          <LookCollage pieces={pieces.map(paintCandidate)} size="card" />
        </li>
      ))}
    </ul>
  );
}
