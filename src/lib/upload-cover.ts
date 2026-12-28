/**
 * Background official-cover match after a new upload. Fire-and-forget.
 * Saving a piece never waits on this. A miss, timeout, or quota refusal
 * leaves the cover as it is. Does not start a paid studio render.
 */
import { applyBrandSignals } from "./brand-apply.ts";
import { fitLensPhoto, lensPhotoSource } from "./lens-photo.ts";
import { lensVisualMatches, type LensMatchResult } from "./lens-match.ts";
import { matchUploadCover, type OfficialCover } from "./packshot-search.ts";
import { officialCoverPatch, UNBRANDED_SUEDE_ID } from "./packshot.ts";
import { checkCover, readGarmentPhoto } from "./plate-pass.ts";
import type { SingleGarmentCheck } from "./single-garment.ts";
import { dataUrlToBlob, imageKey, putImage, putThumb } from "./images.ts";
import { withTimeout, NEW_PIECE_NAME } from "./ingest.ts";
import { singleGarmentNoun } from "./single-garment.ts";
import { hasCleanCover } from "./plate.ts";
import { useCloset } from "./store.ts";
import type { Garment } from "./types.ts";

const started = new Set<string>();
const CLIENT_MS = 30_000;
const NAME_WAIT_MS = 20_000;

export type UploadCoverInput = {
  id?: string;
  brand?: string;
  name: string;
  color: string;
  subtype: string;
  material: string;
  photo: string;
  cues?: string[];
};

export type UploadCoverDeps = {
  match?: (input: { data: UploadCoverInput }) => Promise<OfficialCover | null>;
  lens?: (input: { data: { photo: string; noun?: string } }) => Promise<LensMatchResult | null>;
  check?: (image: string, noun: string) => Promise<SingleGarmentCheck>;
  readPhoto?: (id: string, src: string) => Promise<string | null>;
  now?: () => number;
  waitNamed?: (id: string) => Promise<Garment | null>;
  timeoutMs?: number;
  saveCover?: (key: string, dataUrl: string) => Promise<void>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    (t as unknown as { unref?: () => void }).unref?.();
  });
}

async function waitUntilNamed(id: string): Promise<Garment | null> {
  const t0 = Date.now();
  while (Date.now() - t0 < NAME_WAIT_MS) {
    const g = useCloset.getState().garments.find((item) => item.id === id);
    if (!g) return null;
    if (g.name && g.name !== NEW_PIECE_NAME && g.category !== "other") return g;
    await sleep(200);
  }
  return useCloset.getState().garments.find((item) => item.id === id) ?? null;
}

function coverStamp(g: Garment): string {
  return `${g.cutoutSrc ?? ""}\n${g.coverChoice ?? ""}\n${g.imageSource ?? ""}`;
}

async function shrinkJpeg(src: string, max: number): Promise<string> {
  if (typeof document === "undefined") return src;
  try {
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
    return c.toDataURL("image/jpeg", 0.85);
  } catch {
    return src;
  }
}

/**
 * One run per id. Skip demo pieces, archived rows, and the unbranded suede.
 * Duplicate hashes never reach here: the add path already refused them.
 */
export function autoMatchUploadCover(id: string, deps: UploadCoverDeps = {}): void {
  if (!id || started.has(id)) return;
  started.add(id);
  void runMatch(id, deps).catch(() => {});
}

