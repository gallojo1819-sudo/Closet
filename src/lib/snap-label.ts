/**
 * Snap the label: read a hangtag photo and use only the brand (and sku, which
 * is not stored). Does not open the official-listing picker.
 */
import { applyBrandSignals } from "./brand-apply.ts";
import { identifyPiece } from "./listing.ts";
import { useCloset } from "./store.ts";

export async function snapLabelBrand(id: string, image: string): Promise<void> {
  const row = useCloset.getState().garments.find((item) => item.id === id);
  if (!row || !image) return;
  const idn = await identifyPiece({ data: { image, mode: "hangtag" } });
  if (!idn.ok) return;
  applyBrandSignals(id, {
    hangtag: idn.brand,
    photoTag: row.brand ?? "",
    lensNames: [],
  });
}
