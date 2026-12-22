import { useEffect, useMemo, useState } from "react";
import {
  beginUnlockFill,
  stepUnlockFill,
  whatsMissingShell,
  type WhatsMissingView,
} from "@/lib/whats-missing";
import type { Garment } from "@/lib/types";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";

function scheduleIdle(run: () => void): () => void {
  const id = window.setTimeout(run, 0);
  return () => window.clearTimeout(id);
}

/** Collapsed gap list for the Closet page. Hidden until the closet has real holes. */
export function WhatsMissing({ garments, hydrated }: { garments: Garment[]; hydrated: boolean }) {
  const wardrobe = useCurrentWardrobeMode();
  const shell = useMemo(() => whatsMissingShell(garments, { wardrobe }), [garments, wardrobe]);
  const [filled, setFilled] = useState<WhatsMissingView | null>(null);

  useEffect(() => {
    setFilled(null);
    if (!hydrated || !shell.show) return;
    const fill = beginUnlockFill(shell, garments, wardrobe);
    if (!fill) return;
    let cancelled = false;
    let cancelSchedule = () => {};
    const tick = () => {
      if (cancelled) return;
      const done = stepUnlockFill(fill, 8);
      if (done) {
        setFilled(done);
        return;
      }
      cancelSchedule = scheduleIdle(tick);
    };
    cancelSchedule = scheduleIdle(tick);
    return () => {
      cancelled = true;
      cancelSchedule();
    };
  }, [garments, hydrated, shell, wardrobe]);

  if (!hydrated || !shell.show) return null;
  const view = filled ?? shell;

  return (
    <details data-testid="whats-missing" className="mt-8 border border-hairline bg-paper">
      <summary className="micro cursor-pointer px-4 py-3 text-ink-soft focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ink">
        What's Missing
        <span className="text-ink-soft"> · {view.summary}</span>
      </summary>
      <ul className="mt-3 grid gap-4 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {view.items.map((item) => (
          <li key={item.title} className="border border-hairline bg-paper p-4">
            <p className="font-editorial text-2xl tracking-tight">{item.title}</p>
            <p className="mt-2 text-sm text-ink-soft leading-relaxed">{item.body}</p>
            {item.unlockLine && <p className="mt-2 text-sm text-ink">{item.unlockLine}</p>}
            {item.worksWith.length > 0 && (
              <p className="mt-3 text-sm text-ink">Works with: {item.worksWith.join(" · ")}</p>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
