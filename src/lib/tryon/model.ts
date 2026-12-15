/** Shared try-on sizes and the image-edit body. No network, no key. */

export const PERSON_MIN_EDGE = 1024;
export const PERSON_MAX_EDGE = 1536;
export const GARMENT_EDGE = 1024;
export const PERSON_JPEG_Q = 0.92;

export const IMAGINE_EDIT_URL = "https://api.x.ai/v1/images/edits";
export const IMAGINE_MODEL = "grok-imagine-image-2.0";

export type TryOnSlot = "bottom" | "top" | "outer" | "shoe";

export type EditedSlot = Exclude<TryOnSlot, "shoe">;

export function editedOnly<T extends { slot: TryOnSlot }>(items: T[]): (T & { slot: EditedSlot })[] {
  return items.filter((item): item is T & { slot: EditedSlot } => isEditedSlot(item.slot));
}

export function isEditedSlot(slot: TryOnSlot): slot is EditedSlot {
  switch (slot) {
    case "bottom":
    case "top":
    case "outer":
      return true;
    case "shoe":
      return false;
    default: {
      const neverSlot: never = slot;
      return neverSlot;
    }
  }
}

export type TryOnSource = "render" | "cutout" | "original";

export type TryOnProfile = {
  height?: string;
  build?: string;
};

export type TryOnEncodeSpec = {
  width: number;
  height: number;
  mime: "image/png" | "image/jpeg";
  quality?: number;
};

/** Null when the long edge is already inside 1024–1536, so the file is not encoded again. */
export function personTargetEdge(longEdge: number): number | null {
  if (longEdge >= PERSON_MIN_EDGE && longEdge <= PERSON_MAX_EDGE) return null;
  if (longEdge < PERSON_MIN_EDGE) return PERSON_MIN_EDGE;
  return PERSON_MAX_EDGE;
}

export function fittedSize(
  width: number,
  height: number,
  longEdge: number,
): { width: number; height: number } {
  const long = Math.max(width, height, 1);
  const scale = longEdge / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function longEdgeOf(width: number, height: number): number {
  return Math.max(width, height);
}

/** One edit: the person so far, plus the single garment for this pass. */
export function imagineEditBody(prompt: string, personImage: string, garmentImage: string) {
  return {
    model: IMAGINE_MODEL,
    prompt,
    images: [
      { url: personImage, type: "image_url" as const },
      { url: garmentImage, type: "image_url" as const },
    ],
  };
}
