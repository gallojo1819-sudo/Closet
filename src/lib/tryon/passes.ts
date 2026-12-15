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

/**
 * One garment per pass. Each pass is handed the previous result as the person.
 * The edit function is the provider: this loop does not know which one.
 */
export async function runTryOnPasses(
  input: TryOnPreviewInput,
  edit: TryOnEdit,
): Promise<{ ok: true; image: string } | { ok: false; error: string }> {
  const planned = planTryOnPasses(input);
  if (!planned.length) return { ok: false, error: "No garment to try on." };
  let personImage = input.refImage;
  for (let i = 0; i < planned.length; i++) {
    const pass = planned[i]!;
    const res = await edit({
      ...pass,
      personImage,
      remaining: planned.length - i,
    });
    if (!res.ok) return res;
    personImage = res.image;
  }
  return { ok: true, image: personImage };
}

export { imagineEditBody };
