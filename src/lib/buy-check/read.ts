/**
 * Read one buy-check photo. Tag and classify are injected so tests need no network.
 */
import { classifyScan, tagGarment, type ClassifyScanResult, type TagResult } from "../ai.ts";
import { isGateMessage } from "../auth/ai-quota.ts";
import { HEIC_ERROR, isImageFile } from "../camera.ts";
import { CAMERA_TAG_MS, NAMING_RETRY_MS, wordsCategory } from "../camera-tag.ts";
import { shrinkFile, withTimeout, type IngestShrink } from "../ingest.ts";
import { isFakeName } from "../rack.ts";
import { cropToBox, padBox, type CropBox, type WornBox } from "../scan.ts";
import { wardrobeField } from "../wardrobe-mode.ts";
import { candidateFromTag, type BuyCandidate } from "./candidate.ts";
import { CROP_AGAIN, NOT_CLOTHES } from "./copy.ts";

export const BUY_SHRINK_EDGE = 1024;

export type BuyChoice = { id: string; name: string; src: string };

export type BuyRead =
  | { status: "ready"; candidate: BuyCandidate; imageSrc: string }
  | { status: "pick"; imageSrc: string; choices: BuyChoice[] }
  | { status: "manual"; imageSrc: string }
  | { status: "message"; message: string };

export type BuyReadDeps = {
  shrink: (file: File, maxEdge: number) => Promise<IngestShrink>;
  tag: (image: string) => Promise<TagResult>;
  classify: (image: string) => Promise<ClassifyScanResult>;
  crop: (dataUrl: string, box: CropBox) => Promise<string | null>;
  withTimeout: <T>(p: Promise<T>, ms: number) => Promise<T | null>;
};

type TagTry =
  | { kind: "ok"; tag: Extract<TagResult, { ok: true }> }
  | { kind: "miss" }
  | { kind: "gate"; message: string };

function defaultDeps(): BuyReadDeps {
  return {
    shrink: (file, maxEdge) => shrinkFile(file, maxEdge),
    tag: (image) => tagGarment({ data: { image, ...wardrobeField() } }),
    classify: (image) => classifyScan({ data: { image } }),
    crop: (dataUrl, box) => cropToBox(dataUrl, box),
    withTimeout,
  };
}

function asFile(input: Blob): File {
  if (input instanceof File) return input;
  return new File([input], "photo.jpg", { type: input.type || "image/jpeg" });
}

function namedOne(tag: Extract<TagResult, { ok: true }>): boolean {
  const name = (tag.name ?? "").trim();
  return Boolean(name) && !isFakeName(name);
}

function isFootwear(tag: Extract<TagResult, { ok: true }>): boolean {
  if (tag.category === "footwear") return true;
  return wordsCategory(`${tag.name} ${tag.subtype ?? ""}`) === "footwear";
}

function needsSplit(tag: Extract<TagResult, { ok: true }>): boolean {
  if (isFootwear(tag)) return tag.person === true;
  const count = typeof tag.count === "number" && tag.count > 1 ? tag.count : 1;
  return count > 1 || tag.person === true;
}

function looksUnslotted(tag: Extract<TagResult, { ok: true }>): boolean {
  return tag.category === "other";
}

async function tagOnce(image: string, deps: BuyReadDeps, ms: number): Promise<TagTry> {
  try {
    const tag = await deps.withTimeout(deps.tag(image), ms);
    if (!tag) return { kind: "miss" };
    if (!tag.ok) {
      if (isGateMessage(tag.error)) return { kind: "gate", message: tag.error };
      return { kind: "miss" };
    }
    if (!namedOne(tag)) return { kind: "miss" };
    return { kind: "ok", tag };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (isGateMessage(msg)) return { kind: "gate", message: msg };
    return { kind: "miss" };
  }
}

function readyOf(tag: Extract<TagResult, { ok: true }>, imageSrc: string): BuyRead {
  return { status: "ready", candidate: candidateFromTag(tag, imageSrc), imageSrc };
}

