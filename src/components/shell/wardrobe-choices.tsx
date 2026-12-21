import { cn } from "@/lib/utils";
import { WARDROBE_MODES, type WardrobeMode } from "@/lib/wardrobe-mode";

const LABELS: Record<WardrobeMode, string> = {
  mens: "Men's",
  womens: "Women's",
  both: "Both",
};

/** The three wardrobe choices. Plain words only. */
export function WardrobeChoices({
  mode,
  onPick,
}: {
  mode: WardrobeMode | null;
  onPick: (mode: WardrobeMode) => void;
}) {
  return (
    <div>
      <p className="text-sm">How do you dress?</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {WARDROBE_MODES.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={mode === id}
            onClick={() => onPick(id)}
            className={cn(
              "h-11 border px-3 text-sm",
              mode === id ? "border-ink bg-ink text-paper" : "border-hairline",
            )}
          >
            {LABELS[id]}
          </button>
        ))}
      </div>
      <p className="mt-2 text-sm text-ink-soft">You can change this anytime.</p>
    </div>
  );
}
