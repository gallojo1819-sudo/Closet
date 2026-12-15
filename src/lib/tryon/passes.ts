import { editedOnly, imagineEditBody } from "./model.ts";
import type { TryOnProfile, TryOnSlot } from "./model.ts";
import { tryOnPassPrompt } from "./prompt.ts";

export type TryOnGarmentIn = {
  name: string;
  category: string;
  slot: TryOnSlot;
  image: string;
};

/** What the server function receives. The prompt is built here, not on the client. */
export type TryOnPreviewInput = {
  refImage: string;
  garments: TryOnGarmentIn[];
  tuck?: string;
  profile?: TryOnProfile;
};

export type TryOnPass = {
  index: number;
  remaining: number;
  slot: Exclude<TryOnSlot, "shoe">;
  name: string;
  prompt: string;
  garmentImage: string;
  personImage: string;
};

const PASS_RANK: Record<TryOnSlot, number> = {
  bottom: 0,
  top: 1,
  outer: 2,
  shoe: 3,
};

/** Bottom, then top, then outer. Shoes stay out of the edit. */
export function planTryOnPasses(input: TryOnPreviewInput): Omit<TryOnPass, "personImage" | "remaining">[] {
  const garments = editedOnly(input.garments.filter((g) => g.image)).sort(
    (a, b) => PASS_RANK[a.slot] - PASS_RANK[b.slot],
  );
  return garments.map((g, index) => ({
    index,
    slot: g.slot,
    name: g.name,
    garmentImage: g.image,
    prompt: tryOnPassPrompt({
      name: g.name,
      slot: g.slot,
      first: index === 0,
      profile: input.profile,
      tuck: input.tuck,
    }),
  }));
}

export type TryOnEdit = (
  pass: TryOnPass,
) => Promise<{ ok: true; image: string } | { ok: false; error: string }>;

export type TryOnPartial = { image: string; done: number };

export type TryOnRun =
  | { ok: true; image: string; calls: number }
  | { ok: false; error: string; calls: number; aborted: boolean; partial: TryOnPartial | null };

/** A stopped chain. The partial is the last finished pass, so a retry does not repay it. */
export class TryOnStopped extends Error {
  readonly partial: TryOnPartial | null;
  constructor(message: string, partial: TryOnPartial | null) {
    super(message);
    this.name = "TryOnStopped";
    this.partial = partial;
  }
}

/**
 * One garment per pass, on the client. Each pass is handed the previous result
 * as the person. The edit function is one server call (one quota unit). A later
 * provider plugs in here the same way: the loop does not know which edit it runs.
 * Nothing starts after `signal` aborts, and a failed pass does not start the next.
 */
export async function runTryOnPasses(
  input: TryOnPreviewInput,
  edit: TryOnEdit,
  opts?: { signal?: AbortSignal; skip?: number; startImage?: string },
): Promise<TryOnRun> {
  const planned = planTryOnPasses(input);
  const skip = Math.max(0, opts?.skip ?? 0);
  if (!planned.length) {
    return { ok: false, error: "No garment to try on.", calls: 0, aborted: false, partial: null };
  }
  if (skip >= planned.length && opts?.startImage) {
    return { ok: true, image: opts.startImage, calls: 0 };
  }
  let personImage = skip > 0 && opts?.startImage ? opts.startImage : input.refImage;
  let done = skip > 0 && opts?.startImage ? skip : 0;
  let calls = 0;
  for (let i = done; i < planned.length; i++) {
    if (opts?.signal?.aborted) {
      return {
        ok: false,
        error: "timeout",
        calls,
        aborted: true,
        partial: done > 0 ? { image: personImage, done } : null,
      };
    }
    const pass = planned[i]!;
    calls += 1;
    const res = await edit({
      ...pass,
      personImage,
      remaining: planned.length - i,
    });
    if (opts?.signal?.aborted) {
      if (res.ok) {
        done += 1;
        personImage = res.image;
      }
      return {
        ok: false,
        error: "timeout",
        calls,
        aborted: true,
        partial: done > 0 ? { image: personImage, done } : null,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        error: res.error,
        calls,
        aborted: false,
        partial: done > 0 ? { image: personImage, done } : null,
      };
    }
    personImage = res.image;
    done += 1;
  }
  return { ok: true, image: personImage, calls };
}

export { imagineEditBody };
