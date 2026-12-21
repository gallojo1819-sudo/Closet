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
export const KEEP_AS_ONE = "No, keep as one";
export const CUT_FAILED_NOTE = "Couldn't cut this one out. Add it anyway or drop it.";
export const RETRY_CUT = "Retry cut";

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

/** "Photo 2 of 3". Empty when there is only one photo in the queue. */
export function groupPhotoLine(photo: number, total: number): string {
  if (total <= 1) return "";
  return `Photo ${photo} of ${total}`;
}

/**
 * Read every file. A null read (already in the closet, or not clothes) is skipped.
 * The queue is numbered after the skips, one review at a time.
 */
export async function collectGroupDrafts<T>(
  files: T[],
  read: (file: T) => Promise<{ sourceHash: string; cards: GroupCard[] } | null>,
): Promise<Array<{ sourceHash: string; cards: GroupCard[]; photo: number; total: number }>> {
  const found: { sourceHash: string; cards: GroupCard[] }[] = [];
  for (const file of files) {
    const draft = await read(file);
    if (draft && draft.cards.length) found.push(draft);
  }
  return found.map((draft, index) => ({
    ...draft,
    photo: index + 1,
    total: found.length,
  }));
}

/**
 * Boxes that share one tall column are a person wearing clothes, not pieces
 * laid next to each other. The shared strip has to be real, and the stack
 * has to run most of the frame.
 */
function isWornColumn(boxes: CropBox[]): boolean {
  const left = Math.max(...boxes.map((box) => box.x));
  const right = Math.min(...boxes.map((box) => box.x + box.w));
  const top = Math.min(...boxes.map((box) => box.y));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return right - left > 0.08 && bottom - top > 0.62;
}

/**
 * A flat lay from a scan that already ran. A worn selfie is not one, even when
 * the reason never says so: kind garment/skip is one piece, a person word is a
 * selfie, and a vertical column of boxes is a body.
 */
export function isLaidOutGroup(scan: {
  kind?: string;
  reason?: string;
  boxes: Array<{ box: CropBox | null }>;
}): boolean {
  if (scan.kind === "skip" || scan.kind === "garment") return false;
  if (PERSON_WORN.test(scan.reason ?? "")) return false;
  const boxes = scan.boxes.map((row) => row.box).filter((box): box is CropBox => Boolean(box));
  if (boxes.length < 2) return false;
  if (isWornColumn(boxes)) return false;
  return true;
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
  cutLength?: GroupItem["cutLength"];
  cutFit?: GroupItem["cutFit"];
  legCut?: GroupItem["legCut"];
  knitWeight?: GroupItem["knitWeight"];
  cues?: string[];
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
      ...(card.item.cutLength ? { cutLength: card.item.cutLength } : {}),
      ...(card.item.cutFit ? { cutFit: card.item.cutFit } : {}),
      ...(card.item.legCut ? { legCut: card.item.legCut } : {}),
      ...(card.item.knitWeight ? { knitWeight: card.item.knitWeight } : {}),
      ...(card.item.cues?.length ? { cues: card.item.cues } : {}),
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
