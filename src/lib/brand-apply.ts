/**
 * Apply a brand decision to one garment. Manual brands stay. A confirm decision
 * stores a chip hint and does not write the brand. Skip is handled by the chip.
 */
import { decideBrand, type BrandSignals } from "./brand-id.ts";
import { clearBrandHint, offerBrandHint } from "./brand-hint.ts";
import { isManual } from "./manual-fields.ts";
import { useCloset } from "./store.ts";

export function applyBrandSignals(id: string, signals: BrandSignals): void {
  const row = useCloset.getState().garments.find((item) => item.id === id);
  if (!row) return;
  const decision = decideBrand(signals, row);
  switch (decision.action) {
    case "keep":
      return;
    case "save": {
      if (isManual(row, "brand")) return;
      if (row.brand === decision.brand) {
        clearBrandHint(id);
        return;
      }
      useCloset.getState().updateGarment(id, { brand: decision.brand });
      clearBrandHint(id);
      return;
    }
    case "confirm":
      offerBrandHint(id, decision.brand);
      return;
    case "empty":
      return;
    default: {
      const neverDecision: never = decision;
      return neverDecision;
    }
  }
}
