import { oversizedOf } from "./stylist/oversized.ts";
import type { FitSource, Garment, GarmentFit } from "./types.ts";

export const FIT_CHIPS: readonly { value: GarmentFit; label: string }[] = [
  { value: "slim", label: "Slim" },
  { value: "regular", label: "Regular" },
  { value: "relaxed", label: "Relaxed" },
  { value: "oversized", label: "Oversized" },
];

/** The sheet offers a fit chip on these slots. Shoes and accessories have no fit. */
export const FIT_CHIP_CATEGORIES: ReadonlySet<string> = new Set(["top", "bottom", "outerwear", "dress"]);

/**
 * slim, relaxed and oversized pass through. Anything else, including a missing value, is regular.
 * This is the only fit parse. The upload still makes one tag call.
 */
export function parseFit(raw: unknown): GarmentFit {
  const fitRaw = String(raw ?? "regular");
  if (fitRaw === "slim" || fitRaw === "relaxed" || fitRaw === "oversized") return fitRaw;
  return "regular";
}

/**
 * A tag may set the fit. A row Joe already corrected (`fitSource` manual) keeps that choice.
 * This does not write the oversized flag. An explicit On or Off still wins in `oversizedOf`.
 */
export function fitFromTag(
  row: { fitSource?: FitSource } | undefined,
  fit: GarmentFit | undefined,
): Partial<Pick<Garment, "fit" | "fitSource">> {
  if (!fit || row?.fitSource === "manual") return {};
  return { fit, fitSource: "tag" };
}

/**
 * The chip that is on. A stored fit wins. When the row has no fit and Joe has not chosen
 * by hand, an oversized piece (the flag, or the seed list) shows Oversized.
 */
export function shownFit(g: {
  id: string;
  fit?: string;
  fitSource?: FitSource;
  oversized?: boolean;
}): GarmentFit {
  if (g.fit === "slim" || g.fit === "regular" || g.fit === "relaxed" || g.fit === "oversized") return g.fit;
  if (g.fitSource !== "manual" && oversizedOf(g)) return "oversized";
  return "regular";
}
