import { printGarment, tagGarment, type TagResult } from "./ai.ts";
import { cutPatchFromRead, parseCues } from "./cut-read.ts";
import { fitFromTag, parseFit } from "./fit-tag.ts";
import { applyAiTag } from "./manual-fields.ts";
import { CAMERA_TAG_MS, decideCameraTag, type CameraPatch, type CameraTag, type CameraTagDecision } from "./camera-tag.ts";
import { getAccount } from "./cloud/account.ts";
import { getSupabase } from "./cloud/client.ts";
import { garmentV2Fields, garmentWriter, mirrorGarmentFields } from "./data/mirror.ts";
import { dataUrlToBlob, imageKey, notifyImage, putImage } from "./images.ts";
import { cleanUpWanted, noteCleanUp, runCleanUp, type CleanUpRun } from "./clean-up.ts";
import { DISPLAY_JPEG_QUALITY, DISPLAY_WEBP_QUALITY } from "./uniform-frame.ts";
import { NEW_PIECE_NAME, withTimeout } from "./ingest.ts";
import { isFakeName } from "./rack.ts";
import { judgeHeldPlate } from "./packshot-search.ts";
import { guardedPlatePatch } from "./plate-pass.ts";
import { holderCheckerText, looksLikeFace } from "./scan.ts";
import type { Category, Garment } from "./types.ts";
import { singleGarmentNoun } from "./single-garment.ts";
import { useCloset } from "./store.ts";
import { wardrobeField } from "./wardrobe-mode.ts";
import { guessTuck } from "./tuck.ts";

let chain: Promise<void> = Promise.resolve();

async function toLocalDataUrl(src: string): Promise<string> {
  if (src.startsWith("data:")) return src;
  const blob = await (await fetch(src)).blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("print"));
    r.readAsDataURL(blob);
  });
}

/** 1024×1280 studio frame, opaque on #F4EFE6. WebP 0.9, JPEG 0.92 if WebP is missing. */
export async function encodeStudioRender(src: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("resize"));
    el.src = src;
  });
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1280;
  const ctx = c.getContext("2d");
  if (!ctx) return src;
  ctx.fillStyle = "#F4EFE6";
  ctx.fillRect(0, 0, 1024, 1280);
  const scale = Math.min(1024 / Math.max(img.naturalWidth, 1), 1280 / Math.max(img.naturalHeight, 1));
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  ctx.drawImage(img, (1024 - dw) / 2, (1280 - dh) / 2, dw, dh);
  try {
    const webp = c.toDataURL("image/webp", DISPLAY_WEBP_QUALITY);
    if (webp.startsWith("data:image/webp")) return webp;
  } catch {
    /* jpeg fallback */
  }
  return c.toDataURL("image/jpeg", DISPLAY_JPEG_QUALITY);
}

async function shrinkJpeg(src: string, max: number, q = 0.85): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("resize"));
    el.src = src;
  });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}

/**
 * Imagine one at a time, after the garment is already in the closet.
 * 12s timeout keeps the matte.
 */
let tagChain: Promise<void> = Promise.resolve();

async function shrinkForAi(src: string): Promise<string> {
  try {
    return await shrinkJpeg(src, 768, 0.82);
  } catch {
    return src;
  }
}

/** A single classifyScan box: name and category only. No invented subtype. */
export type TagHint = { name: string; category: Category };

export function singleBoxHint(
  scan: {
    ok: boolean;
    kind?: string;
    boxes?: { name: string; category: Category; box: { x: number; y: number; w: number; h: number } | null }[];
  } | null,
): TagHint | null {
  if (!scan?.ok || scan.kind !== "garment" || !scan.boxes) return null;
  const boxes = scan.boxes.filter((b) => b.name && !looksLikeFace(b.name, b.category, b.box));
  if (boxes.length !== 1) return null;
  const name = boxes[0]!.name.trim().slice(0, 48);
  if (!name || isFakeName(name)) return null;
  return { name, category: boxes[0]!.category };
}

type TagFn = (image: string) => Promise<CameraTag>;

function chosenPatch(decision: CameraTagDecision): CameraPatch | null {
  if (decision.action === "update") return decision.patch;
  if (decision.action === "worn" && decision.fallback) return decision.fallback;
  return null;
}

async function readTag(tag: TagFn, image: string, ms: number): Promise<CameraTag> {
  try {
    return await withTimeout(tag(image), ms);
  } catch {
    return null;
  }
}

