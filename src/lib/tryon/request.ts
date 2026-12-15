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

export type TryOnRequestGarment = {
  name: string;
  category: string;
  slot: TryOnSlot;
  blob: Blob;
  source: TryOnSource;
  width: number;
  height: number;
};

export type BuiltTryOnGarment = {
  name: string;
  category: string;
  slot: Exclude<TryOnSlot, "shoe">;
  image: string;
  source: TryOnSource;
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
 * A person already in range is not encoded again. Garments are one PNG encode.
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
    const size = fittedSize(g.width, g.height, GARMENT_EDGE);
    const image = await args.encode(g.blob, {
      width: size.width,
      height: size.height,
      mime: "image/png",
    });
    garments.push({
      name: g.name,
      category: g.category,
      slot: g.slot,
      image,
      source: g.source,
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
