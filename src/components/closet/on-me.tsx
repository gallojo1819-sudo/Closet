import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { BodyPortal } from "@/components/closet/body-portal";
import { openRefPhotoDialog } from "@/components/shell/top-bar";
import { onMePreview, tryOnPass } from "@/lib/ai";
import {
  blobToDataUrl,
  dataUrlToBlob,
  fileFingerprint,
  getImage,
  isIdbKey,
  jpegDataUrl,
  putImage,
  scaleForTryOn,
} from "@/lib/images";
import { useCloset } from "@/lib/store";
import type { Garment, Occasion } from "@/lib/types";
import { cutoutsForOnYou, kitBand } from "@/lib/look";
import { coverHashOf } from "@/lib/plate";
import { noteGarmentCoverBytes } from "@/lib/plate-pass";
import { coverLoadError, loadPlateCovers, liveCoverLoader } from "@/lib/cloud/cover";
import { livePool } from "@/lib/rack";
import { slotOf } from "@/lib/style";
import { emptyTaste, tuckHabitIds } from "@/lib/taste";
import { tuckDressingLines } from "@/lib/tuck";
import {
  applyTryOnPasses,
  tryOnCategory,
  refuseUnguardedTryOn,
  shortToken,
  tryOnCacheToken,
  tryOnPassOrder,
  tryOnStorageKey,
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

/** Ref-photo hash plus each piece's cover hash. Re-opening that tuple reads the cache. */
export async function tryOnCacheExtra(refKey: string, pieces: Garment[]): Promise<string> {
  await Promise.all(pieces.map((g) => noteGarmentCoverBytes(g)));
  const refBlob = await getImage(refKey);
  const refHash = refBlob ? await fileFingerprint(refBlob) : "noref";
  const rows: { id: string; coverHash: string }[] = [];
  for (const g of pieces) {
    let coverHash = coverHashOf(g.cutoutSrc) || coverHashOf(g.imageSrc);
    if (!coverHash && isIdbKey(g.cutoutSrc)) {
      const blob = await getImage(g.cutoutSrc);
      if (blob) coverHash = await fileFingerprint(blob);
    }
    rows.push({ id: g.id, coverHash: coverHash || shortToken(g.cutoutSrc || g.id) });
  }
  return tryOnCacheToken(refHash, rows);
}

export function useTryOnCacheKey(lookId: string, pieces: Garment[]): string {
  const refPhoto = useCloset((s) => s.refPhoto);
  const pieceKey = pieces
    .map((p) => `${p.id}\0${p.cutoutSrc ?? ""}\0${p.imageSrc ?? ""}`)
    .join("\n");
  const piecesRef = useRef(pieces);
  piecesRef.current = pieces;
  const [key, setKey] = useState("");
  useEffect(() => {
    if (!refPhoto) {
      setKey("");
      return;
    }
    let live = true;
    void tryOnCacheExtra(refPhoto, piecesRef.current).then((extra) => {
      if (live) setKey(tryOnStorageKey(extra));
    });
    return () => {
      live = false;
    };
  }, [lookId, refPhoto, pieceKey]);
  return key;
}

/** Dress these cutouts. Never writes a garment photo or the reference photo. */
export async function dressLook(
  pieces: Garment[],
  occasion?: Occasion,
): Promise<string> {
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
  const tried = await applyTryOnPasses({
    person,
    passes,
    pass: async (input) => {
      try {
        return await tryOnPass({ data: input });
      } catch {
        return { ok: false as const, fallback: true, error: "Try-on failed." };
      }
    },
  });
  let image: string;
  if (tried.ok) {
    image = tried.image;
  } else if (tried.fallback) {
    const res = await onMePreview({ data: grokPayload });
    if (!res.ok) throw new Error(res.error);
    image = res.image;
  } else {
    throw new Error(tried.error);
  }
  const reason = refuseUnguardedTryOn({
    legsOnly: await isLegsOnlyBody(image),
    extras: await inventedExtras(image, worn),
  });
  if (reason) throw new Error(reason);
  return image;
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

const inflight = new Map<string, Promise<string>>();
let dressQueue: Promise<unknown> = Promise.resolve();

/** Every On you entry point gives up after this and shows ON_ME_SLOW. */
export const ON_ME_CLIENT_MS = 65_000;

/**
 * Cache-first On you. The stored blob is keyed by the reference photo, the garment
 * ids and the cover hashes. It is not a garment photo and not the reference photo.
 * `fresh` skips the read so Try again renders again, then replaces only this cache entry.
 */
export async function ensureLookOnMe(
  lookId: string,
  pieces: Garment[],
  ms = ON_ME_CLIENT_MS,
  occasion?: Occasion,
  opts?: { fresh?: boolean },
): Promise<string> {
  void lookId;
  const refPhoto = useCloset.getState().refPhoto;
  const extra = refPhoto ? await tryOnCacheExtra(refPhoto, pieces) : "noref";
  const writeKey = tryOnStorageKey(extra);
  if (!opts?.fresh) {
    const exact = await getImage(writeKey);
    if (exact) return blobToDataUrl(exact);
  }
  const pending = inflight.get(writeKey);
  if (pending && !opts?.fresh) return pending;
  const job = (async () => {
    const image = await withTimeout(dressLook(pieces, occasion), ms);
    await putImage(writeKey, dataUrlToBlob(image));
    return image;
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
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(false);

  useEffect(() => {
    if (refPhoto) return;
    setImage(null);
    setKept(false);
  }, [refPhoto]);

  const run = async (fresh = false) => {
    if (!refPhoto || !pieces.length) return;
    setBusy(true);
    setError(null);
    setKept(false);
    try {
      const plan = cutoutsForOnYou(pieces);
      const image = await ensureLookOnMe("onme", pieces, ON_ME_CLIENT_MS, occasion, { fresh });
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
    kept,
    run,
    keep: () => setKept(true),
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
              {preview.kept
                ? "Kept on screen. Not saved over your photos."
                : "Not saved over your photos."}
            </figcaption>
            <div className="flex gap-2 px-3 pb-3">
              <button
                type="button"
                data-try-on-use
                onClick={() => preview.keep()}
                className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
              >
                Use
              </button>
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
          </div>
        </div>
      )}
      <p className="micro px-3 py-2 text-ink-soft border-t border-hairline">
        {preview.image
          ? preview.kept
            ? "Kept on screen. Not saved over your photos."
            : "Not saved over your photos."
          : "Preview — the paper tiles are the garment."}
      </p>
      {preview.image && (
        <div className="flex gap-2 px-3 pb-3">
          <button
            type="button"
            data-try-on-use
            onClick={() => preview.keep()}
            className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
          >
            Use
          </button>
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
