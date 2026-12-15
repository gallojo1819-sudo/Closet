import { blobToDataUrl } from "../images.ts";
import {
  editedOnly,
  fittedSize,
  GARMENT_EDGE,
  longEdgeOf,
  PERSON_JPEG_Q,
  personTargetEdge,
  type TryOnEncodeSpec,
  type TryOnProfile,
  type TryOnSlot,
  type TryOnSource,
} from "./model.ts";
import { tryOnPassPrompt } from "./prompt.ts";

/** One person plus one garment must stay under this, inside the request limit. */
export const PASS_BODY_MAX_BYTES = Math.floor(3.8 * 1024 * 1024);
export const GARMENT_EDGE_MIN = 768;

export function passBodyBytes(personImage: string, garmentImage: string, prompt: string): number {
  return new TextEncoder().encode(JSON.stringify({ personImage, garmentImage, prompt })).byteLength;
}

/** 10% smaller, and never under the floor. */
export function smallerEdge(edge: number): number {
  return Math.max(GARMENT_EDGE_MIN, Math.floor(edge * 0.9));
}

export type TryOnRequestGarment = {
  name: string;
  category: string;
  slot: TryOnSlot;
  blob: Blob;
  source: TryOnSource;
  width: number;
  height: number;
  /** PNG only when the still has transparency. Opaque garments are JPEG. */
  hasAlpha?: boolean;
};

export type BuiltTryOnGarment = {
  name: string;
  category: string;
  slot: Exclude<TryOnSlot, "shoe">;
  image: string;
  source: TryOnSource;
  width: number;
  height: number;
  longEdge: number;
};

export type BuiltTryOnRequest = {
  refImage: string;
  personWidth: number;
  personHeight: number;
  garments: BuiltTryOnGarment[];
  tuck?: string;
  profile?: TryOnProfile;
};

const RANK: Record<TryOnSlot, number> = {
  bottom: 0,
  top: 1,
  outer: 2,
  shoe: 3,
};

/**
 * Person at 1024–1536, each garment at long edge 1024.
 * A person already in range is not encoded again. An opaque garment is one JPEG
 * at q0.92; a transparent still stays PNG. If a pass body would exceed 3.8 MB,
 * the garment edge steps down by 10% until it fits or reaches 768.
 * Shoes are left off the request.
 */
export async function buildTryOnRequest(args: {
  person: { blob: Blob; width: number; height: number };
  garments: TryOnRequestGarment[];
  tuck?: string;
  profile?: TryOnProfile;
  encode: (blob: Blob, spec: TryOnEncodeSpec) => Promise<string>;
  personDataUrl?: (blob: Blob) => Promise<string>;
}): Promise<BuiltTryOnRequest> {
  const personLong = longEdgeOf(args.person.width, args.person.height);
  const target = personTargetEdge(personLong);
  let refImage: string;
  let personWidth = args.person.width;
  let personHeight = args.person.height;
  if (target === null) {
    const toUrl = args.personDataUrl ?? blobToDataUrl;
    refImage = await toUrl(args.person.blob);
  } else {
    const size = fittedSize(args.person.width, args.person.height, target);
    refImage = await args.encode(args.person.blob, {
      width: size.width,
      height: size.height,
      mime: "image/jpeg",
      quality: PERSON_JPEG_Q,
    });
    personWidth = size.width;
    personHeight = size.height;
  }
  const ordered = editedOnly(args.garments).sort((a, b) => RANK[a.slot] - RANK[b.slot]);
  const garments: BuiltTryOnGarment[] = [];
  for (const g of ordered) {
    const prompt = tryOnPassPrompt({
      name: g.name,
      slot: g.slot,
      first: garments.length === 0,
      profile: args.profile,
      tuck: args.tuck,
    });
    const mime = g.hasAlpha ? "image/png" : "image/jpeg";
    let edge = GARMENT_EDGE;
    let size = fittedSize(g.width, g.height, edge);
    let image = await args.encode(g.blob, {
      width: size.width,
      height: size.height,
      mime,
      ...(mime === "image/jpeg" ? { quality: PERSON_JPEG_Q } : {}),
    });
    while (passBodyBytes(refImage, image, prompt) > PASS_BODY_MAX_BYTES && edge > GARMENT_EDGE_MIN) {
      const next = smallerEdge(edge);
      if (next === edge) break;
      edge = next;
      size = fittedSize(g.width, g.height, edge);
      image = await args.encode(g.blob, {
        width: size.width,
        height: size.height,
        mime,
        ...(mime === "image/jpeg" ? { quality: PERSON_JPEG_Q } : {}),
      });
    }
    garments.push({
      name: g.name,
      category: g.category,
      slot: g.slot,
      image,
      source: g.source,
      width: size.width,
      height: size.height,
      longEdge: longEdgeOf(size.width, size.height),
    });
  }
  return {
    refImage,
    personWidth,
    personHeight,
    garments,
    ...(args.tuck ? { tuck: args.tuck } : {}),
    ...(args.profile ? { profile: args.profile } : {}),
  };
}
