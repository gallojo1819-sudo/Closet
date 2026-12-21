import { useCloset } from "@/lib/store";
import { emptyTaste } from "@/lib/taste";
import { activeFeedback, recordFeedback, traitsOf, type ObservedWear } from "@/lib/taste-learn";
import { pairKeysOf } from "@/lib/taste-pairs";
import type { TasteFeedback } from "@/lib/taste";
import type { Garment } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Explicit like / dislike. Skip, Wear, Save and Re-dress never mount this. */
export function TasteButtons({
  id,
  ids,
  source,
  pieces,
  observed,
  className,
}: {
  id: string;
  ids: readonly string[];
  source: TasteFeedback["source"];
  pieces: readonly Garment[];
  observed?: ObservedWear;
  className?: string;
}) {
  const taste = useCloset((s) => s.taste) ?? emptyTaste();
  const setTaste = useCloset((s) => s.setTaste);
  const active = activeFeedback(taste, id, source);
  const tap = (signal: "like" | "dislike") => {
    setTaste(
      recordFeedback(taste, {
        id,
        ids: [...ids],
        signal,
        source,
        traits: traitsOf(pieces, observed),
        ...(source === "swap" ? {} : { pairs: pairKeysOf(pieces) }),
        at: new Date().toISOString(),
      }),
    );
  };
  return (
    <div data-taste-buttons={source} className={cn("flex flex-wrap gap-2", className)}>
      <button
        type="button"
        data-taste-like={id}
        aria-pressed={active === "like"}
        onClick={() => tap("like")}
        className={cn(
          "micro min-h-[44px] border px-3 py-2",
          active === "like" ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft hover:border-hairline-strong hover:text-ink",
        )}
      >
        I like this
      </button>
      <button
        type="button"
        data-taste-dislike={id}
        aria-pressed={active === "dislike"}
        onClick={() => tap("dislike")}
        className={cn(
          "micro min-h-[44px] border px-3 py-2",
          active === "dislike" ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft hover:border-hairline-strong hover:text-ink",
        )}
      >
        Not for me
      </button>
    </div>
  );
}