function tagExtras(id: string, tag: CameraTag, patch: CameraPatch): Partial<Garment> {
  if (!tag || tag.ok !== true) return {};
  const row = useCloset.getState().garments.find((item) => item.id === id);
  const fit = "fit" in tag && tag.fit !== undefined ? fitFromTag(row, parseFit(tag.fit)) : {};
  if (!("formality" in tag)) return fit;
  const full = tag as Extract<TagResult, { ok: true }>;
  return {
    ...fit,
    formality: full.formality,
    warmth: full.warmth,
    tuck: full.tuck ?? guessTuck({ name: patch.name, subtype: patch.subtype, notes: "" }),
  };
}

type RowStamp = {
  name: string;
  category: string;
  subtype: string;
  colors: string;
  material: string;
};

function stampOf(g: { name: string; category: string; subtype?: string; colors?: string[]; material?: string }): RowStamp {
  return {
    name: g.name,
    category: g.category,
    subtype: g.subtype ?? "",
    colors: (g.colors ?? []).join("\u0000"),
    material: g.material ?? "",
  };
}

function rowEdited(id: string, snap: RowStamp): boolean {
  const g = useCloset.getState().garments.find((item) => item.id === id);
  if (!g) return true;
  const now = stampOf(g);
  return (
    now.name !== snap.name ||
    now.category !== snap.category ||
    now.subtype !== snap.subtype ||
    now.colors !== snap.colors ||
    now.material !== snap.material
  );
}

function applyTag(id: string, patch: CameraPatch, tag: CameraTag, mirror?: () => void) {
  const row = useCloset.getState().garments.find((item) => item.id === id);
  const raw = {
    name: patch.name,
    category: patch.category,
    subtype: patch.subtype,
    colors: patch.colors,
    material: patch.material,
    needsCategory: false as const,
    ...(patch.brand ? { brand: patch.brand } : {}),
    ...tagExtras(id, tag, patch),
  };
  const tagged = tag && tag.ok === true ? tag : null;
  const cut = cutPatchFromRead(row, tagged ?? {}, patch.category);
  const cues = tagged ? parseCues(tagged.cues) : [];
  const withCut = { ...raw, ...cut, ...(cues.length ? { cues } : {}) };
  const next = row ? applyAiTag(row, withCut) : withCut;
  useCloset.getState().updateGarment(id, next);
  if (mirror) {
    mirror();
    return;
  }
  const saved = useCloset.getState().garments.find((item) => item.id === id);
  void mirrorGarmentFields(
    garmentWriter(getSupabase()),
    getAccount().user?.id ?? null,
    garmentV2Fields({
      id,
      name: saved?.name ?? patch.name,
      category: saved?.category ?? patch.category,
      subtype: saved?.subtype ?? patch.subtype,
      colors: saved?.colors ?? patch.colors,
      material: saved?.material ?? patch.material,
      brand: saved?.brand ?? patch.brand,
    }),
  ).catch(() => false);
}

function applyHint(id: string, hint: TagHint | null | undefined) {
  if (!hint) return;
  const g = useCloset.getState().garments.find((item) => item.id === id);
  if (!g || g.name !== NEW_PIECE_NAME || g.category !== "other") return;
  useCloset.getState().updateGarment(id, { name: hint.name, category: hint.category });
}

function markUnnamed(id: string): boolean {
  const g = useCloset.getState().garments.find((item) => item.id === id);
  if (!g || g.name !== NEW_PIECE_NAME) return false;
  useCloset.getState().updateGarment(id, { needsCategory: true });
  return true;
}

/**
 * Tag after the garment is already in the closet. One retry on a timeout or a failure.
 * A worn decision that carries a fallback (a jacket, a pair of shoes) is applied.
 * Both failures leave "New piece" and the needs-category flag. Tests inject `tag`.
 * The edit snapshot is taken when the job is queued, so an edit made while it waits behind other tags is kept.
 */
