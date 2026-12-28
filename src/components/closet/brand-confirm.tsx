import { useState, useSyncExternalStore } from "react";
import { brandHintFor, clearBrandHint, skipBrandHint, subscribeBrandHints } from "@/lib/brand-hint";
import { canonicalBrand } from "@/lib/brand-id";
import { markManual } from "@/lib/manual-fields";
import { shownBrand } from "@/lib/piece-label";
import { useCloset } from "@/lib/store";
import type { Garment } from "@/lib/types";

function useBrandHint(id: string) {
  return useSyncExternalStore(
    subscribeBrandHints,
    () => brandHintFor(id),
    () => null,
  );
}

/** Quiet verified brand under the piece name. Junk and house names render nothing. */
export function ShownBrandLine({ garment }: { garment: Pick<Garment, "id" | "brand"> }) {
  const live = useCloset((s) => s.garments.find((item) => item.id === garment.id));
  const brand = shownBrand(live ?? garment);
  if (!brand) return null;
  return (
    <p data-shown-brand className="micro text-ink-soft">
      {brand}
    </p>
  );
}

/**
 * Uncertain brand. Yes saves the canonical name. Edit opens a text field.
 * Skip hides the chip and changes nothing on the piece.
 */
export function BrandConfirmChip({ garment }: { garment: Garment }) {
  const hint = useBrandHint(garment.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  if (!hint) return null;
  const suggestion = hint.suggestion;

  const save = (raw: string) => {
    const brand = canonicalBrand(raw) || raw.trim();
    if (!brand) return;
    const row = useCloset.getState().garments.find((item) => item.id === garment.id) ?? garment;
    const marked = markManual(row, ["brand"]);
    useCloset.getState().updateGarment(garment.id, { brand, manualFields: marked.manualFields });
    clearBrandHint(garment.id);
    setEditing(false);
  };

  return (
    <div data-brand-confirm className="space-y-2">
      <p className="text-sm text-ink">Looks like {suggestion} — right?</p>
      {editing ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(draft);
          }}
        >
          <input
            aria-label="Brand"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="h-11 min-w-0 flex-1 border border-hairline bg-card px-2 text-sm"
          />
          <button type="submit" className="min-h-11 border border-hairline px-3 text-xs text-ink-soft">
            Save
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-brand-yes
            className="min-h-11 border border-hairline px-3 text-xs text-ink-soft"
            onClick={() => save(suggestion)}
          >
            Yes
          </button>
          <button
            type="button"
            data-brand-edit
            className="min-h-11 border border-hairline px-3 text-xs text-ink-soft"
            onClick={() => {
              setDraft(suggestion);
              setEditing(true);
            }}
          >
            Edit
          </button>
          <button
            type="button"
            data-brand-skip
            className="min-h-11 border border-hairline px-3 text-xs text-ink-soft"
            onClick={() => skipBrandHint(garment.id)}
          >
            Skip
          </button>
        </div>
      )}
    </div>
  );
}
