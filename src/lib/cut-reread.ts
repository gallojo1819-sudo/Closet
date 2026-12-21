/**
 * Tap-only re-read of fit and cut for one piece. Never runs on its own.
 * Writes cut fields (unless cutSource is manual) and fit through fitFromTag.
 */
import { tagGarment } from "./ai.ts";
import { cutPatchFromRead, parseCues } from "./cut-read.ts";
import { fitFromTag, parseFit } from "./fit-tag.ts";
import { readGarmentPhoto } from "./plate-pass.ts";
import { useCloset } from "./store.ts";
import { wardrobeField } from "./wardrobe-mode.ts";
import type { Garment } from "./types.ts";

export async function rereadFitAndCut(
  id: string,
  tag: typeof tagGarment = tagGarment,
): Promise<boolean> {
  const row = useCloset.getState().garments.find((g) => g.id === id);
  if (!row || row.demo) return false;
  const photo =
    (await readGarmentPhoto(row.id, row.imageSrc).catch(() => null)) ||
    (row.cutoutSrc ? await readGarmentPhoto(row.id, row.cutoutSrc).catch(() => null) : null);
  if (!photo) return false;
  let result: Awaited<ReturnType<typeof tagGarment>>;
  try {
    result = await tag({ data: { image: photo, ...wardrobeField() } });
  } catch {
    return false;
  }
  if (!result.ok) return false;
  const current = useCloset.getState().garments.find((g) => g.id === id);
  if (!current) return false;
  const cut = cutPatchFromRead(current, result, result.category || current.category);
  const fit = fitFromTag(current, parseFit(result.fit));
  const cues = current.cutSource === "manual" ? {} : parseCues(result.cues).length ? { cues: parseCues(result.cues) } : {};
  const patch: Partial<Garment> = { ...cut, ...fit, ...cues };
  if (Object.keys(patch).length === 0) return true;
  useCloset.getState().updateGarment(id, patch);
  return true;
}
