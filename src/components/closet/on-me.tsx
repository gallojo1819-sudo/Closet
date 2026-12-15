import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { BodyPortal } from "@/components/closet/body-portal";
import { openRefPhotoDialog } from "@/components/shell/top-bar";
import { onMePreview, tryOnPass } from "@/lib/ai";
import {
  blobToDataUrl,
  dataUrlToBlob,
  deleteImage,
  getImage,
  jpegDataUrl,
  putImage,
  scaleForTryOn,
} from "@/lib/images";
import { useCloset } from "@/lib/store";
import type { Garment, Occasion } from "@/lib/types";
import { cutoutsForOnYou, kitBand } from "@/lib/look";
import { noteGarmentCoverBytes } from "@/lib/plate-pass";
import { coverLoadError, loadPlateCovers, liveCoverLoader } from "@/lib/cloud/cover";
import { livePool } from "@/lib/rack";
import { slotOf } from "@/lib/style";
import { emptyTaste, tuckHabitIds } from "@/lib/taste";
import { tryOnCacheExtra } from "@/lib/try-on-cache";
import { tuckDressingLines } from "@/lib/tuck";
import {
  applyTryOnPasses,
  tryOnCategory,
  PREVIEW_SOURCE,
  TRYON_FAILED_AGAIN,
  TRYON_PRIVACY_NOTE,
  TRYON_SOURCE,
  tryOnResultNote,
  type DressSource,
  refuseUnguardedTryOn,
  tryOnFollowup,
  tryOnPartialCountKey,
  tryOnPartialKey,
  tryOnPassOrder,
  tryOnStorageKey,
  TryOnPartial,
  type TryOnSlot,
} from "@/lib/try-on";

function tryOnSlotOf(g: Garment): TryOnSlot | null {
  const band = kitBand(g);
  switch (band) {
    case "bottom":
      return "bottom";
    case "top":
      return "top";
    case "jacket":
      return "outer";
    case "shoe":
      return "shoe";
    case null:
      return null;
    default: {
      const neverBand: never = band;
      return neverBand;
    }
  }
}

