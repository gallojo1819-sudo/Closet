import { cameraPieceCategory } from "./camera-tag.ts";
import { parseCues, parseCutRead, type CutRead } from "./cut-read.ts";
import { parseFit } from "./fit-tag.ts";
import { isFakeName } from "./rack.ts";
import {
  isHolderLabel,
  looksLikeFace,
  parseCropBox,
  type CropBox,
  type ScanSlot,
} from "./scan.ts";
import type { Category, CutFit, CutLength, GarmentFit, KnitWeight, LegCut } from "./types.ts";

/** Laid-out pieces in one photo. Worn selfies stay on the six-box picker. */
export const GROUP_MAX = 8;

/** A box smaller than this fraction of the frame is not a piece. */
export const GROUP_MIN_AREA = 0.03;

/** Two boxes closer than this are the same garment. The first one stays. */
export const GROUP_IOU_MAX = 0.6;

/** The client sends a 1024px JPEG. Anything larger is refused before the model. */
export const GROUP_IMAGE_MAX = 1_800_000;

const GROUP_IMAGE = /^data:image\/(jpeg|png|webp);base64,/i;

export type GroupItem = {
  box: CropBox;
  name: string;
  category: Category;
  subtype: string;
  colors: string[];
  material: string;
  fit: GarmentFit;
  cutLength?: CutLength;
  cutFit?: CutFit;
  legCut?: LegCut;
  knitWeight?: KnitWeight;
  cues?: string[];
  /** Always one garment. A pair of shoes is one item. */
  count: 1;
  /** The model says this box touches another garment. */
  overlaps: boolean;
  slot: ScanSlot;
};

export type GroupScanResult =
  | { ok: true; items: GroupItem[] }
  | { ok: false; error: string };

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function scaleIfPercent(n: number): number {
  return n > 1 && n <= 100 ? n / 100 : n;
}

/**
 * The box as a fraction of the frame, before the 4% minimum in `clampBox`.
 * Area is measured here so a sliver is dropped instead of being stretched into a piece.
 */
export function looseCropBox(raw: unknown): CropBox | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const nested = o.box && typeof o.box === "object" ? (o.box as Record<string, unknown>) : o;
  const x1 = num(nested.x1);
  const y1 = num(nested.y1);
  const x2 = num(nested.x2);
  const y2 = num(nested.y2);
  let x: number;
  let y: number;
  let w: number;
  let h: number;
  if (x1 != null && y1 != null && x2 != null && y2 != null) {
    const a = scaleIfPercent(x1);
    const b = scaleIfPercent(y1);
    const c = scaleIfPercent(x2);
    const d = scaleIfPercent(y2);
    x = Math.min(a, c);
    y = Math.min(b, d);
    w = Math.abs(c - a);
    h = Math.abs(d - b);
  } else {
    const rx = num(nested.x) ?? num(nested.left);
    const ry = num(nested.y) ?? num(nested.top);
    const rw = num(nested.w) ?? num(nested.width);
    const rh = num(nested.h) ?? num(nested.height);
    if (rx == null || ry == null || rw == null || rh == null) return null;
    x = scaleIfPercent(rx);
    y = scaleIfPercent(ry);
    w = scaleIfPercent(rw);
    h = scaleIfPercent(rh);
  }
  const cx = Math.min(1, Math.max(0, x));
  const cy = Math.min(1, Math.max(0, y));
  const cw = Math.min(1 - cx, Math.max(0, w));
  const ch = Math.min(1 - cy, Math.max(0, h));
  if (cw <= 0 || ch <= 0) return null;
  return { x: cx, y: cy, w: cw, h: ch };
}

function slotOf(category: Category): ScanSlot {
  if (category === "bottom") return "bottom";
  if (category === "footwear") return "footwear";
  if (category === "outerwear") return "outerwear";
  if (category === "accessory") return "accessory";
  return "top";
}

function readCount(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  return 1;
}

function readOverlaps(raw: unknown): boolean {
  if (raw === true) return true;
  if (raw === false || raw == null) return false;
  if (typeof raw === "string") return raw.trim().toLowerCase() === "true";
  return false;
}

function readColors(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const color = item.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 24);
    if (!color || out.includes(color)) continue;
    out.push(color);
    if (out.length >= 4) break;
  }
  return out;
}

function itemFromUnknown(raw: unknown): GroupItem | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = String(o.name ?? o.label ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
  if (!name || isFakeName(name) || isHolderLabel(name)) return null;
  const subtype = String(o.subtype ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  const category = cameraPieceCategory(name, subtype, String(o.category ?? ""));
  if (category === "other") return null;
  const loose = looseCropBox(o);
  if (!loose || loose.w * loose.h < GROUP_MIN_AREA) return null;
  const box = parseCropBox(o);
  if (!box || looksLikeFace(name, category, box)) return null;
  const count = readCount(o.count);
  if (count > 2) return null;
  if (count > 1 && category !== "footwear") return null;
  const material = String(o.material ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);
  const cut: CutRead = parseCutRead(o, category, subtype);
  const cues = parseCues(o.cues);
  return {
    box,
    name,
    category,
    subtype,
    colors: readColors(o.colors),
    material,
    fit: parseFit(o.fit),
    ...cut,
    ...(cues.length ? { cues } : {}),
    count: 1,
    overlaps: readOverlaps(o.overlaps),
    slot: slotOf(category),
  };
}

/** Intersection over union of two fractional boxes. 0 when they miss. */
export function boxIou(a: CropBox, b: CropBox): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const union = a.w * a.h + b.w * b.h - inter;
  if (union <= 0) return 0;
  return inter / union;
}

/**
 * A group photo the model may see. Only a jpeg, png, or webp data URL, and
 * only within the size of the 1024px copy the client sends.
 */
export function groupImageInput(
  image: unknown,
): { ok: true; image: string } | { ok: false; error: string } {
  if (typeof image !== "string" || !GROUP_IMAGE.test(image) || image.length > GROUP_IMAGE_MAX) {
    return { ok: false, error: "Couldn't read the pieces." };
  }
  return { ok: true, image };
}

/** Faces, hands, hangers, tiny boxes, and near-duplicate boxes are dropped. At most eight, in model order. */
export function sanitizeGroupItems(raw: unknown[]): GroupItem[] {
  const out: GroupItem[] = [];
  for (const row of raw) {
    if (out.length >= GROUP_MAX) break;
    const item = itemFromUnknown(row);
    if (!item) continue;
    if (out.some((prev) => boxIou(prev.box, item.box) > GROUP_IOU_MAX)) continue;
    out.push(item);
  }
  return out;
}

/** Model JSON for one group photo. Unknown text is no items, never a guessed piece. */
export function parseGroupScan(text: string): { items: GroupItem[] } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return { items: [] };
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const raw = Array.isArray(parsed.items)
      ? parsed.items
      : Array.isArray(parsed.boxes)
        ? parsed.boxes
        : [];
    return { items: sanitizeGroupItems(raw) };
  } catch {
    return { items: [] };
  }
}
