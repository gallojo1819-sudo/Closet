import { fitFromTag } from "./fit-tag.ts";
import type { GroupCut } from "./group-cut.ts";
import {
  parseGroupScan,
  type GroupItem,
  type GroupScanResult,
} from "./group-scan.ts";
import { markManual } from "./manual-fields.ts";
import { collectKnownHashes, pieceFileHash, type CropBox, type ScanSlot } from "./scan.ts";
import type { Category, GarmentFit, ManualField } from "./types.ts";

export type { GroupCut };

export const SPLIT_THEM = "This looks like several pieces. Split them?";
export const GROUP_ONE_AT_A_TIME = "Group photos are added one at a time. Using the first.";
export const CUT_FAILED_NOTE = "Couldn't cut this one out. Add it anyway or drop it.";

const PERSON_WORN = /\b(person|people|selfie|wearing)\b/i;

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

/** Laid out on a surface, not a person wearing the clothes. The boxes are already in hand. */
export function isLaidOutGroup(reason: string, boxes: number): boolean {
  return boxes >= 2 && !PERSON_WORN.test(reason);
}

export type GroupCard = {
  index: number;
  item: GroupItem;
  /** Local cut-out on paper. Empty when the matte could not separate the piece. */
  cutout: string;
  /** Plain crop of this piece. Not the masked pixels. */
  original: string;
  kept: boolean;
  /** The matte failed. The card shows the plain crop and starts dropped. */
  failed: boolean;
  /** Name, category, or subtype the person changed on the review. */
  manualFields?: ManualField[];
};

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
  manualFields?: ManualField[];
};

/** "3 of 5 pieces were cut out." Empty when every piece cut cleanly. */
export function groupCutLine(cards: GroupCard[]): string {
  const failed = cards.filter((card) => card.failed).length;
  if (!failed) return "";
  return `${cards.length - failed} of ${cards.length} pieces were cut out.`;
}

function cardFromCut(index: number, item: GroupItem, cut: GroupCut): GroupCard {
  const failed = !cut || cut.failed;
  return {
    index,
    item,
    cutout: cut?.cutout ?? "",
    original: cut?.original ?? "",
    kept: !failed,
    failed,
  };
}

async function layCards(
  items: GroupItem[],
  cut: (index: number, items: GroupItem[]) => Promise<GroupCut>,
): Promise<GroupCard[]> {
  const cards: GroupCard[] = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    let cutResult: GroupCut = null;
    try {
      cutResult = await cut(index, items);
    } catch {
      cutResult = null;
    }
    cards.push(cardFromCut(index, item, cutResult));
  }
  return cards;
}

/**
 * One scan, then a local cut per item. `visionCalls` is how many times `scan` ran
 * before any card exists. Cuts are not vision calls.
 */
export async function prepareGroupCards(opts: {
  photo: string;
  scan: (image: string) => Promise<GroupScanResult>;
  cut: (index: number, items: GroupItem[]) => Promise<GroupCut>;
}): Promise<{ visionCalls: number } & GroupScanResult & { cards: GroupCard[] }> {
  let visionCalls = 0;
  visionCalls += 1;
  const result = await opts.scan(opts.photo);
  if (!result.ok) return { visionCalls, ok: false, error: result.error, cards: [] };
  const cards = await layCards(result.items, opts.cut);
  return { visionCalls, ok: true, items: result.items, cards };
}

/**
 * The single-piece scan already returned these boxes. Building the review
 * does not call the model again.
 */
export async function prepareSplitCards(opts: {
  items: GroupItem[];
  cut: (index: number, items: GroupItem[]) => Promise<GroupCut>;
}): Promise<{ visionCalls: number; cards: GroupCard[] }> {
  const cards = await layCards(opts.items, opts.cut);
  return { visionCalls: 0, cards };
}

/** Worn-picker boxes reused as group items. Missing tags stay empty. */
export function groupItemsFromBoxes(
  boxes: { name: string; category: Category; box: CropBox | null; slot: ScanSlot }[],
): GroupItem[] {
  const items: GroupItem[] = [];
  for (const box of boxes) {
    if (!box.box || items.length >= 8) continue;
    items.push({
      box: box.box,
      name: box.name,
      category: box.category,
      subtype: "",
      colors: [],
      material: "",
      fit: "regular",
      count: 1,
      overlaps: false,
      slot: box.slot,
    });
  }
  return items;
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
    const marked = markManual(
      {} as { manualFields?: ManualField[] },
      card.manualFields ?? [],
    );
    saved.push({
      name: card.item.name,
      category: card.item.category,
      subtype: card.item.subtype,
      colors: card.item.colors,
      material: card.item.material,
      fit,
      fileHash,
      original: card.original,
      cutout: card.cutout || card.original,
      notes: "",
      ...(marked.manualFields?.length ? { manualFields: marked.manualFields } : {}),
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