/** Dress these cutouts. Never writes a garment photo or the reference photo. */
export async function dressLook(
  pieces: Garment[],
  occasion?: Occasion,
  opts?: { signal?: AbortSignal; resume?: { image: string; done: number } },
): Promise<{ image: string; source: typeof TRYON_SOURCE | typeof PREVIEW_SOURCE }> {
  const refPhoto = useCloset.getState().refPhoto;
  if (!refPhoto) {
    openRefPhotoDialog();
    throw new Error("No reference photo yet. Tap Fit · 5′8 reg up top to add one.");
  }
  const blob = await getImage(refPhoto);
  if (!blob) {
    openRefPhotoDialog();
    throw new Error("Reference photo is missing — set it again.");
  }
  const refImage = await jpegDataUrl(blob, 768, 0.8);
  const allowed = new Set(livePool(useCloset.getState().garments).map((g) => g.id));
  const wornPieces = pieces.filter((g) => allowed.has(g.id));
  await Promise.all(wornPieces.map((piece) => noteGarmentCoverBytes(piece)));
  const plan = cutoutsForOnYou(wornPieces);
  if (plan.blocked) throw new Error(`${plan.blocked} has no clean cover.`);
  const worn = plan.layers;
  if (worn.length < 3) {
    throw new Error("Incomplete look — keeping the kit.");
  }
  const loaded = await loadPlateCovers(worn, liveCoverLoader());
  if (!loaded.ok) {
    throw new Error(coverLoadError(loaded.name));
  }
  const layers: { name: string; category: string; url: string }[] = [];
  for (let i = 0; i < worn.length; i++) {
    const g = worn[i]!;
    const url = await jpegDataUrl(loaded.blobs[i]!, 512, 0.8);
    layers.push({ name: g.name, category: g.category, url });
  }
  const cutouts = layers.map((l) => l.url);
  const list = layers
    .map((l, i) => `image ${i + 2} = ${l.name} (${l.category})`)
    .join(". ");
  const only = layers.map((l) => l.name).join(", ");
  const tuck = tuckDressingLines(worn, occasion, tuckHabitIds(useCloset.getState().taste ?? emptyTaste()));
  const gurkha = worn.some((g) =>
    /gurkha/.test(`${g.subtype} ${g.notes} ${g.name}`.toLowerCase()),
  );
  const gurkhaLine = gurkha
    ? "NO drawstring ties at the hem. Gurkha waist. Trousers break on the shoe."
    : "";
  const grokPayload = {
    refImage,
    cutouts,
    pieces: `${list}. ONLY these garments: ${only}. Nothing else.`,
    tuck: `${tuck} ${gurkhaLine}`.trim(),
  };
  const person = await scaleForTryOn(blob, "person");
  const candidates: { g: Garment; slot: TryOnSlot; index: number }[] = [];
  for (let i = 0; i < worn.length; i++) {
    const g = worn[i]!;
    const slot = tryOnSlotOf(g);
    if (!slot) continue;
    candidates.push({ g, slot, index: i });
  }
  const passes: { id: string; image: Awaited<ReturnType<typeof scaleForTryOn>>; category: ReturnType<typeof tryOnCategory> }[] = [];
  for (const item of tryOnPassOrder(candidates)) {
    if (item.slot === "shoe") continue;
    const image = await scaleForTryOn(loaded.blobs[item.index]!, "garment");
    passes.push({ id: item.g.id, image, category: tryOnCategory(item.slot, item.g.category) });
  }
  const resume = opts?.resume;
  const resumed = Boolean(resume && resume.done > 0);
  const remaining = resumed ? passes.slice(resume!.done) : passes;
  const startPerson = resumed
    ? { dataUrl: resume!.image, width: person.width, height: person.height }
    : person;
  const ownedCtrl = opts?.signal ? null : new AbortController();
  const signal = opts?.signal ?? ownedCtrl!.signal;
  const ownedTimer = ownedCtrl ? setTimeout(() => ownedCtrl.abort(), ON_ME_TRYON_CLIENT_MS) : undefined;
  try {
    const tried = await applyTryOnPasses({
      person: startPerson,
      passes: remaining,
      signal,
      alreadySucceeded: resumed ? resume!.done : 0,
      trustPerson: resumed,
      pass: async (input) => {
        try {
          return await tryOnPass({ data: input });
        } catch {
          return { ok: false as const, fallback: true, error: "Try-on failed." };
        }
      },
    });
    const follow = tryOnFollowup(tried);
    let image: string;
    let fromTryOn = false;
    if (follow === "keep" && tried.image) {
      image = tried.image;
      fromTryOn = true;
    } else if (follow === "stop") {
      const partial =
        tried.succeeded > 0 && tried.image ? { image: tried.image, done: tried.succeeded } : null;
      throw new TryOnPartial(tried.aborted ? "timeout" : TRYON_FAILED_AGAIN, partial);
    } else if (signal.aborted) {
      throw new TryOnPartial("timeout", null);
    } else {
      const res = await withTimeout(onMePreview({ data: grokPayload }), ON_ME_CLIENT_MS);
      if (!res.ok) throw new Error(res.error);
      image = res.image;
    }
    const reason = refuseUnguardedTryOn({
      legsOnly: await isLegsOnlyBody(image),
      extras: await inventedExtras(image, worn, { fromTryOn }),
    });
    if (reason) throw new Error(reason);
    return { image, source: fromTryOn ? TRYON_SOURCE : PREVIEW_SOURCE };
  } finally {
    if (ownedTimer) clearTimeout(ownedTimer);
  }
}

