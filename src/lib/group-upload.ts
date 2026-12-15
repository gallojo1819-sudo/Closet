import { fitFromTag } from "./fit-tag.ts";
import {
  parseGroupScan,
  type GroupItem,
  type GroupScanResult,
} from "./group-scan.ts";
import { collectKnownHashes, pieceFileHash } from "./scan.ts";
import type { Category, GarmentFit } from "./types.ts";

export type { GroupItem, GroupScanResult };
export { parseGroupScan };

/** The Add screen toggle. Off is the single-piece upload. */
export type UploadPath = "single" | "group";

export function uploadPath(severalPieces: boolean): UploadPath {
  return severalPieces ? "group" : "single";
}

/** Group pieces already carry tags. The product shot is not part of this add. */
export function groupSkipsAi(skipAi: boolean | undefined): boolean {
  return skipAi === true;
}

export type GroupCard = {
  index: number;
  item: GroupItem;
  /** Local cut-out on paper. */
  cutout: string;
  /** Masked crop of this piece, before the matte. */
  original: string;
  kept: boolean;
};

export type GroupCut = { cutout: string; original: string } | null;

export type GroupSave = {
  name: string;
  category: Category;
  subtype: string;
  colors: string[];
  material: string;
  fit: GarmentFit;
  fileHash: string;
  original: string;
  cutout: string;
  notes: string;
};

/**
 * One scan, then a local cut per item. `visionCalls` is how many times `scan` ran
 * before any card exists. Cuts are not vision calls.
 */
export async function prepareGroupCards(opts: {
  photo: string;
  scan: (image: string) => Promise<GroupScanResult>;
  cut: (photo: string, index: number, items: GroupItem[]) => Promise<GroupCut>;
}): Promise<{ visionCalls: number } & GroupScanResult & { cards: GroupCard[] }> {
  let visionCalls = 0;
  visionCalls += 1;
  const result = await opts.scan(opts.photo);
  if (!result.ok) return { visionCalls, ok: false, error: result.error, cards: [] };
  const cards: GroupCard[] = [];
  for (let index = 0; index < result.items.length; index++) {
    const item = result.items[index]!;
    const cut = await opts.cut(opts.photo, index, result.items);
    if (!cut) continue;
    cards.push({
      index,
      item,
      cutout: cut.cutout,
      original: cut.original,
      kept: true,
    });
  }
  return { visionCalls, ok: true, items: result.items, cards };
}

/** The source photo is already in the closet when any piece hash from it is stored. */
export function photoAlreadySplit(
  sourceHash: string,
  storedHashes: Array<string | undefined | null>,
): boolean {
  if (!sourceHash) return false;
  return collectKnownHashes(storedHashes).has(sourceHash);
}

/**
 * Kept cards become garment rows. A piece hash already stored is skipped.
 * This does not name or print: the caller writes the rows and stops there.
 */
export function commitKeptGroup(opts: {
  cards: GroupCard[];
  sourceHash: string;
  storedHashes: Array<string | undefined | null>;
}): { saved: GroupSave[] } {
  const seen = new Set<string>();
  for (const hash of opts.storedHashes) {
    if (hash) seen.add(hash);
  }
  const saved: GroupSave[] = [];
  for (const card of opts.cards) {
    if (!card.kept) continue;
    const fileHash = pieceFileHash(opts.sourceHash, card.item.slot, card.index);
    if (seen.has(fileHash)) continue;
    seen.add(fileHash);
    const fit = fitFromTag(undefined, card.item.fit).fit ?? card.item.fit;
    saved.push({
      name: card.item.name,
      category: card.item.category,
      subtype: card.item.subtype,
      colors: card.item.colors,
      material: card.item.material,
      fit,
      fileHash,
      original: card.original,
      cutout: card.cutout,
      notes: "",
    });
  }
  return { saved };
}

/** Server errors that name a provider stay off the screen. */
export function groupReadError(error: string): string {
  const text = error.replace(/\s+/g, " ").trim();
  if (/xai|grok|api[_ ]?key|fashn|photoroom|openai|claude/i.test(text)) {
    return "Couldn't read the pieces.";
  }
  return text || "Couldn't read the pieces.";
}
