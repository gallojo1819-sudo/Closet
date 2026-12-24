import { PICK_PIECE } from "@/lib/buy-check/copy";
import type { BuyChoice } from "@/lib/buy-check/read";

export function PiecePicker({
  choices,
  onPick,
}: {
  choices: BuyChoice[];
  onPick: (src: string) => void;
}) {
  return (
    <div data-buy-picker>
      <p className="font-editorial text-2xl tracking-tight">{PICK_PIECE}</p>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {choices.map((choice) => (
          <li key={choice.id}>
            <button
              type="button"
              onClick={() => onPick(choice.src)}
              className="w-full min-h-11 text-left"
            >
              <img src={choice.src} alt={choice.name} className="aspect-[4/5] w-full object-cover photo-ground" />
              <span className="mt-1 block text-sm text-ink">{choice.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