/** True when the top of the plate is empty paper — a feet crop, not Joe. */
export async function isLegsOnlyBody(dataUrl: string): Promise<boolean> {
  if (typeof document === "undefined") return false;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image"));
      el.src = dataUrl;
    });
    const w = 48;
    const h = 60;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, Math.max(1, Math.round(h * 0.2))).data;
    let person = 0;
    const n = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const paper = Math.abs(r - 244) < 28 && Math.abs(g - 239) < 28 && Math.abs(b - 230) < 28;
      const white = r > 232 && g > 232 && b > 228;
      if (!paper && !white) person += 1;
    }
    return n > 0 && person / n < 0.03;
  } catch {
    return false;
  }
}

/**
 * Extra white footwear (or similar) that was not in the sent plates.
 * A dedicated try-on leaves the shoes from the photo, so that strip is not an invented piece.
 */
export async function inventedExtras(
  dataUrl: string,
  worn: Garment[],
  opts?: { fromTryOn?: boolean },
): Promise<boolean> {
  if (opts?.fromTryOn) return false;
  if (typeof document === "undefined") return false;
  const sentWhiteShoe = worn.some((g) => {
    const shoe = slotOf(g) === "footwear";
    const blob = `${g.name} ${g.subtype} ${g.colors.join(" ")}`.toLowerCase();
    return shoe && /white|cream|ivory/.test(blob);
  });
  if (sentWhiteShoe) return false;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image"));
      el.src = dataUrl;
    });
    const w = 48;
    const h = 60;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, w, h);
    const y0 = Math.round(h * 0.78);
    const data = ctx.getImageData(0, y0, w, h - y0).data;
    let white = 0;
    const n = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const paper = Math.abs(r - 244) < 28 && Math.abs(g - 239) < 28 && Math.abs(b - 230) < 28;
      if (paper) continue;
      if (r > 220 && g > 220 && b > 210) white += 1;
    }
    return n > 0 && white / n > 0.22;
  } catch {
    return false;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      },
    );
  });
}

const inflight = new Map<string, Promise<{ image: string; source: DressSource }>>();
let dressQueue: Promise<unknown> = Promise.resolve();

/** The preview fallback (one edit) gives up after this and shows ON_ME_SLOW. */
export const ON_ME_CLIENT_MS = 65_000;
/** The dedicated chain: several passes, cancelled so a later pass does not start. */
export const ON_ME_TRYON_CLIENT_MS = 150_000;

async function readPartial(token: string): Promise<{ image: string; done: number } | null> {
  const imageBlob = await getImage(tryOnPartialKey(token));
  const doneBlob = await getImage(tryOnPartialCountKey(token));
  if (!imageBlob || !doneBlob) return null;
  const done = Number(await doneBlob.text());
  if (!Number.isInteger(done) || done < 1) return null;
  return { image: await blobToDataUrl(imageBlob), done };
}

async function writePartial(token: string, image: string, done: number): Promise<void> {
  await putImage(tryOnPartialKey(token), dataUrlToBlob(image));
  await putImage(tryOnPartialCountKey(token), new Blob([String(done)], { type: "text/plain" }));
}

async function clearPartial(token: string): Promise<void> {
  await deleteImage(tryOnPartialKey(token)).catch(() => {});
  await deleteImage(tryOnPartialCountKey(token)).catch(() => {});
}

/**
 * Cache-first On you. The stored blob is keyed by the reference photo, the garment
 * ids, the cover hashes, and the dedicated try-on. A preview fallback is not stored.
 * Try again skips a finished render and a stored partial, and starts at the first pass.
 * A timeout resume keeps finished passes. Nothing here is a garment photo or the reference photo.
 */
