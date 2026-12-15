import type { CoverLoader } from "../cloud/cover.ts";
import { loadCoverBlob } from "../cloud/cover.ts";

/** Same shape as imageKey(id, "r"). The render still is optional and may be absent. */
export function tryOnRenderKey(id: string): string {
  return `idb:${id}:r`;
}

export type TryOnBlobSource = "render" | "cutout" | "original";

/**
 * Approved render when that choice is set and the still is there,
 * otherwise the full cutout, otherwise the original crop.
 */
export function cleanestTryOnSource(opts: {
  coverChoice?: "photo" | "render";
  render: boolean;
  cutout: boolean;
  original: boolean;
}): TryOnBlobSource | null {
  if (opts.coverChoice === "render" && opts.render) return "render";
  if (opts.cutout) return "cutout";
  if (opts.original) return "original";
  return null;
}

export async function loadCleanestTryOnBlob(
  g: {
    id: string;
    name?: string;
    cutoutSrc?: string;
    imageSrc?: string;
    coverChoice?: "photo" | "render";
  },
  loader: CoverLoader,
  get: (key: string) => Promise<Blob | null>,
): Promise<{ blob: Blob; source: TryOnBlobSource } | null> {
  if (g.coverChoice === "render") {
    const render = await get(tryOnRenderKey(g.id));
    if (render && render.size > 0) return { blob: render, source: "render" };
  }
  const cutout = await loadCoverBlob(g, loader, ["c"]);
  if (cutout && cutout.size > 0) return { blob: cutout, source: "cutout" };
  const original = await loadCoverBlob(g, loader, ["o"]);
  if (original && original.size > 0) return { blob: original, source: "original" };
  return null;
}