async function choicesOf(
  image: string,
  boxes: WornBox[],
  deps: BuyReadDeps,
): Promise<BuyChoice[]> {
  const choices: BuyChoice[] = [];
  for (const box of boxes) {
    if (!box.box) continue;
    const src = await deps.crop(image, padBox(box.box));
    if (!src) continue;
    choices.push({ id: box.id, name: box.name || box.chip, src });
  }
  return choices;
}

async function afterTag(
  tag: Extract<TagResult, { ok: true }>,
  image: string,
  deps: BuyReadDeps,
): Promise<BuyRead> {
  const split = needsSplit(tag) || looksUnslotted(tag);
  if (!split) return readyOf(tag, image);
  let scan: ClassifyScanResult;
  try {
    scan = await deps.classify(image);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (isGateMessage(msg)) return { status: "message", message: msg };
    if (namedOne(tag) && !looksUnslotted(tag)) return readyOf(tag, image);
    return { status: "message", message: CROP_AGAIN };
  }
  if (!scan.ok) {
    if (isGateMessage(scan.error)) return { status: "message", message: scan.error };
    if (namedOne(tag) && !looksUnslotted(tag)) return readyOf(tag, image);
    return { status: "message", message: CROP_AGAIN };
  }
  switch (scan.kind) {
    case "skip":
      return { status: "message", message: NOT_CLOTHES };
    case "garment":
    case "worn":
      break;
    default: {
      const neverKind: never = scan.kind;
      return neverKind;
    }
  }
  const boxes = (scan.boxes ?? []).filter((b) => b.box);
  if (boxes.length >= 2) {
    const choices = await choicesOf(image, boxes, deps);
    if (choices.length >= 2) return { status: "pick", imageSrc: image, choices };
  }
  if (namedOne(tag) && !looksUnslotted(tag)) return readyOf(tag, image);
  if (looksUnslotted(tag) && scan.kind === "garment" && namedOne(tag)) return readyOf(tag, image);
  return { status: "message", message: CROP_AGAIN };
}

export async function readBuyPhoto(input: Blob, deps: BuyReadDeps = defaultDeps()): Promise<BuyRead> {
  const file = asFile(input);
  if (!isImageFile(file)) return { status: "message", message: NOT_CLOTHES };
  let shrunk: IngestShrink;
  try {
    shrunk = await deps.shrink(file, BUY_SHRINK_EDGE);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === HEIC_ERROR || /Couldn't read that photo/i.test(msg)) {
      return { status: "message", message: HEIC_ERROR };
    }
    return { status: "message", message: HEIC_ERROR };
  }
  const image = shrunk.dataUrl;
  const first = await tagOnce(image, deps, CAMERA_TAG_MS);
  switch (first.kind) {
    case "gate":
      return { status: "message", message: first.message };
    case "ok":
      return afterTag(first.tag, image, deps);
    case "miss":
      break;
    default: {
      const neverTry: never = first;
      return neverTry;
    }
  }
  const second = await tagOnce(image, deps, NAMING_RETRY_MS);
  switch (second.kind) {
    case "gate":
      return { status: "message", message: second.message };
    case "ok":
      return afterTag(second.tag, image, deps);
    case "miss":
      return { status: "manual", imageSrc: image };
    default: {
      const neverTry: never = second;
      return neverTry;
    }
  }
}

export async function readBuyCrop(imageSrc: string, deps: BuyReadDeps = defaultDeps()): Promise<BuyRead> {
  const once = await tagOnce(imageSrc, deps, CAMERA_TAG_MS);
  switch (once.kind) {
    case "gate":
      return { status: "message", message: once.message };
    case "ok":
      return readyOf(once.tag, imageSrc);
    case "miss":
      return { status: "manual", imageSrc };
    default: {
      const neverTry: never = once;
      return neverTry;
    }
  }
}