export async function ensureLookOnMe(
  lookId: string,
  pieces: Garment[],
  ms = ON_ME_TRYON_CLIENT_MS,
  occasion?: Occasion,
  opts?: { fresh?: boolean },
): Promise<{ image: string; source: DressSource }> {
  void lookId;
  const refPhoto = useCloset.getState().refPhoto;
  const extra = refPhoto ? await tryOnCacheExtra(refPhoto, pieces) : "noref";
  const writeKey = tryOnStorageKey(extra);
  if (!opts?.fresh) {
    const exact = await getImage(writeKey);
    if (exact) return { image: await blobToDataUrl(exact), source: TRYON_SOURCE };
  }
  const pending = inflight.get(writeKey);
  if (pending && !opts?.fresh) return pending;
  const job = (async () => {
    let resume: { image: string; done: number } | undefined;
    if (opts?.fresh) {
      await clearPartial(extra);
    } else {
      resume = (await readPartial(extra)) ?? undefined;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const dressed = await dressLook(pieces, occasion, { signal: ctrl.signal, resume: resume ?? undefined });
      if (dressed.source === TRYON_SOURCE) {
        await putImage(writeKey, dataUrlToBlob(dressed.image));
        await clearPartial(extra);
      }
      return dressed;
    } catch (e) {
      if (e instanceof TryOnPartial && e.partialImage && e.done > 0) {
        await writePartial(extra, e.partialImage, e.done);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => {
    if (inflight.get(writeKey) === job) inflight.delete(writeKey);
  });
  inflight.set(writeKey, job);
  return job;
}

/** Visible Lookbook cards. Concurrency 1. Kit stays until the blob lands. */
export function queueLookOnMe(
  lookId: string,
  pieces: Garment[],
  ms = ON_ME_TRYON_CLIENT_MS,
  occasion?: Occasion,
): Promise<string | null> {
  if (!useCloset.getState().refPhoto) return Promise.resolve(null);
  const job = dressQueue.then(() =>
    ensureLookOnMe(lookId, pieces, ms, occasion)
      .then((dressed) => dressed.image)
      .catch(() => null),
  );
  dressQueue = job.then(() => undefined);
  return job;
}

/** Shown on the busy button. The hint sits under it, so the button stays one line. */
export const ON_ME_BUSY_SHORT = "Dressing you…";
export const ON_ME_BUSY_HINT = "This can take up to a minute";
/** Shown while an On me edit runs: a five-image edit can take most of a minute. */
export const ON_ME_BUSY = "Dressing you… this can take up to a minute";
/** The client cap ("timeout"), a gateway timeout, and the server's xAI abort read the same. */
export const ON_ME_SLOW = "The image service was slow — tap to try again.";

export function onMeErrorText(msg: string): string {
  const slow =
    msg === "timeout" ||
    msg === "xAI request timed out" ||
    msg.includes("FUNCTION_INVOCATION_TIMEOUT") ||
    msg.includes(" 504") ||
    msg.includes("504 ");
  return slow ? ON_ME_SLOW : msg;
}

const NO_REF = "No reference photo yet. Tap Fit · 5′8 reg up top to add one.";

function useOnMe(pieces: Garment[], occasion?: Occasion) {
  const refPhoto = useCloset((s) => s.refPhoto);
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [source, setSource] = useState<DressSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (refPhoto) return;
    setImage(null);
    setSource(null);
  }, [refPhoto]);

  const run = async (fresh = false) => {
    if (!refPhoto || !pieces.length) return;
    setBusy(true);
    setError(null);
    try {
      const plan = cutoutsForOnYou(pieces);
      const dressed = await ensureLookOnMe("onme", pieces, ON_ME_TRYON_CLIENT_MS, occasion, { fresh });
      if (useCloset.getState().refPhoto !== refPhoto) return;
      setImage(dressed.image);
      setSource(dressed.source);
      if (plan.skipped) setError(`${plan.skipped} has no clean cover.`);
    } catch (e) {
      setError(e instanceof Error ? onMeErrorText(e.message) : "Preview failed.");
    } finally {
      setBusy(false);
    }
  };

  return {
    refPhoto,
    busy,
    image,
    source,
    error,
    run,
    clear: () => setImage(null),
  };
}

/**
 * On-demand "On me" preview for one look: Joe's reference photo + these exact
 * pieces. Never pre-generated, never written over a garment's cutout.
 */
export function OnMeButton({ pieces }: { pieces: Garment[] }) {
  const preview = useOnMe(pieces);
  return (
    <>
      <button
        type="button"
        disabled={preview.busy || !pieces.length}
        title={preview.refPhoto ? undefined : NO_REF}
        onClick={() => (preview.refPhoto ? void preview.run() : openRefPhotoDialog())}
        className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40 inline-flex items-center gap-2"
      >
        {preview.busy && <Loader2 className="size-3 animate-spin" />}
        On me
      </button>
      <p className="micro text-ink-soft">{TRYON_PRIVACY_NOTE}</p>
      {preview.error && <p className="micro text-accent">{preview.error}</p>}
      {preview.image && (
        <BodyPortal>
        <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center">
          <button
            type="button"
            className="absolute inset-0 bg-ink/40"
            aria-label="Close"
            onClick={preview.clear}
          />
          <figure className="relative z-10 w-full max-w-md bg-paper border border-hairline">
            <img src={preview.image} alt="Preview on you" className="w-full" />
            <figcaption className="micro px-3 py-2 text-ink-soft border-t border-hairline">
              {tryOnResultNote(preview.source)}
            </figcaption>
            <div className="flex gap-2 px-3 pb-3">
              <button
                type="button"
                data-try-on-again
                disabled={preview.busy}
                onClick={() => void preview.run(true)}
                className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40"
              >
                Try again
              </button>
            </div>
          </figure>
        </div>
        </BodyPortal>
      )}
    </>
  );
}

/** Today's "On me" toggle view: the preview lives in the layout, not a modal. */
export function OnMePanel({
  pieces,
  occasion,
}: {
  pieces: Garment[];
  occasion?: Occasion;
}) {
  const preview = useOnMe(pieces, occasion);
  const hydrated = useCloset((s) => s.hydrated);

  useEffect(() => {
    if (!hydrated || preview.refPhoto) return;
    openRefPhotoDialog();
  }, [hydrated, preview.refPhoto]);

  return (
    <div className="border border-hairline bg-paper-deep aspect-[4/5] flex flex-col">
      {preview.image ? (
        <img
          src={preview.image}
          alt="Preview on you"
          className="h-full w-full object-contain"
        />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
          <p className="text-sm text-ink-soft max-w-xs">
            {preview.error ??
              (preview.refPhoto
                ? "One editorial frame of you in this exact look. Generated on demand — never saved over your photos."
                : NO_REF)}
          </p>
          <div className="flex w-full flex-col items-center gap-2">
            <button
              type="button"
              disabled={preview.busy || (Boolean(preview.refPhoto) && !pieces.length)}
              onClick={() =>
                preview.refPhoto ? void preview.run() : openRefPhotoDialog()
              }
              className="micro whitespace-nowrap border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40 inline-flex items-center gap-2"
            >
              {preview.busy && <Loader2 className="size-3 animate-spin" />}
              {preview.busy
                ? ON_ME_BUSY_SHORT
                : preview.refPhoto
                  ? "Generate preview"
                  : "Set reference photo"}
            </button>
            {preview.busy && <p className="micro text-ink-soft">{ON_ME_BUSY_HINT}</p>}
            <p className="micro text-ink-soft">{TRYON_PRIVACY_NOTE}</p>
          </div>
        </div>
      )}
      <p className="micro px-3 py-2 text-ink-soft border-t border-hairline">
        {preview.image ? tryOnResultNote(preview.source) : "Preview — the paper tiles are the garment."}
      </p>
      {preview.image && (
        <div className="flex gap-2 px-3 pb-3">
          <button
            type="button"
            data-try-on-again
            disabled={preview.busy}
            onClick={() => void preview.run(true)}
            className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40 inline-flex items-center gap-2"
          >
            {preview.busy && <Loader2 className="size-3 animate-spin" />}
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