export async function runMatch(id: string, deps: UploadCoverDeps): Promise<void> {
  const first = useCloset.getState().garments.find((item) => item.id === id);
  if (!first || first.demo || first.archived) return;
  if (first.id === UNBRANDED_SUEDE_ID) return;
  if (first.imageSource === "official") return;
  const stamp0 = coverStamp(first);
  const named = deps.waitNamed ? await deps.waitNamed(id) : await waitUntilNamed(id);
  if (!named) return;
  const photoSrc = named.imageSrc;
  const readPhoto = deps.readPhoto ?? readGarmentPhoto;
  const photo = await readPhoto(named.id, photoSrc);
  if (!photo) return;
  const shrunk = await shrinkJpeg(photo, 1024);
  const lensPhoto = await fitLensPhoto(
    lensPhotoSource(named.cutoutSrc?.startsWith("data:") ? named.cutoutSrc : shrunk, shrunk, hasCleanCover(named)),
  );
  // Tests that inject the text matcher and not Lens keep the old path and make no Lens call.
  const lens = deps.lens ?? (deps.match ? null : lensVisualMatches);
  let lensHit: LensMatchResult | null = null;
  if (lens) {
    try {
      lensHit = await withTimeout(
        lens({ data: { photo: lensPhoto, noun: singleGarmentNoun(named) } }).catch(() => null),
        deps.timeoutMs ?? CLIENT_MS,
      );
    } catch {
      lensHit = null;
    }
  }
  if (lensHit?.brands?.length) {
    applyBrandSignals(id, { photoTag: named.brand ?? "", lensNames: lensHit.brands });
  } else if (named.brand) {
    applyBrandSignals(id, { photoTag: named.brand, lensNames: [] });
  }
  const match = deps.match ?? matchUploadCover;
  let hit: OfficialCover | null = lensHit?.ok ? { ok: true, image: lensHit.image, pageUrl: "", title: lensHit.title } : null;
  if (!hit) {
    try {
      hit = await withTimeout(
        match({
          data: {
            id: named.id,
            brand: named.brand ?? "",
            name: named.name === NEW_PIECE_NAME ? "" : named.name,
            color: (named.colors ?? []).join(" "),
            subtype: named.subtype ?? "",
            material: named.material ?? "",
            photo: shrunk,
            cues: named.cues ?? [],
          },
        }).catch(() => null),
        deps.timeoutMs ?? CLIENT_MS,
      );
    } catch {
      return;
    }
  }
  if (!hit || !hit.ok || !hit.image) return;
  const jpeg = await shrinkJpeg(hit.image, 1280);
  const stored = jpeg.startsWith("data:image/jpeg")
    ? jpeg
    : hit.image.startsWith("data:image/jpeg")
      ? hit.image
      : "";
  if (!stored) return;
  const current = useCloset.getState().garments.find((item) => item.id === id);
  if (!current) return;
  if (coverStamp(current) !== stamp0) return;
  if (current.coverChoice) return;
  const check = deps.check ?? checkCover;
  const patch = officialCoverPatch(
    imageKey(id, "c"),
    hit.pageUrl,
    await check(stored, singleGarmentNoun(current)),
  );
  if (patch.matteQuality !== "clean") return;
  const again = useCloset.getState().garments.find((item) => item.id === id);
  if (!again) return;
  if (coverStamp(again) !== stamp0) return;
  if (again.coverChoice) return;
  if (deps.saveCover) await deps.saveCover(patch.cutoutSrc, stored);
  else {
    await putImage(patch.cutoutSrc, dataUrlToBlob(stored));
    await putThumb(id, stored).catch(() => {});
  }
  const last = useCloset.getState().garments.find((item) => item.id === id);
  if (!last) return;
  if (coverStamp(last) !== stamp0) return;
  if (last.coverChoice) return;
  useCloset.getState().updateGarment(id, patch);
}

let groupChain: Promise<void> = Promise.resolve();

/**
 * Group crops run one at a time, after the pieces are saved. Each crop goes
 * through the same Lens-then-text path and the brand gate. The group scan prompt is unchanged.
 */
export function enqueueGroupMatch(id: string): void {
  if (!id || started.has(id)) return;
  started.add(id);
  groupChain = groupChain.then(() => runMatch(id, {})).catch(() => {});
}

/** Tests reset the once-per-id set. */
export function resetUploadCoverRuns(): void {
  started.clear();
  groupChain = Promise.resolve();
}
