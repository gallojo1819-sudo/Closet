import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { BodyPortal } from "@/components/closet/body-portal";
import { openRefPhotoDialog } from "@/components/shell/top-bar";
import { onMePreview } from "@/lib/ai";
import { liveCoverLoader } from "@/lib/cloud/cover";
import {
  blobToDataUrl,
  dataUrlToBlob,
  getImage,
  lookOnMeKey,
  putImage,
} from "@/lib/images";
import { kitBand, cutoutsForOnYou } from "@/lib/look";
import { noteGarmentCoverBytes } from "@/lib/plate-pass";
import { missingRefPhotoMessage } from "@/lib/ref-photo-label";
import { livePool } from "@/lib/rack";
import { useCloset } from "@/lib/store";
import { slotOf } from "@/lib/style";
import { emptyTaste, tuckHabitIds } from "@/lib/taste";
import { blobToDataUrl as passThroughPerson, canvasEncode, measureBlob } from "@/lib/tryon/encode";
import { tryOnGuardFailure, inventedWhiteFromPixels, legsOnlyFromPixels, histogramsDrift } from "@/lib/tryon/guards";
import type { TryOnSlot } from "@/lib/tryon/model";
import { readTryOnProfile } from "@/lib/tryon/prompt";
import { buildTryOnRequest } from "@/lib/tryon/request";
import { loadCleanestTryOnBlob } from "@/lib/tryon/sources";
import { tuckDressingLines } from "@/lib/tuck";
import type { Garment, Occasion } from "@/lib/types";

function tryOnSlot(g: Garment): TryOnSlot | null {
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

/** Dress the try-on photo in these pieces. Never writes a garment cover. */
export async function dressLook(
  pieces: Garment[],
  occasion?: Occasion,
): Promise<string> {
  const state = useCloset.getState();
  const refPhoto = state.refPhoto;
  if (!refPhoto) {
    openRefPhotoDialog();
    throw new Error(missingRefPhotoMessage());
  }
  const blob = await getImage(refPhoto);
  if (!blob) {
    openRefPhotoDialog();
    throw new Error("Reference photo is missing — set it again.");
  }
  const allowed = new Set(livePool(state.garments).map((g) => g.id));
  const wornPieces = pieces.filter((g) => allowed.has(g.id));
  await Promise.all(wornPieces.map((piece) => noteGarmentCoverBytes(piece)));
  const plan = cutoutsForOnYou(wornPieces);
  if (plan.blocked) throw new Error(`${plan.blocked} has no clean cover.`);
  const worn = plan.layers;
  if (worn.length < 3) {
    throw new Error("Incomplete look — keeping the kit.");
  }
  const loader = liveCoverLoader();
  const rows: {
    name: string;
    category: string;
    slot: TryOnSlot;
    blob: Blob;
    source: "render" | "cutout" | "original";
    width: number;
    height: number;
  }[] = [];
  for (const g of worn) {
    const slot = tryOnSlot(g);
    if (!slot || slot === "shoe") continue;
    const loaded = await loadCleanestTryOnBlob(g, loader, getImage);
    if (!loaded) throw new Error(`${g.name} has no photo to try on.`);
    const size = await measureBlob(loaded.blob);
    rows.push({
      name: g.name,
      category: g.category,
      slot,
      blob: loaded.blob,
      source: loaded.source,
      width: size.width,
      height: size.height,
    });
  }
  const person = await measureBlob(blob);
  const tuck = tuckDressingLines(worn, occasion, tuckHabitIds(useCloset.getState().taste ?? emptyTaste()));
  const gurkha = worn.some((g) =>
    /gurkha/.test(`${g.subtype} ${g.notes} ${g.name}`.toLowerCase()),
  );
  const gurkhaLine = gurkha
    ? "NO drawstring ties at the hem. Gurkha waist. Trousers break on the shoe."
    : "";
  const built = await buildTryOnRequest({
    person: { blob, width: person.width, height: person.height },
    garments: rows,
    tuck: `${tuck} ${gurkhaLine}`.trim(),
    profile: readTryOnProfile(state),
    encode: canvasEncode,
    personDataUrl: passThroughPerson,
  });
  const res = await onMePreview({
    data: {
      refImage: built.refImage,
      garments: built.garments.map((g) => ({
        name: g.name,
        category: g.category,
        slot: g.slot,
        image: g.image,
      })),
      tuck: built.tuck,
      profile: built.profile,
    },
  });
  if (!res.ok) throw new Error(res.error);
  const guard = tryOnGuardFailure({
    legs: await isLegsOnlyBody(res.image),
    extras: await inventedExtras(res.image, worn),
    face: await faceDrifted(built.refImage, res.image),
  });
  if (guard) throw new Error(guard);
  return res.image;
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
    return legsOnlyFromPixels(data);
  } catch {
    return false;
  }
}