export function enqueueTag(
  id: string,
  cover: string,
  opts?: {
    tag?: TagFn;
    hint?: TagHint | null;
    timeoutMs?: number;
    mirror?: () => void;
    onNamed?: (patch: { name: string; category: Category }) => void;
    onAsk?: () => void;
  },
): Promise<void> {
  const queued = useCloset.getState().garments.find((g) => g.id === id);
  const snap0 = queued ? stampOf(queued) : null;
  const run = tagChain.then(async () => {
    const started = useCloset.getState().garments.find((g) => g.id === id);
    if (!started) return;
    let snap = snap0 ?? stampOf(started);
    if (rowEdited(id, snap)) return;
    const tagFn = opts?.tag ?? ((image: string) => tagGarment({ data: { image, ...wardrobeField() } }));
    const ms = opts?.timeoutMs ?? CAMERA_TAG_MS;
    try {
      const image = await shrinkForAi(cover);
      let reply = await readTag(tagFn, image, ms);
      let patch = chosenPatch(decideCameraTag(reply));
      if (!patch) {
        if (!rowEdited(id, snap)) {
          const before = useCloset.getState().garments.find((g) => g.id === id);
          applyHint(id, opts?.hint);
          const hinted = useCloset.getState().garments.find((g) => g.id === id);
          if (hinted && before && hinted.name !== before.name) {
            opts?.onNamed?.({ name: hinted.name, category: hinted.category });
          }
          if (hinted) snap = stampOf(hinted);
        }
        if (!useCloset.getState().garments.some((g) => g.id === id)) return;
        reply = await readTag(tagFn, image, ms);
        patch = chosenPatch(decideCameraTag(reply));
        if (!patch) {
          if (!rowEdited(id, snap) && markUnnamed(id)) opts?.onAsk?.();
          return;
        }
      }
      if (rowEdited(id, snap)) return;
      applyTag(id, patch, reply, opts?.mirror);
      const saved = useCloset.getState().garments.find((item) => item.id === id);
      opts?.onNamed?.({
        name: saved?.name ?? patch.name,
        category: saved?.category ?? patch.category,
      });
    } catch {
      if (!rowEdited(id, snap) && markUnnamed(id)) opts?.onAsk?.();
    }
  });
  tagChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * One opt-in clean-up. Saves the render at :r only after judgeHeldPlate and the
 * single-garment check both pass. Does not write :o or :c, and does not change coverChoice.
 */
export async function startCleanUp(id: string, original: string): Promise<CleanUpRun> {
  const started = useCloset.getState().garments.find((item) => item.id === id);
  if (!started || !original) return { printCalls: 0, offered: false, writtenKey: null };
  try {
    const shrunk = await shrinkJpeg(original, 1024);
    const run = await runCleanUp({
      id,
      original: shrunk,
      print: async (image) => {
        try {
          const res = await printGarment({ data: { image, cleanup: true } });
          if (!res.ok) return { ok: false, error: res.error };
          return { ok: true, image: res.image };
        } catch {
          return { ok: false, error: "print" };
        }
      },
      judge: async (plate) => {
        try {
          const image = await shrinkJpeg(plate, 768);
          const verdict = await withTimeout(
            judgeHeldPlate({ data: { image } }).catch(() => null),
            4000,
          );
          return holderCheckerText(verdict);
        } catch {
          return "";
        }
      },
      guard: async (plate) => {
        const patch = await guardedPlatePatch({
          id,
          photoSrc: started.imageSrc,
          written: { reprint: false, cutoutSrc: plate },
          plateKey: imageKey(id, "r"),
          noun: singleGarmentNoun(started),
        });
        return patch.matteQuality === "clean";
      },
      saveRender: async (key, dataUrl) => {
        const framed = await encodeStudioRender(await toLocalDataUrl(dataUrl));
        await putImage(key, dataUrlToBlob(framed));
        notifyImage(key);
      },
    });
    if (useCloset.getState().garments.some((item) => item.id === id)) noteCleanUp(id, run.offered);
    return run;
  } catch {
    return { printCalls: 0, offered: false, writtenKey: null };
  }
}

/** Serial with other clean-ups. The cover is unchanged until Use this. */
export function queueCleanUp(id: string, original: string): Promise<CleanUpRun> {
  const run = chain.then(() => startCleanUp(id, original));
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Opt-in only. Returns immediately unless the Add toggle is on, so a caller that
 * forgets the check cannot start a paid clean-up. Never replaces the cut-out.
 * `run` defaults to the real queue; tests pass a stand-in so no edit is made.
 */
export function enqueuePrint(
  id: string,
  original: string,
  run: (id: string, original: string) => Promise<CleanUpRun> = queueCleanUp,
): void {
  if (!cleanUpWanted()) return;
  void run(id, original);
}
