import { useEffect, useState } from "react";

/**
 * Idea rows for one Lookbook open. Nothing is scheduled until `ready` (the
 * ranked week row is in). The build posts at once: it runs in the engine
 * worker, so there is no idle wait. The Object.is check on `inputs` is the
 * one the page used inline. `deps` are the rest of that effect's list (salt,
 * week ids, the rotation callbacks). A Re-dress that changes salt and the
 * week together is one build.
 */
export function useIdeaRows<W, S>(opts: {
  ready: boolean;
  inputs: readonly unknown[];
  deps: readonly unknown[];
  build: () => { ways: W; shown: S; book?: string[][]; baseBook?: string[][] } | Promise<{ ways: W; shown: S; book?: string[][]; baseBook?: string[][] }>;
}): { ways: W | null; shown: S | null; book: string[][] | null; baseBook: string[][] | null; ready: boolean } {
  const { ready, inputs, deps, build } = opts;
  const [held, setHeld] = useState<{ inputs: readonly unknown[]; ways: W; shown: S; book: string[][] | null; baseBook: string[][] | null } | null>(null);

  useEffect(() => {
    if (!ready) return;
    const snapshot = inputs;
    let cancelled = false;
    const apply = (built: { ways: W; shown: S; book?: string[][]; baseBook?: string[][] }) => {
      if (!cancelled) setHeld({ inputs: snapshot, ways: built.ways, shown: built.shown, book: built.book ?? null, baseBook: built.baseBook ?? null });
    };
    const run = () => {
      if (cancelled) return;
      const built = build();
      if (built && typeof (built as Promise<unknown>).then === "function") {
        void (built as Promise<{ ways: W; shown: S; book?: string[][]; baseBook?: string[][] }>).then(apply).catch(() => undefined);
        return;
      }
      apply(built as { ways: W; shown: S; book?: string[][]; baseBook?: string[][] });
    };
    /* The worker is off the main thread, so the build posts at once. */
    run();
    return () => {
      cancelled = true;
    };
    // `inputs` and `deps` are read element by element, the page's old list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ...inputs, ...deps]);

  const matched = Boolean(held && held.inputs.every((value, i) => Object.is(value, inputs[i])));
  const live = ready && matched && held ? held : null;
  return { ways: live ? live.ways : null, shown: live ? live.shown : null, book: live ? live.book : null, baseBook: live ? live.baseBook : null, ready: Boolean(live) };
}