/** Extra white footwear (or similar) that was not in the sent plates. */
export async function inventedExtras(dataUrl: string, worn: Garment[]): Promise<boolean> {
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
    return inventedWhiteFromPixels(data);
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

const inflight = new Map<string, Promise<string>>();
let dressQueue: Promise<unknown> = Promise.resolve();

/** Every On you entry point gives up after this and shows ON_ME_SLOW. */
export const ON_ME_CLIENT_MS = 65_000;

function comboExtra(pieces: Garment[]): string {
  return [...pieces.map((p) => p.id)].sort().join("|");
}

/** A downscaled face crop of the result does not match the reference. Unknown images pass. */
export async function faceDrifted(refUrl: string, resultUrl: string): Promise<boolean> {
  if (typeof document === "undefined") return false;
  try {
    const ref = await faceSample(refUrl);
    const out = await faceSample(resultUrl);
    if (!ref || !out) return false;
    return histogramsDrift(ref, out);
  } catch {
    return false;
  }
}

async function faceSample(dataUrl: string): Promise<Uint8ClampedArray | null> {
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
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const y1 = Math.max(1, Math.round(h * 0.28));
  const x0 = Math.round(w * 0.25);
  const x1 = Math.round(w * 0.75);
  return ctx.getImageData(x0, 0, Math.max(1, x1 - x0), y1).data;
}

/** Cache-first On you. One preview per look. Card and sheet share the job. */
export async function ensureLookOnMe(
  lookId: string,
  pieces: Garment[],
  ms = ON_ME_CLIENT_MS,
  occasion?: Occasion,
): Promise<string> {
  const extra = comboExtra(pieces);
  const writeKey = lookOnMeKey(lookId, extra);
  const exact = await getImage(writeKey);
  if (exact) return blobToDataUrl(exact);
  const pending = inflight.get(writeKey);
  if (pending) return pending;
  const job = (async () => {
    const image = await withTimeout(dressLook(pieces, occasion), ms);
    await putImage(writeKey, dataUrlToBlob(image));
    return image;
  })().finally(() => {
    inflight.delete(writeKey);
  });
  inflight.set(writeKey, job);
  return job;
}

/** Visible Lookbook cards. Concurrency 1. Kit stays until the blob lands. */
export function queueLookOnMe(
  lookId: string,
  pieces: Garment[],
  ms = ON_ME_CLIENT_MS,
  occasion?: Occasion,
): Promise<string | null> {
  if (!useCloset.getState().refPhoto) return Promise.resolve(null);
  const job = dressQueue.then(() =>
    ensureLookOnMe(lookId, pieces, ms, occasion).catch(() => null),
  );
  dressQueue = job.then(() => undefined);
  return job;
}

/** Shown on the busy button. The hint sits under it, so the button stays one line. */
export const ON_ME_BUSY_SHORT = "Dressing you…";
export const ON_ME_BUSY_HINT = "This can take up to a minute";
/** Shown while an On me edit runs: one garment at a time can take most of a minute. */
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

const NO_REF = missingRefPhotoMessage();

function useOnMe(pieces: Garment[], occasion?: Occasion) {
  const refPhoto = useCloset((s) => s.refPhoto);
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (refPhoto) return;
    setImage(null);
  }, [refPhoto]);

  const run = async () => {
    if (!refPhoto || !pieces.length) return;
    setBusy(true);
    setError(null);
    try {
      const plan = cutoutsForOnYou(pieces);
      const image = await withTimeout(dressLook(pieces, occasion), ON_ME_CLIENT_MS);
      if (useCloset.getState().refPhoto !== refPhoto) return;
      setImage(image);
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
              Preview drifted — paper tiles are the garment.
            </figcaption>
            <div className="flex gap-2 px-3 pb-3">
              <button
                type="button"
                disabled={preview.busy}
                onClick={() => void preview.run()}
                className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={preview.clear}
                className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
              >
                Use paper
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
  onUsePaper,
  occasion,
}: {
  pieces: Garment[];
  onUsePaper?: () => void;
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
          </div>
        </div>
      )}
      <p className="micro px-3 py-2 text-ink-soft border-t border-hairline">
        {preview.image
          ? "Preview drifted — paper tiles are the garment."
          : "Preview — the paper tiles are the garment."}
      </p>
      {preview.image && (
        <div className="flex gap-2 px-3 pb-3">
          <button
            type="button"
            disabled={preview.busy}
            onClick={() => void preview.run()}
            className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40 inline-flex items-center gap-2"
          >
            {preview.busy && <Loader2 className="size-3 animate-spin" />}
            Try again
          </button>
          <button
            type="button"
            onClick={() => {
              preview.clear();
              onUsePaper?.();
            }}
            className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
          >
            Use paper
          </button>
        </div>
      )}
    </div>
  );
}
