import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Images, Link2, Loader2 } from "lucide-react";
import { BoughtPhoto } from "@/components/buy-check/bought-photo";
import { GroupReview } from "@/components/add/group-review";
import { HangtagSource } from "@/components/add/hangtag-source";
import { BrandConfirmChip, ShownBrandLine } from "@/components/closet/brand-confirm";
import { SnapLabelSource } from "@/components/closet/snap-label-source";
import { snapLabelBrand } from "@/lib/snap-label";
import { verifiedBrand } from "@/lib/brand-id";
import { UniformPhoto } from "@/components/closet/gimg";
import { Button } from "@/components/ui/button";
import {
  admitScanFile,
  imageKey,
  putImage,
  putThumb,
  blobToDataUrl,
  dataUrlToBlob,
  deleteImage,
  getImage,
  prepareClipboardFiles,
} from "@/lib/images";
import {
  CAMERA_EDGE,
  CAMERA_JPEG,
  cameraBytesHash,
  cameraInputProps,
  handleCameraChange,
  HEIC_ERROR,
  imageFilesFromList,
  isHeicFile,
  libraryInputProps,
  resumeCameraAction,
  PENDING_CAMERA_FLAG,
  PENDING_CAMERA_KEY,
  SHOT_MISS,
} from "@/lib/camera";
import {
  ADDING_NAME,
  addProgress,
  ingestCameraShot,
  NEW_PIECE_NAME,
  readAddConcurrency,
  shrinkFile,
  withTimeout,
} from "@/lib/ingest";
import { imageBorderIsCleanStudio, matteToPaper, NO_GARMENT_REASON, readAsImageSrc } from "@/lib/matte";
import { CLEAN_UP_COST, CLEAN_UP_TOGGLE, cleanUpWanted, setCleanUpWanted } from "@/lib/clean-up";
import { enqueuePrint, enqueueTag, singleBoxHint } from "@/lib/print-queue";
import { cutPatchFromRead, parseCues } from "@/lib/cut-read";
import { autoMatchUploadCover, enqueueGroupMatch } from "@/lib/upload-cover";
import { WornPicker } from "@/components/add/worn-picker";
import { classifyScan, printGarment, readAiStatus, scanGroup, tagGarment } from "@/lib/ai";
import { wardrobeField } from "@/lib/wardrobe-mode";
import {
  bedspreadFromBitmap,
  cutGroupPiece,
  decodeGroupBitmap,
  modelImageFromBitmap,
  retryPlainCrop,
} from "@/lib/group-cut";
import {
  KEEP_AS_ONE,
  SPLIT_THEM,
  collectGroupDrafts,
  commitKeptGroup,
  groupItemsFromBoxes,
  groupPhotoLine,
  groupReadError,
  groupSkipsAi,
  isLaidOutGroup,
  photoAlreadySplit,
  prepareGroupCards,
  prepareSplitCards,
  uploadPath,
  type GroupCard,
} from "@/lib/group-upload";
import { judgeHeldPlate } from "@/lib/packshot-search";
import { cropHeldPhoto, guardedPlatePatch } from "@/lib/plate-pass";
import { singleGarmentNoun } from "@/lib/single-garment";
import {
  CAMERA_TAG_MS,
  decideCameraTag,
  nameWithRetry,
  wordsCategory,
  type CameraPatch,
} from "@/lib/camera-tag";
import { getAccount } from "@/lib/cloud/account";
import { getSupabase } from "@/lib/cloud/client";
import { garmentV2Fields, garmentWriter, mirrorGarmentFields } from "@/lib/data/mirror";
import { guessGarment } from "@/lib/guess";
import { isFakeName } from "@/lib/rack";
import {
  collectKnownHashes,
  filenameLooksLikeSkip,
  isHeldGarment,
  looksLikeFace,
  padBox,
  pieceFileHash,
  holderCheckerText,
  placeHeldGarment,
  type ScanKind,
  type WornBox,
} from "@/lib/scan";
import {
  fetchListing,
  identifyPiece,
  searchOfficial,
  type OfficialHit,
} from "@/lib/listing";
import { REPRINT_CAPTION } from "@/lib/plate";
import { savedFlashCopy } from "@/lib/cloud/copy";
import { useCloset } from "@/lib/store";
import { fitFromTag } from "@/lib/fit-tag";
import { applyAiTag, stampUserPatch } from "@/lib/manual-fields";
import type {
  Category,
  CutFit,
  CutLength,
  Garment,
  GarmentFit,
  ImageSource,
  KnitWeight,
  LegCut,
  ManualField,
  Tuck,
} from "@/lib/types";
import { uid } from "@/lib/utils";
import { guessTuck } from "@/lib/tuck";
import {
  AlreadyInCloset,
  claimNaming,
  classifyScanError,
  listingUrlFromClipboard,
  NEEDS_NAME_PROMPT,
  NotClothes,
  PageRejected,
  releaseNaming,
  ScanEmpty,
  uploadMissLine,
  type UploadMiss,
} from "@/lib/upload-read";

let cameraResumeStarted = false;

const CHECKS = [
  "One item",
  "Laid flat",
  "Plain surface",
  "Even light",
  "Fill the frame",
];

type Saved = {
  id: string;
  name: string;
  category: Category;
  cutout: string;
  reprint?: boolean;
  needsName?: boolean;
  matches?: OfficialHit[];
  query?: string;
};

type WornPick = {
  id: string;
  original: string;
  hash: string;
  boxes: WornBox[];
  done: string[];
};

type GroupDraft = {
  sourceHash: string;
  cards: GroupCard[];
  photo: number;
  total: number;
};

type SingleKeep = {
  id: string;
  original: string;
  cover: string;
  kind: string;
  notes: string;
  hint: { name: string; category: Category } | null;
};

type SplitOffer = {
  file: File;
  hash: string;
  boxes: WornBox[];
  /** Camera already saved this piece. Split removes it; dismiss leaves it. */
  pieceId?: string;
  /** Library has not saved yet. Dismiss writes this one piece. */
  single?: SingleKeep;
};

type RouteResult =
  | { type: "pieces"; pieces: Saved[] }
  | { type: "worn"; pick: WornPick }
  | { type: "split"; offer: SplitOffer };

function badName(name: string): boolean {
  return isFakeName(name);
}

export function Studio() {
  const addGarment = useCloset((s) => s.addGarment);
  const updateGarment = useCloset((s) => s.updateGarment);
  const removeGarment = useCloset((s) => s.removeGarment);

  const [tab, setTab] = useState<"scan" | "dump">("scan");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<UploadMiss[]>([]);
  const [dupes, setDupes] = useState<string[]>([]);
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  const [namingIds, setNamingIds] = useState<string[]>([]);
  const namingRef = useRef(new Set<string>());
  const pasteSeq = useRef({ n: 0 });
  const [skipped, setSkipped] = useState(0);
  const [savedFlash, setSavedFlash] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [wornQueue, setWornQueue] = useState<WornPick[]>([]);
  const [several, setSeveral] = useState(false);
  const severalRef = useRef(false);
  severalRef.current = several;
  const [groupQueue, setGroupQueue] = useState<GroupDraft[]>([]);
  const groupDraft = groupQueue[0] ?? null;
  const groupDraftRef = useRef(groupDraft);
  groupDraftRef.current = groupDraft;
  const groupSaving = useRef(false);
  const [splitOffer, setSplitOffer] = useState<SplitOffer | null>(null);
  const [extractingBox, setExtractingBox] = useState<string | null>(null);
  const [canPrint, setCanPrint] = useState<boolean | null>(null);
  const [cleanPhotos, setCleanPhotos] = useState(false);
  useEffect(() => {
    setCleanUpWanted(cleanPhotos);
    return () => setCleanUpWanted(false);
  }, [cleanPhotos]);
  const [url, setUrl] = useState("");
  const [picker, setPicker] = useState<{
    original: string;
    fallbackCover: string;
    source: ImageSource;
    name: string;
    brand: string;
    category: Category;
    hits: OfficialHit[];
    hangtag: boolean;
  } | null>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    readAiStatus()
      .then((s) => setCanPrint(s.print))
      .catch(() => setCanPrint(false));
  }, []);

  /* The relational copy (garments_v2) gets its row when the piece is added, not only when the
     camera tag lands: a piece whose tag failed or timed out stayed "New piece" and had no row. */
  const mirrorAdded = useCallback((id: string) => {
    const g = useCloset.getState().garments.find((item) => item.id === id);
    if (!g) return;
    void mirrorGarmentFields(
      garmentWriter(getSupabase()),
      getAccount().user?.id ?? null,
      garmentV2Fields({
        id,
        name: g.name,
        category: g.category,
        subtype: g.subtype,
        colors: g.colors,
        material: g.material,
        brand: g.brand,
      }),
    ).catch(() => false);
  }, []);

  const commit = useCallback(
    async (opts: {
      id: string;
      original: string;
      cover: string;
      source: ImageSource;
      name: string;
      category: Category;
      subtype?: string;
      colors?: string[];
      material?: string;
      brand?: string;
      fit?: GarmentFit;
      fitSource?: "tag" | "manual";
      cutLength?: CutLength;
      cutFit?: CutFit;
      legCut?: LegCut;
      knitWeight?: KnitWeight;
      cues?: string[];
      formality?: 1 | 2 | 3 | 4 | 5;
      warmth?: 1 | 2 | 3 | 4 | 5;
      notes?: string;
      productUrl?: string;
      fileHash?: string;
      tuck?: Tuck;
      quiet?: boolean;
    }): Promise<Saved> => {
      const id = opts.id;
      const photoKey = imageKey(id, "o");
      const plateKey = imageKey(id, "c");
      await putImage(photoKey, dataUrlToBlob(opts.original));
      await putImage(plateKey, dataUrlToBlob(opts.cover));
      void putThumb(id, opts.cover).catch(() => {});
      /* A shop or matte cover is stamped clean only after the single-garment check saw one piece. */
      const checked = await guardedPlatePatch({
        id,
        photoSrc: photoKey,
        written: { reprint: false, cutoutSrc: opts.cover },
        plateKey,
        noun: singleGarmentNoun({ subtype: opts.subtype, category: opts.category }),
      });
      const clean = checked.matteQuality === "clean";
      addGarment(
        {
          id,
          name: opts.name,
          category: opts.category,
          subtype: opts.subtype ?? "",
          colors: opts.colors ?? [],
          material: opts.material ?? "",
          brand: verifiedBrand(opts.brand ?? ""),
          notes: opts.notes ?? "",
          formality: opts.formality ?? 3,
          warmth: opts.warmth ?? 3,
          fit: opts.fit ?? "regular",
          ...(opts.fitSource ? { fitSource: opts.fitSource } : {}),
          seasons: [],
          imageSrc: photoKey,
          cutoutSrc: clean ? plateKey : "",
          imageSource: opts.source,
          matteQuality: checked.matteQuality,
          reprint: checked.reprint,
          ...(clean ? { plated: true as const } : {}),
          cutoutCheck: checked.cutoutCheck,
          productUrl: opts.productUrl,
          fileHash: opts.fileHash,
          tuck: opts.tuck ?? guessTuck({ name: opts.name, subtype: opts.subtype ?? "", notes: opts.notes ?? "" }),
          ...cutPatchFromRead(undefined, opts, opts.category),
          ...(opts.cues?.length ? { cues: opts.cues } : {}),
        },
        { quiet: opts.quiet },
      );
      mirrorAdded(id);
      if (opts.source !== "official") autoMatchUploadCover(id);
      return {
        id,
        name: opts.name,
        category: opts.category,
        cutout: clean ? opts.cover : "",
        reprint: !clean,
      };
    },
    [addGarment, mirrorAdded],
  );

  const landMatte = useCallback(
    async (opts: {
      id: string;
      original: string;
      cover: string;
      kind: string;
      hash: string;
      notes: string;
      hint?: { name: string; category: Category } | null;
      tags?: {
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
      };
      /** Group review already named the piece. No tag call and no product shot. */
      skipAi?: boolean;
      manualFields?: ManualField[];
    }): Promise<Saved> => {
      const source: ImageSource =
        opts.kind === "studio" ? "official" : opts.kind === "phone" ? "photo" : "segmented";
      await putImage(imageKey(opts.id, "o"), dataUrlToBlob(opts.original));
      await putThumb(opts.id, opts.cover).catch(() => {});
      await putImage(imageKey(opts.id, "c"), dataUrlToBlob(opts.cover)).catch(() => {});
      const tagged = groupSkipsAi(opts.skipAi) ? opts.tags : undefined;
      const name = tagged?.name || NEW_PIECE_NAME;
      const category: Category = tagged?.category ?? "other";
      const subtype = tagged?.subtype ?? "";
      const colors = tagged?.colors ?? [];
      const material = tagged?.material ?? "";
      addGarment(
        {
          id: opts.id,
          name,
          category,
          subtype,
          colors,
          material,
          brand: "",
          notes: opts.notes,
          formality: 3,
          warmth: 3,
          seasons: [],
          imageSrc: imageKey(opts.id, "o"),
          cutoutSrc: imageKey(opts.id, "c"),
          imageSource: source,
          matteQuality: "ok",
          fileHash: opts.hash,
          tuck: guessTuck({ name, subtype, notes: opts.notes }),
          ...(tagged ? fitFromTag(undefined, tagged.fit) : {}),
          ...(tagged ? cutPatchFromRead(undefined, tagged, tagged.category) : {}),
          ...(tagged?.cues?.length ? { cues: tagged.cues } : {}),
          ...(opts.manualFields?.length ? { manualFields: opts.manualFields } : {}),
        },
        { quiet: true },
      );
      if (!groupSkipsAi(opts.skipAi)) {
        void enqueueTag(opts.id, opts.cover, {
          hint: opts.hint ?? null,
          onNamed: (patch) => {
            setSaved((cur) =>
              cur.map((s) =>
                s.id === opts.id
                  ? { ...s, name: patch.name, category: patch.category, needsName: false }
                  : s,
              ),
            );
          },
          onAsk: () => {
            setSaved((cur) => cur.map((s) => (s.id === opts.id ? { ...s, needsName: true } : s)));
          },
        }).finally(() => autoMatchUploadCover(opts.id));
      } else {
        enqueueGroupMatch(opts.id);
      }
      mirrorAdded(opts.id);
      /* Clean it up is opt-in. A group add (skipAi) does not start a print here. */
      if (!groupSkipsAi(opts.skipAi)) {
        if (cleanUpWanted()) enqueuePrint(opts.id, opts.original);
      }
      return {
        id: opts.id,
        name,
        category,
        cutout: opts.cover,
      };
    },
    [addGarment, mirrorAdded],
  );

  const pullWornBox = useCallback(
    async (
      photo: string,
      hash: string,
      box: WornBox,
      index: number,
    ): Promise<Saved | null> => {
      if (looksLikeFace(box.name, box.category, box.box)) return null;
      let crop = photo;
      if (box.box) crop = await cropDataUrl(photo, padBox(box.box));
      const matte = await matteToPaper(crop);
      if (matte.kind === "page") return null;
      return landMatte({
        id: uid("g"),
        original: crop,
        cover: matte.cutoutSrc,
        kind: matte.kind,
        hash: pieceFileHash(hash, box.slot, index),
        notes: `worn · ${box.chip || box.name}`,
      });
    },
    [landMatte],
  );

  const applyCameraPatch = useCallback((pieceId: string, patch: CameraPatch, tag?: { ok?: boolean } | null) => {
    const row = useCloset.getState().garments.find((g) => g.id === pieceId);
    if (!row) return;
    const cut = tag && tag.ok === true ? cutPatchFromRead(row, tag, patch.category) : {};
    const cues = tag && tag.ok === true ? parseCues((tag as { cues?: unknown }).cues) : [];
    const next = applyAiTag(row, {
      name: patch.name,
      category: patch.category,
      subtype: patch.subtype,
      colors: patch.colors,
      material: patch.material,
      needsCategory: false,
      ...(patch.brand ? { brand: patch.brand } : {}),
      ...fitFromTag(row, patch.fit),
      ...cut,
      ...(cues.length ? { cues } : {}),
    });
    useCloset.getState().updateGarment(pieceId, next);
    const name = typeof next.name === "string" ? next.name : row.name;
    const category = (typeof next.category === "string" ? next.category : row.category) as Category;
    setSaved((cur) =>
      cur.map((s) => (s.id === pieceId ? { ...s, name, category, needsName: false } : s)),
    );
    const saved = useCloset.getState().garments.find((item) => item.id === pieceId) ?? row;
    void mirrorGarmentFields(
      garmentWriter(getSupabase()),
      getAccount().user?.id ?? null,
      garmentV2Fields({
        id: pieceId,
        name: saved.name,
        category: saved.category,
        subtype: saved.subtype,
        colors: saved.colors,
        material: saved.material,
        brand: saved.brand,
      }),
    ).catch(() => false);
  }, []);

  const markNeedsName = useCallback((pieceId: string) => {
    const g = useCloset.getState().garments.find((item) => item.id === pieceId);
    if (g && g.name === NEW_PIECE_NAME) {
      useCloset.getState().updateGarment(pieceId, { needsCategory: true });
    }
    setSaved((cur) =>
      cur.map((s) => {
        if (s.id !== pieceId) return s;
        if (!s.needsName && s.name !== NEW_PIECE_NAME && s.name !== ADDING_NAME) return s;
        return { ...s, needsName: true };
      }),
    );
  }, []);

  const nameCameraPiece = useCallback(
    async (pieceId: string, jpeg: Blob, hash: string) => {
      let image = "";
      try {
        image = await blobToDataUrl(jpeg);
      } catch {
        markNeedsName(pieceId);
        return;
      }
      let lastTag: Awaited<ReturnType<typeof tagGarment>> | null = null;
      const outcome = await nameWithRetry({
        firstMs: CAMERA_TAG_MS,
        retryMs: CAMERA_TAG_MS * 2,
        read: async (ms) => {
          try {
            const tag = await withTimeout(tagGarment({ data: { image, ...wardrobeField() } }), ms);
            lastTag = tag && "ok" in tag ? tag : null;
            return decideCameraTag(tag);
          } catch {
            return { action: "keep" as const };
          }
        },
        countWorn: async () => {
          const scan = await withTimeout(classifyScan({ data: { image } }), CAMERA_TAG_MS);
          const boxes =
            scan && "ok" in scan && scan.ok
              ? scan.boxes.filter((b) => !looksLikeFace(b.name, b.category, b.box))
              : [];
          if (boxes.length >= 2) {
            const laid = boxes.filter((b) => b.box);
            const scanOk = scan && "ok" in scan && scan.ok ? scan : null;
            if (
              scanOk &&
              isLaidOutGroup({ kind: scanOk.kind, reason: scanOk.reason, boxes: laid })
            ) {
              setSplitOffer({
                file: new File([jpeg], "photo.jpg", { type: jpeg.type || "image/jpeg" }),
                hash,
                boxes: laid,
                pieceId,
              });
            } else {
              removeGarment(pieceId);
              setSaved((cur) => cur.filter((s) => s.id !== pieceId));
              setWornQueue((q) => [
                ...q,
                { id: uid("w"), original: image, hash, boxes, done: [] },
              ]);
            }
          }
          return boxes.length;
        },
      });
      if (!useCloset.getState().garments.some((g) => g.id === pieceId)) return;
      switch (outcome.step) {
        case "worn":
          return;
        case "ask":
          markNeedsName(pieceId);
          return;
        case "apply":
          applyCameraPatch(pieceId, outcome.patch, lastTag);
          return;
        default: {
          const neverStep: never = outcome;
          return neverStep;
        }
      }
    },
    [applyCameraPatch, markNeedsName, removeGarment],
  );

  const commitHeldPhoto = useCallback(
    async (opts: {
      id: string;
      photoDataUrl: string;
      photoBlob: Blob;
      hash: string;
      notes: string;
      show: (cover: string) => void;
    }): Promise<Saved> => {
      const photoKey = imageKey(opts.id, "o");
      const plateKey = imageKey(opts.id, "c");
      let tile = "";
      await placeHeldGarment({
        photo: opts.photoDataUrl,
        crop: () => cropHeldPhoto(opts.photoDataUrl),
        print: async (photo, attempt) => {
          try {
            const image = await shrinkDataUrl(photo, 1024);
            return await printGarment({
              data: { image, held: true, retry: Boolean(attempt?.retry) },
            });
          } catch {
            return { ok: false, error: "print" };
          }
        },
        check: async (plate) => {
          try {
            const image = await shrinkDataUrl(plate, 768).catch(() => plate);
            const verdict = await withTimeout(
              judgeHeldPlate({ data: { image } }).catch(() => null),
              4000,
            );
            return holderCheckerText(verdict);
          } catch {
            return "";
          }
        },
        showTile: (cover) => {
          tile = cover;
          opts.show(cover);
        },
        save: async (w) => {
          /* The plate is stamped clean only after the single-garment check saw one piece in it. */
          const checked = await guardedPlatePatch({
            id: opts.id,
            photoSrc: photoKey,
            written: w,
            plateKey,
            noun: "garment",
          });
          const usePlate = checked.matteQuality === "clean" && w.cutoutSrc.startsWith("data:");
          await putImage(photoKey, opts.photoBlob);
          if (usePlate) {
            await putImage(plateKey, dataUrlToBlob(w.cutoutSrc)).catch(() => {});
            await putThumb(opts.id, w.cutoutSrc).catch(() => {});
          } else if (tile) {
            tile = "";
            opts.show("");
          }
          addGarment(
            {
              id: opts.id,
              name: NEW_PIECE_NAME,
              category: "other",
              subtype: "",
              colors: [],
              material: "",
              brand: "",
              notes: opts.notes,
              formality: 3,
              warmth: 3,
              seasons: [],
              imageSrc: photoKey,
              ...checked,
              cutoutSrc: usePlate ? plateKey : "",
              fileHash: opts.hash,
              tuck: guessTuck({ name: NEW_PIECE_NAME, subtype: "", notes: opts.notes }),
            },
            { quiet: true },
          );
          mirrorAdded(opts.id);
          if (w.message) setError(w.message);
        },
      });
      void nameCameraPiece(opts.id, opts.photoBlob, opts.hash).catch(() => {});
      return {
        id: opts.id,
        name: NEW_PIECE_NAME,
        category: "other",
        cutout: tile,
        reprint: tile === "",
      };
    },
    [addGarment, mirrorAdded, nameCameraPiece],
  );

  const processScanFile = useCallback(
    async (
      file: File,
      known: Set<string>,
      onPiece: (piece: Saved) => void,
      onPreview: (piece: Saved) => void,
      onDropPreview: (id: string) => void,
      fromCamera?: boolean,
    ): Promise<RouteResult & { previewId?: string }> => {
      const admitted = await admitScanFile(file, known);
      if (admitted.duplicate) throw new AlreadyInCloset();
      const hash = admitted.hash;
      const legacy = admitted.legacy;
      const id = uid("g");
      let saved = false;
      try {
        const shrunk = await shrinkFile(file);
        if (fromCamera) {
          const studioGround = await imageBorderIsCleanStudio(shrunk.dataUrl).catch(() => false);
          if (!studioGround) {
            const blob = shrunk.blob ?? dataUrlToBlob(shrunk.dataUrl);
            const piece = await commitHeldPhoto({
              id,
              photoDataUrl: shrunk.dataUrl,
              photoBlob: blob,
              hash,
              notes: "",
              show: (cover) =>
                onPreview({
                  id,
                  name: NEW_PIECE_NAME,
                  category: "other",
                  cutout: cover,
                  reprint: cover === "",
                }),
            });
            saved = true;
            onPiece(piece);
            return { type: "pieces", pieces: [piece] };
          }
        }
        const matteP = matteToPaper(shrunk.dataUrl);
        const classP = fromCamera
          ? Promise.resolve(null)
          : withTimeout(
              classifyScan({
                data: { image: await shrinkDataUrl(shrunk.dataUrl, 768) },
              }).catch(() => null),
              4000,
            );
        const classRes = await classP;

        let kind: ScanKind = "garment";
        let boxes: WornBox[] = [];
        if (classRes && "ok" in classRes && classRes.ok) {
          kind = classRes.kind;
          boxes = classRes.boxes;
        }

        if (kind === "skip" || filenameLooksLikeSkip(file.name)) {
          throw new NotClothes();
        }

        if (classRes && "ok" in classRes && classRes.ok && isHeldGarment(classRes)) {
          void matteP.catch(() => {});
          const blob = shrunk.blob ?? dataUrlToBlob(shrunk.dataUrl);
          const piece = await commitHeldPhoto({
            id,
            photoDataUrl: shrunk.dataUrl,
            photoBlob: blob,
            hash,
            notes: "",
            show: (cover) =>
              onPreview({
                id,
                name: NEW_PIECE_NAME,
                category: "other",
                cutout: cover,
                reprint: cover === "",
              }),
          });
          saved = true;
          onPiece(piece);
          return { type: "pieces", pieces: [piece] };
        }

        onPreview({
          id,
          name: ADDING_NAME,
          category: "other",
          cutout: shrunk.objectUrl,
        });

        const matte = await matteP;

        if (kind === "worn" && boxes.length >= 2) {
          const laid = boxes.filter((b) => !looksLikeFace(b.name, b.category, b.box) && b.box);
          const scanOk = classRes && "ok" in classRes && classRes.ok ? classRes : null;
          if (
            scanOk &&
            isLaidOutGroup({ kind: scanOk.kind, reason: scanOk.reason, boxes: laid })
          ) {
            return {
              type: "split",
              offer: {
                file,
                hash,
                boxes: laid,
                single: {
                  id,
                  original: shrunk.dataUrl,
                  cover: matte.cutoutSrc,
                  kind: matte.kind,
                  notes: matte.reason,
                  hint: singleBoxHint(scanOk),
                },
              },
              previewId: id,
            };
          }
          return {
            type: "worn",
            pick: {
              id: uid("w"),
              original: shrunk.dataUrl,
              hash,
              boxes: boxes.filter((b) => !looksLikeFace(b.name, b.category, b.box)),
              done: [],
            },
            previewId: id,
          };
        }

        if (matte.kind === "page") throw new PageRejected();
        if (matte.reason === NO_GARMENT_REASON) throw new ScanEmpty();

        const piece = await landMatte({
          id,
          original: shrunk.dataUrl,
          cover: matte.cutoutSrc,
          kind: matte.kind,
          hash,
          notes: matte.reason,
          hint: singleBoxHint(classRes && "ok" in classRes && classRes.ok ? classRes : null),
        });
        saved = true;
        onPiece(piece);
        return { type: "pieces", pieces: [piece] };
      } catch (e) {
        if (!saved) {
          known.delete(hash);
          if (legacy) known.delete(legacy);
          onDropPreview(id);
        }
        throw e;
      }
    },
    [commitHeldPhoto, landMatte],
  );

  const openGroupPhoto = useCallback(async (file: File, known?: Set<string>) => {
    setError(null);
    setBusy(true);
    setProgress("Reading the pieces…");
    const hashes = known ?? collectKnownHashes(useCloset.getState().garments.map((g) => g.fileHash));
    try {
      const admitted = await admitScanFile(file, hashes);
      if (admitted.duplicate) throw new AlreadyInCloset();
      const bitmap = await decodeGroupBitmap(file);
      try {
      const modelImage = await modelImageFromBitmap(bitmap);
      let sample: Awaited<ReturnType<typeof bedspreadFromBitmap>> | null = null;
      const prepared = await prepareGroupCards({
        photo: modelImage,
        scan: async (image) => {
          const res = await scanGroup({ data: { image, ...wardrobeField() } });
          if (!res.ok) return { ok: false as const, error: groupReadError(res.error) };
          return res;
        },
        cut: async (index, items) => {
          sample ??= bedspreadFromBitmap(
            bitmap,
            items.map((item) => item.box),
          );
          return cutGroupPiece(bitmap, index, items, sample);
        },
      });
      if (!prepared.ok) {
        setError(groupReadError(prepared.error));
        return null;
      }
      if (!prepared.cards.length) {
        setError("No separate pieces in that photo.");
        return null;
      }
      return { sourceHash: admitted.hash, cards: prepared.cards, photo: 1, total: 1 };
      } finally {
        bitmap.close();
      }
    } catch (e) {
      const caught = classifyScanError(e, file.name, isHeicFile(file));
      switch (caught.type) {
        case "dupe":
          setDupes((cur) => [caught.name, ...cur]);
          return null;
        case "skip":
          setSkipped((n) => n + 1);
          return null;
        case "heic":
          setError(HEIC_ERROR);
          return null;
        case "miss":
          setFailed((cur) => [caught.miss, ...cur]);
          return null;
        default: {
          const neverCaught: never = caught;
          return neverCaught;
        }
      }
    } finally {
      setBusy(false);
      setProgress("");
    }
  }, []);

  const addGroup = useCallback(
    async (kept: GroupCard[]) => {
      const current = groupDraftRef.current;
      if (!current || groupSaving.current) return;
      groupSaving.current = true;
      setBusy(true);
      try {
        const stored = useCloset.getState().garments.map((g) => g.fileHash);
        if (photoAlreadySplit(current.sourceHash, stored)) {
          setDupes((cur) => ["That photo", ...cur]);
          setGroupQueue((queue) => queue.slice(1));
          return;
        }
        const { saved } = commitKeptGroup({
          cards: kept,
          sourceHash: current.sourceHash,
          storedHashes: stored,
        });
        for (const row of saved) {
          if (!row.original && !row.cutout) continue;
          const piece = await landMatte({
            id: uid("g"),
            original: row.original || row.cutout,
            cover: row.cutout || row.original,
            kind: "phone",
            hash: row.fileHash,
            notes: row.notes,
            tags: {
              name: row.name,
              category: row.category,
              subtype: row.subtype,
              colors: row.colors,
              material: row.material,
              fit: row.fit,
              cutLength: row.cutLength,
              cutFit: row.cutFit,
              legCut: row.legCut,
              knitWeight: row.knitWeight,
              cues: row.cues,
            },
            manualFields: row.manualFields,
            skipAi: true,
          });
          setSaved((cur) => [piece, ...cur.filter((s) => s.id !== piece.id)]);
        }
        setGroupQueue((queue) => queue.slice(1));
        if (saved.length) {
          useCloset.getState().ensureLookbook();
          const count = useCloset.getState().garments.filter((g) => !g.archived).length;
          setSavedFlash(savedFlashCopy(count));
        }
      } finally {
        groupSaving.current = false;
        setBusy(false);
        setProgress("");
      }
    },
    [landMatte],
  );

  const splitLaidPieces = useCallback(async () => {
    const offer = splitOffer;
    if (!offer || groupSaving.current) return;
    setSeveral(true);
    setSplitOffer(null);
    if (offer.pieceId) {
      removeGarment(offer.pieceId);
      setSaved((cur) => cur.filter((row) => row.id !== offer.pieceId));
    }
    setBusy(true);
    setProgress("Cutting the pieces…");
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await decodeGroupBitmap(offer.file);
      const items = groupItemsFromBoxes(offer.boxes);
      let sample: ReturnType<typeof bedspreadFromBitmap> | null = null;
      const prepared = await prepareSplitCards({
        items,
        cut: async (index, all) => {
          if (!bitmap) return { original: "", cutout: "", failed: true };
          sample ??= bedspreadFromBitmap(
            bitmap,
            all.map((item) => item.box),
          );
          return cutGroupPiece(bitmap, index, all, sample);
        },
      });
      if (!prepared.cards.length) {
        setError("No separate pieces in that photo.");
        return;
      }
      setGroupQueue([{ sourceHash: offer.hash, cards: prepared.cards, photo: 1, total: 1 }]);
    } catch (e) {
      const caught = classifyScanError(e, offer.file.name, isHeicFile(offer.file));
      switch (caught.type) {
        case "dupe":
          setDupes((cur) => [caught.name, ...cur]);
          return;
        case "skip":
          setSkipped((n) => n + 1);
          return;
        case "heic":
          setError(HEIC_ERROR);
          return;
        case "miss":
          setFailed((cur) => [caught.miss, ...cur]);
          return;
        default: {
          const neverCaught: never = caught;
          return neverCaught;
        }
      }
    } finally {
      bitmap?.close();
      setBusy(false);
      setProgress("");
    }
  }, [removeGarment, splitOffer]);

  const keepAsOne = useCallback(async () => {
    const offer = splitOffer;
    setSplitOffer(null);
    if (!offer?.single) return;
    if (offer.single.kind === "page" || offer.single.notes === NO_GARMENT_REASON) {
      setError(offer.single.notes);
      return;
    }
    setBusy(true);
    try {
      const piece = await landMatte({
        id: offer.single.id,
        original: offer.single.original,
        cover: offer.single.cover,
        kind: offer.single.kind,
        hash: offer.hash,
        notes: offer.single.notes,
        hint: offer.single.hint,
      });
      setSaved((cur) => [piece, ...cur.filter((row) => row.id !== piece.id)]);
    } finally {
      setBusy(false);
    }
  }, [landMatte, splitOffer]);

  const retryCut = useCallback(async (index: number) => {
    const card = groupDraftRef.current?.cards.find((row) => row.index === index);
    if (!card?.original) return;
    setBusy(true);
    try {
      const cut = await retryPlainCrop(card.original);
      if (!cut) return;
      setGroupQueue((queue) => {
        if (!queue.length) return queue;
        const [head, ...rest] = queue;
        if (!head) return queue;
        return [
          {
            ...head,
            cards: head.cards.map((row) =>
              row.index === index
                ? {
                    ...row,
                    original: cut.original || row.original,
                    cutout: cut.cutout,
                    failed: cut.failed,
                    kept: cut.failed ? row.kept : true,
                  }
                : row,
            ),
          },
          ...rest,
        ];
      });
    } finally {
      setBusy(false);
    }
  }, []);

  const scanFiles = useCallback(
    async (list: FileList | File[] | null, opts?: { camera?: boolean }) => {
      const images = imageFilesFromList(list);
      if (!images.length) {
        setError("Those files are not images.");
        return;
      }
      setSplitOffer(null);
      const path = uploadPath(severalRef.current);
      switch (path) {
        case "group": {
          const known = collectKnownHashes(
            useCloset.getState().garments.map((g) => g.fileHash),
          );
          const queue = await collectGroupDrafts(images, (file) => openGroupPhoto(file, known));
          setGroupQueue(queue);
          return;
        }
        case "single":
          break;
        default: {
          const neverPath: never = path;
          return neverPath;
        }
      }
      setError(null);
      setBusy(true);
      const known = collectKnownHashes(
        useCloset.getState().garments.map((g) => g.fileHash),
      );
      let next = 0;
      let done = 0;
      const total = images.length;
      const misses: UploadMiss[] = [];
      const already: string[] = [];
      const worker = async () => {
        for (;;) {
          const idx = next++;
          if (idx >= total) return;
          const file = images[idx]!;
          try {
            const routed = await processScanFile(
              file,
              known,
              (piece) => {
                setSaved((cur) => [piece, ...cur.filter((s) => s.id !== piece.id)]);
                setProgress(addProgress(idx + 1, total, piece.name));
              },
              (preview) => {
                setSaved((cur) => [preview, ...cur.filter((s) => s.id !== preview.id)]);
              },
              (dropId) => setSaved((cur) => cur.filter((s) => s.id !== dropId)),
              opts?.camera,
            );
            done++;
            switch (routed.type) {
              case "worn": {
                const previewId = routed.previewId;
                if (previewId) setSaved((cur) => cur.filter((s) => s.id !== previewId));
                setWornQueue((q) => [...q, routed.pick]);
                setProgress(addProgress(done, total));
                break;
              }
              case "split": {
                const previewId = routed.previewId;
                if (previewId) setSaved((cur) => cur.filter((s) => s.id !== previewId));
                setSplitOffer(routed.offer);
                setProgress(addProgress(done, total));
                break;
              }
              case "pieces": {
                const last = routed.pieces.at(-1)?.name;
                setProgress(addProgress(done, total, last));
                break;
              }
              default: {
                const neverRouted: never = routed;
                return neverRouted;
              }
            }
          } catch (e) {
            done++;
            const caught = classifyScanError(e, file.name, isHeicFile(file));
            switch (caught.type) {
              case "dupe":
                already.push(caught.name);
                setProgress(`${done} of ${total} · Already in the closet.`);
                break;
              case "skip":
                setSkipped((n) => n + 1);
                setProgress(`${done} of ${total} · Not clothes.`);
                break;
              case "heic":
                setError(HEIC_ERROR);
                break;
              case "miss":
                misses.push(caught.miss);
                setProgress(`${done} of ${total}`);
                break;
              default: {
                const neverCaught: never = caught;
                return neverCaught;
              }
            }
          }
        }
      };
      const n = Math.min(readAddConcurrency(), total);
      await Promise.all(Array.from({ length: n }, () => worker()));
      if (!opts?.camera) {
        const idle = () => useCloset.getState().ensureLookbook();
        if (typeof requestIdleCallback === "function") {
          requestIdleCallback(idle, { timeout: 2500 });
        } else {
          window.setTimeout(idle, 0);
        }
      }
      setBusy(false);
      setProgress("");
      const count = useCloset.getState().garments.filter((g) => !g.archived).length;
      if (count > 0) setSavedFlash(savedFlashCopy(count));
      if (misses.length) setFailed((cur) => [...misses, ...cur]);
      if (already.length) setDupes((cur) => [...already, ...cur]);
    },
    [openGroupPhoto, processScanFile],
  );

  const takeCameraShot = useCallback(
    async (file: File) => {
      setSplitOffer(null);
      const path = uploadPath(severalRef.current);
      switch (path) {
        case "group": {
          const draft = await openGroupPhoto(file);
          setGroupQueue(draft ? [{ ...draft, photo: 1, total: 1 }] : []);
          return;
        }
        case "single":
          break;
        default: {
          const neverPath: never = path;
          return neverPath;
        }
      }
      setError(null);
      const id = uid("g");
      const writeOne = async (kind: "o" | "c" | "t", blob: Blob) => {
        const once = () =>
          withTimeout(putImage(imageKey(id, kind), blob), 3000).catch(() => null);
        if ((await once()) === null) await once();
      };
      const writeJpeg = async (blob: Blob) => {
        await writeOne("o", blob);
        await writeOne("c", blob);
        await writeOne("t", blob);
      };
      try {
        const probe = await shrinkFile(file, CAMERA_EDGE, CAMERA_JPEG, true);
        const studioGround = await imageBorderIsCleanStudio(probe.dataUrl).catch(() => false);
        if (!studioGround) {
          const hash = probe.blob ? await cameraBytesHash(probe.blob) : "";
          const known = collectKnownHashes(
            useCloset.getState().garments.map((g) => g.fileHash),
          );
          if (hash && known.has(hash)) return;
          if (probe.blob) {
            void withTimeout(putImage(PENDING_CAMERA_KEY, probe.blob), 3000)
              .then(() => {
                try {
                  sessionStorage.setItem(PENDING_CAMERA_FLAG, "1");
                } catch {
                  /* private mode */
                }
              })
              .catch(() => {});
          }
          const blob = probe.blob ?? dataUrlToBlob(probe.dataUrl);
          await commitHeldPhoto({
            id,
            photoDataUrl: probe.dataUrl,
            photoBlob: blob,
            hash,
            notes: "",
            show: (cover) => {
              setSaved((cur) => [
                {
                  id,
                  name: NEW_PIECE_NAME,
                  category: "other",
                  cutout: cover,
                  reprint: cover === "",
                },
                ...cur.filter((s) => s.id !== id),
              ]);
              setProgress("");
              setBusy(false);
            },
          });
          await deleteImage(PENDING_CAMERA_KEY).catch(() => {});
          try {
            sessionStorage.removeItem(PENDING_CAMERA_FLAG);
          } catch {
            /* */
          }
          return;
        }
        await ingestCameraShot(file, {
          putPending: async (blob) => {
            await withTimeout(putImage(PENDING_CAMERA_KEY, blob), 3000);
          },
          markPending: () => {
            try {
              sessionStorage.setItem(PENDING_CAMERA_FLAG, "1");
            } catch {
              /* private mode */
            }
          },
          clearPending: async () => {
            await deleteImage(PENDING_CAMERA_KEY).catch(() => {});
            try {
              sessionStorage.removeItem(PENDING_CAMERA_FLAG);
            } catch {
              /* */
            }
          },
          shrink: async () => probe,
          matte: async (dataUrl) => {
            const matte = await matteToPaper(dataUrl);
            return { cutoutSrc: matte.cutoutSrc };
          },
          hash: cameraBytesHash,
          knownHashes: collectKnownHashes(
            useCloset.getState().garments.map((g) => g.fileHash),
          ),
          onPreview: (src) => {
            setSaved((cur) => [
              { id, name: NEW_PIECE_NAME, category: "other", cutout: src },
              ...cur.filter((s) => s.id !== id),
            ]);
          },
          onShown: () => {
            setProgress("");
            setBusy(false);
          },
          onCover: (cover) => {
            if (cover.startsWith("data:")) {
              void withTimeout(putImage(imageKey(id, "c"), dataUrlToBlob(cover)), 3000).catch(() => {});
            }
            setSaved((cur) => cur.map((s) => (s.id === id ? { ...s, cutout: cover } : s)));
          },
          save: async ({ original, cover, hash, blob }) => {
            const jpeg = blob ?? (original.startsWith("data:") ? dataUrlToBlob(original) : null);
            addGarment(
              {
                id,
                name: NEW_PIECE_NAME,
                category: "other",
                subtype: "",
                colors: [],
                material: "",
                brand: "",
                notes: "",
                formality: 3,
                warmth: 3,
                seasons: [],
                imageSrc: imageKey(id, "o"),
                cutoutSrc: imageKey(id, "c"),
                imageSource: "photo",
                matteQuality: "ok",
                fileHash: hash,
                tuck: guessTuck({ name: NEW_PIECE_NAME, subtype: "", notes: "" }),
              },
              { quiet: true },
            );
            mirrorAdded(id);
            setSaved((cur) => [
              { id, name: NEW_PIECE_NAME, category: "other", cutout: cover },
              ...cur.filter((s) => s.id !== id),
            ]);
            setProgress("");
            setBusy(false);
            if (jpeg) {
              void writeJpeg(jpeg).catch(() => {});
              void nameCameraPiece(id, jpeg, hash)
                .catch(() => {})
                .finally(() => autoMatchUploadCover(id));
            } else {
              autoMatchUploadCover(id);
            }
            if (cleanUpWanted()) enqueuePrint(id, original);
          },
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : HEIC_ERROR;
        setError(message);
        setProgress("");
        setBusy(false);
      }
    },
    [addGarment, commitHeldPhoto, mirrorAdded, nameCameraPiece, openGroupPhoto],
  );

  useEffect(() => {
    let live = true;
    void (async () => {
      if (cameraResumeStarted) return;
      cameraResumeStarted = true;
      try {
        const blob = await withTimeout(getImage(PENDING_CAMERA_KEY), 3000);
        if (!live) return;
        const hash = blob ? await cameraBytesHash(blob) : "";
        const known = collectKnownHashes(
          useCloset.getState().garments.map((g) => g.fileHash),
        );
        if (resumeCameraAction(Boolean(blob), Boolean(blob && hash && known.has(hash))) === "stop") {
          if (blob) await deleteImage(PENDING_CAMERA_KEY).catch(() => {});
          try {
            sessionStorage.removeItem(PENDING_CAMERA_FLAG);
          } catch {
            /* */
          }
          return;
        }
        if (!blob) return;
        const file = new File([blob], "camera.jpg", {
          type: blob.type || "image/jpeg",
          lastModified: 0,
        });
        await takeCameraShot(file);
      } catch (e) {
        if (!live) return;
        setError(e instanceof Error ? e.message : HEIC_ERROR);
      }
    })();
    return () => {
      live = false;
    };
  }, [takeCameraShot]);

  const dismissPiece = (id: string) => {
    removeGarment(id);
    setSaved((cur) => cur.filter((s) => s.id !== id));
  };

  const commitTileName = (id: string) => {
    const next = (nameDrafts[id] ?? "").trim();
    if (!next || badName(next) || next === NEW_PIECE_NAME) return;
    const category = wordsCategory(next) ?? "other";
    const row = useCloset.getState().garments.find((item) => item.id === id);
    const patch = {
      name: next,
      category,
      needsCategory: category === "other",
    };
    updateGarment(id, row ? stampUserPatch(row, patch) : patch);
    setSaved((cur) =>
      cur.map((s) => (s.id === id ? { ...s, name: next, category, needsName: false } : s)),
    );
  };

  const reTagPiece = (id: string) => {
    if (!claimNaming(namingRef.current, id)) return;
    setNamingIds([...namingRef.current]);
    const hash = useCloset.getState().garments.find((item) => item.id === id)?.fileHash ?? "";
    void (async () => {
      try {
        const blob = await getImage(imageKey(id, "o"));
        if (!blob) {
          markNeedsName(id);
          return;
        }
        await nameCameraPiece(id, blob, hash);
      } finally {
        releaseNaming(namingRef.current, id);
        setNamingIds([...namingRef.current]);
      }
    })();
  };

  const tapWorn = async (box: WornBox) => {
    const pick = wornQueue[0];
    if (!pick || extractingBox) return;
    if (pick.done.includes(box.id)) return;
    setExtractingBox(box.id);
    setError(null);
    try {
      const index = pick.boxes.findIndex((b) => b.id === box.id);
      const piece = await pullWornBox(pick.original, pick.hash, box, Math.max(0, index));
      if (!piece) {
        setError("Could not pull that piece.");
        return;
      }
      setSaved((cur) => [piece, ...cur]);
      setWornQueue((q) =>
        q.map((w, i) => (i === 0 ? { ...w, done: [...w.done, box.id] } : w)),
      );
      const idle = () => useCloset.getState().ensureLookbook();
      if (typeof requestIdleCallback === "function") requestIdleCallback(idle, { timeout: 2500 });
      else window.setTimeout(idle, 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not pull that piece.");
    } finally {
      setExtractingBox(null);
    }
  };

  const finishWorn = () => {
    setWornQueue((q) => q.slice(1));
  };

  const addFromUrl = async () => {
    const href = url.trim();
    if (!href) return;
    setError(null);
    setBusy(true);
    setProgress("Opening the listing…");
    try {
      const listing = await fetchListing({ data: { url: href } });
      if (!listing.ok) {
        setError(listing.error);
        return;
      }
      const original = await shrinkDataUrl(listing.image, 1600, 0.88);
      const matte = await matteToPaper(original);
      let name = listing.title;
      let category: Category = "other";
      let brand = listing.brand;
      let subtype = "";
      let colors: string[] = [];
      let taggedFit: ReturnType<typeof fitFromTag> = {};
      let taggedCut: ReturnType<typeof cutPatchFromRead> = {};
      let taggedCues: string[] = [];
      try {
        const tag = await tagGarment({
          data: { image: await shrinkDataUrl(matte.cutoutSrc, 768), ...wardrobeField() },
        });
        if (tag.ok) {
          taggedFit = fitFromTag(undefined, tag.fit);
          taggedCut = cutPatchFromRead(undefined, tag, tag.category);
          taggedCues = parseCues(tag.cues);
          if (!badName(tag.name)) {
            name = tag.name;
            category = tag.category;
            subtype = tag.subtype;
            colors = tag.colors;
            brand = tag.brand || brand;
          }
        }
      } catch {
        /* listing title stays */
      }
      if (category === "other") {
        const guess = await guessGarment(matte.cutoutSrc);
        category = guess.category;
        if (badName(name)) name = guess.name;
      }
      const piece = await commit({
        id: uid("g"),
        original,
        cover: matte.cutoutSrc,
        source: "official",
        name,
        category,
        subtype,
        colors,
        brand,
        notes: `Official plate · ${listing.source}`,
        productUrl: listing.pageUrl,
        ...taggedFit,
        ...taggedCut,
        ...(taggedCues.length ? { cues: taggedCues } : {}),
      });
      setSaved((cur) => [piece, ...cur]);
      setSavedFlash(
        savedFlashCopy(useCloset.getState().garments.filter((g) => !g.archived).length),
      );
      setUrl("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not use that link.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const processHangtag = async (file: File) => {
    setError(null);
    setBusy(true);
    setProgress("Reading the label…");
    try {
      const original = await shrinkDataUrl(await readAsImageSrc(file), 1600, 0.85);
      const idn = await identifyPiece({
        data: { image: await shrinkDataUrl(original, 1024), mode: "hangtag" },
      });
      if (!idn.ok) {
        setError(idn.error);
        return;
      }
      setProgress(`Finding ${idn.query}…`);
      const found = await searchOfficial({ data: { query: idn.query } });
      if (!found.ok || !found.hits.length) {
        setError(found.ok ? "No official listing for that label." : found.error);
        return;
      }
      setPicker({
        original,
        fallbackCover: original,
        source: "photo",
        name: idn.name,
        brand: idn.brand,
        category: idn.category,
        hits: found.hits,
        hangtag: true,
      });
    } catch (e) {
      if (isHeicFile(file)) setError(HEIC_ERROR);
      else setError(e instanceof Error ? e.message : "Could not read that tag.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  const findOfficial = async (piece: Saved) => {
    setError(null);
    try {
      const idn = await identifyPiece({
        data: { image: await shrinkDataUrl(piece.cutout, 768), mode: "photo" },
      });
      if (!idn.ok || !idn.query) {
        setError(idn.ok ? "No official listing for that piece." : idn.error);
        return;
      }
      const found = await searchOfficial({ data: { query: idn.query } });
      if (!found.ok || !found.hits.length) {
        setError(found.ok ? "No official listing for that piece." : found.error);
        return;
      }
      setSaved((cur) =>
        cur.map((s) =>
          s.id === piece.id ? { ...s, matches: found.hits, query: idn.query } : s,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not find an official plate.");
    }
  };

  const pickOfficial = async (hit: OfficialHit, forId?: string) => {
    setBusy(true);
    setProgress("Setting the official plate…");
    try {
      const raw = await shrinkDataUrl(hit.image, 1600, 0.88);
      const matte = await matteToPaper(raw);
      if (forId) {
        await putImage(imageKey(forId, "c"), dataUrlToBlob(matte.cutoutSrc));
        void putThumb(forId, matte.cutoutSrc).catch(() => {});
        const row = useCloset.getState().garments.find((item) => item.id === forId);
        const title = (hit.title.split(" - ")[0] || hit.title).slice(0, 80);
        const next = applyAiTag(row ?? {}, {
          cutoutSrc: imageKey(forId, "c"),
          imageSource: "official",
          name: title,
          ...(verifiedBrand(hit.brand) ? { brand: verifiedBrand(hit.brand) } : {}),
          productUrl: hit.pageUrl,
        });
        updateGarment(forId, next as Partial<Garment>);
        setSaved((cur) =>
          cur.map((s) =>
            s.id === forId
              ? {
                  ...s,
                  cutout: matte.cutoutSrc,
                  name: typeof next.name === "string" ? next.name : s.name,
                  matches: undefined,
                }
              : s,
          ),
        );
      } else if (picker) {
        const piece = await commit({
          id: uid("g"),
          original: picker.hangtag ? raw : picker.original,
          cover: matte.cutoutSrc,
          source: "official",
          name: picker.name || hit.title,
          category: picker.category,
          brand: picker.brand || hit.brand,
          notes: `Official plate · ${hit.source}`,
          productUrl: hit.pageUrl,
        });
        setSaved((cur) => [piece, ...cur]);
        setPicker(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not use that plate.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData("text") ?? "";
      const html = e.clipboardData?.getData("text/html") ?? "";
      const listing = listingUrlFromClipboard(text, html);
      const files = [...(e.clipboardData?.items ?? [])]
        .filter((i) => i.type.startsWith("image/"))
        .map((i) => i.getAsFile())
        .filter((f): f is File => !!f);
      if (!files.length) {
        if (listing) {
          e.preventDefault();
          setUrl(listing);
          setTab("dump");
        }
        return;
      }
      e.preventDefault();
      if (listing) {
        setUrl(listing);
        setTab("dump");
      }
      void (async () => {
        const prepared = await prepareClipboardFiles(files, undefined, pasteSeq.current);
        if (prepared.misses.length) setFailed((cur) => [...prepared.misses, ...cur]);
        if (prepared.ready.length) await scanFiles(prepared.ready);
      })();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [scanFiles]);

  const worn = wornQueue[0];

  return (
    <div className="space-y-8">
      <BoughtPhoto onAdd={takeCameraShot} />
      <label className="flex items-center gap-3 text-sm text-ink" data-clean-up-toggle>
        <input
          type="checkbox"
          checked={cleanPhotos}
          onChange={(e) => setCleanPhotos(e.target.checked)}
          aria-describedby="clean-up-cost"
        />
        <span>{CLEAN_UP_TOGGLE}</span>
        <span id="clean-up-cost" className="micro text-ink-soft">
          {CLEAN_UP_COST}
        </span>
      </label>
      <div className="flex flex-col sm:flex-row gap-3">
        <label className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 bg-accent px-5 text-sm text-paper">
          <Camera className="size-4" />
          Take photo
          <input
            ref={camRef}
            {...cameraInputProps()}
            className="sr-only"
            onChange={(e) => {
              try {
                handleCameraChange(
                  e.target.files,
                  (files) => {
                    const file = files[0];
                    if (file) void takeCameraShot(file);
                  },
                  () => {
                    e.target.value = "";
                  },
                  () => setError(SHOT_MISS),
                );
              } catch (err) {
                setError(err instanceof Error ? err.message : SHOT_MISS);
              }
            }}
          />
        </label>
        <label className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 border border-hairline bg-transparent px-5 text-sm text-ink hover:border-hairline-strong">
          <Images className="size-4" />
          Photo library
          <input
            ref={pickRef}
            {...libraryInputProps()}
            className="sr-only"
            onChange={(e) => {
              const files = e.target.files;
              e.target.value = "";
              void scanFiles(files);
            }}
          />
        </label>
        <button
          type="button"
          data-several-pieces
          aria-pressed={several}
          onClick={() => setSeveral((on) => !on)}
          className={
            several
              ? "inline-flex h-12 items-center justify-center border border-ink bg-ink px-5 text-sm text-paper"
              : "inline-flex h-12 items-center justify-center border border-hairline bg-transparent px-5 text-sm text-ink"
          }
        >
          Several pieces
        </button>
      </div>
      {several && (
        <p className="text-sm text-ink-soft">
          One photo of pieces laid out. Nothing is saved until you add them.
        </p>
      )}
      {splitOffer && (
        <p data-split-offer className="flex flex-wrap gap-3 text-sm text-ink-soft">
          <button type="button" data-split-them className="min-h-11 text-ink underline" onClick={() => void splitLaidPieces()}>
            {SPLIT_THEM}
          </button>
          <button type="button" data-split-dismiss className="min-h-11 text-ink underline" onClick={() => void keepAsOne()}>
            {KEEP_AS_ONE}
          </button>
        </p>
      )}

      {groupDraft && groupPhotoLine(groupDraft.photo, groupDraft.total) ? (
        <p data-group-files className="text-sm text-ink-soft">
          {groupPhotoLine(groupDraft.photo, groupDraft.total)}
        </p>
      ) : null}
      {groupDraft && (
        <GroupReview
          key={groupDraft.sourceHash}
          cards={groupDraft.cards}
          busy={busy}
          onAdd={(kept) => void addGroup(kept)}
          onCancel={() => setGroupQueue((queue) => queue.slice(1))}
          onRetry={(index) => void retryCut(index)}
        />
      )}

      {worn && (
        <WornPicker
          photo={worn.original}
          boxes={worn.boxes}
          busyId={extractingBox}
          doneIds={new Set(worn.done)}
          onTap={(b) => void tapWorn(b)}
          onDone={finishWorn}
        />
      )}
      <div className="flex gap-2">
        <Button
          variant={tab === "scan" ? "primary" : "ghost"}
          onClick={() => setTab("scan")}
          disabled={busy && tab !== "scan"}
        >
          Scan photos
        </Button>
        <Button
          variant={tab === "dump" ? "primary" : "ghost"}
          onClick={() => setTab("dump")}
          disabled={busy && tab !== "dump"}
        >
          One piece
        </Button>
      </div>

      {tab === "scan" && (
        <section
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void scanFiles(e.dataTransfer.files);
          }}
          className="border border-dashed border-hairline-strong bg-card px-6 py-12 text-center"
        >
          <p className="font-editorial text-3xl md:text-4xl tracking-tight">
            Scan the camera roll.
          </p>
          <p className="mt-3 mx-auto max-w-md text-sm text-ink-soft leading-relaxed">
            Shoot it on the chair, on you, or the hanger. We’ll put it on paper.
          </p>
          <p className="mt-8 text-sm text-ink-soft">Take photo or Photo library above. Or paste.</p>
        </section>
      )}

      {tab === "dump" && (
      <section
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void scanFiles(e.dataTransfer.files);
        }}
        className="border border-dashed border-hairline-strong bg-card px-6 py-12 text-center"
      >
        <p className="font-editorial text-3xl md:text-4xl tracking-tight">
          The brand plate, not the bedroom.
        </p>
        <p className="mt-3 mx-auto max-w-md text-sm text-ink-soft leading-relaxed">
          Paste a Farfetch or SSENSE link. Photograph the hangtag. Or drop a
          photo — we hunt the official make and you tap the one that’s yours.
        </p>
        <ul className="mt-6 flex flex-wrap justify-center gap-2">
          {CHECKS.map((c) => (
            <li key={c} className="micro border border-hairline px-2 py-1 text-ink-soft">
              {c}
            </li>
          ))}
        </ul>
        <form
          className="mt-8 flex flex-col sm:flex-row gap-2 max-w-xl mx-auto"
          onSubmit={(e) => {
            e.preventDefault();
            void addFromUrl();
          }}
        >
          <label className="flex-1 text-left">
            <span className="sr-only">Product link</span>
            <input
              type="url"
              inputMode="url"
              placeholder="https://www.farfetch.com/…"
              className="h-11 w-full border border-hairline bg-paper px-3 text-sm"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={busy}
            />
          </label>
          <Button type="submit" disabled={busy || !url.trim()}>
            <Link2 className="size-4" />
            Use listing
          </Button>
        </form>
        <HangtagSource busy={busy} onFile={(file) => void processHangtag(file)} />
      </section>
      )}

      {busy && (
        <div className="flex items-center gap-3 border border-hairline bg-card px-4 py-3 text-sm">
          <Loader2 className="size-4 animate-spin" />
          {progress || "Working…"}
        </div>
      )}
      {canPrint === false && (
        <p className="text-sm text-ink-soft border border-hairline bg-card px-4 py-3">
          No XAI_API_KEY here — listings still work. Hangtag identify and catalog
          covers need the key.
        </p>
      )}
      {savedFlash && (
        <p className="text-sm text-ink-soft border border-hairline bg-card px-4 py-3">
          {savedFlash}
        </p>
      )}
      {error && (
        <p className="text-sm text-accent border border-accent/40 bg-card px-4 py-3">
          {error}
        </p>
      )}
      {skipped > 0 && (
        <p className="text-sm text-ink-soft border border-hairline bg-card px-4 py-3">
          Not clothes.{skipped > 1 ? ` · ${skipped} photos.` : ""}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="text-sm text-accent border border-accent/40 bg-card px-4 py-3 space-y-1">
          {failed.slice(0, 6).map((miss, i) => (
            <li key={`${miss.reason}-${miss.name}-${i}`}>{uploadMissLine(miss)}</li>
          ))}
          {failed.length > 6 ? <li>…</li> : null}
        </ul>
      )}
      {dupes.length > 0 && (
        <p className="text-sm text-ink-soft border border-hairline bg-card px-4 py-3">
          Already in the closet
          {dupes.length ? `: ${dupes.slice(0, 6).join(", ")}` : "."}
          {dupes.length > 6 ? "…" : ""}
        </p>
      )}

      {picker && (
        <section className="space-y-4 border border-hairline bg-card p-5">
          <p className="micro text-ink-soft">Is this yours?</p>
          <p className="font-editorial text-2xl tracking-tight">
            {picker.brand ? `${picker.brand} · ${picker.name}` : picker.name}
          </p>
          <p className="text-sm text-ink-soft">
            Official plates from the listing. Tap the one that is this piece.
            Never auto-picked.
          </p>
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {picker.hits.map((hit) => (
              <li key={hit.pageUrl + hit.title}>
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => void pickOfficial(hit)}
                  disabled={busy}
                >
                  <div className="border border-hairline photo-ground aspect-page">
                    <img
                      src={hit.image}
                      alt={hit.title}
                      className="h-full w-full object-contain p-[8%]"
                    />
                  </div>
                  <p className="mt-2 text-sm leading-snug">{hit.title}</p>
                  <span className="micro text-ink-soft">{hit.source}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" onClick={() => setPicker(null)} disabled={busy}>
            Not these
          </Button>
        </section>
      )}

      {saved.length > 0 && (
        <section className="space-y-4">
          <p className="text-sm text-success">
            {saved.length} in the closet. Skip a tile if it is not a piece.
          </p>
          <ul className="flex gap-4 overflow-x-auto pb-2">
            {saved.map((g) => (
              <li key={g.id} className="w-36 shrink-0 space-y-2">
                <div className="border border-hairline photo-ground aspect-page">
                  {g.reprint || !g.cutout ? (
                    <div className="flex h-full w-full flex-col items-center justify-center px-2 text-center">
                      <p className="text-sm leading-snug">{g.name}</p>
                      <p className="micro mt-2">Reprint</p>
                      <p className="micro mt-1 text-ink-soft">{REPRINT_CAPTION}</p>
                    </div>
                  ) : (
                    <UniformPhoto
                      src={g.cutout}
                      category={g.category}
                      alt={g.name}
                      eager
                      className="h-full w-full"
                    />
                  )}
                </div>
                {g.needsName ? (
                  <form
                    className="space-y-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      commitTileName(g.id);
                    }}
                  >
                    <p className="text-sm leading-snug">{NEEDS_NAME_PROMPT}</p>
                    <input
                      aria-label={NEEDS_NAME_PROMPT}
                      value={nameDrafts[g.id] ?? ""}
                      onChange={(e) =>
                        setNameDrafts((cur) => ({ ...cur, [g.id]: e.target.value }))
                      }
                      placeholder="Navy zip sweater"
                      className="h-8 w-full border border-hairline bg-paper px-1 text-sm"
                    />
                    <div className="flex gap-3">
                      <button type="submit" className="micro text-ink-soft hover:text-ink">
                        Set name
                      </button>
                      <button
                        type="button"
                        className="micro text-ink-soft hover:text-ink disabled:opacity-40"
                        disabled={namingIds.includes(g.id)}
                        onClick={() => reTagPiece(g.id)}
                      >
                        Re-tag
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-sm leading-snug">{g.name}</p>
                    <span className="micro text-ink-soft">{g.category}</span>
                  </div>
                )}
                {(() => {
                  const row = useCloset.getState().garments.find((item) => item.id === g.id);
                  if (!row) return null;
                  return (
                    <>
                      <ShownBrandLine garment={row} />
                      <BrandConfirmChip garment={row} />
                      <SnapLabelSource
                        onFile={(file) => {
                          void (async () => {
                            const src = await shrinkDataUrl(await readAsImageSrc(file), 1024);
                            await snapLabelBrand(row.id, src);
                          })();
                        }}
                      />
                    </>
                  );
                })()}
                <button
                  type="button"
                  className="micro text-ink-soft hover:text-ink"
                  onClick={() => dismissPiece(g.id)}
                >
                  Not this
                </button>
                {!g.matches && (
                  <button
                    type="button"
                    className="micro text-ink-soft hover:text-ink"
                    onClick={() => void findOfficial(g)}
                    disabled={busy}
                  >
                    Find official
                  </button>
                )}
                {g.matches && g.matches.length > 0 && (
                  <div className="space-y-2">
                    <p className="micro text-ink-soft">Official make — tap yours</p>
                    <div className="grid grid-cols-3 gap-1">
                      {g.matches.map((hit) => (
                        <button
                          key={hit.pageUrl + hit.title}
                          type="button"
                          className="border border-hairline photo-ground aspect-page"
                          onClick={() => void pickOfficial(hit, g.id)}
                          disabled={busy}
                        >
                          <img
                            src={hit.image}
                            alt={hit.title}
                            className="h-full w-full object-contain p-1"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

async function toLocalDataUrl(src: string): Promise<string> {
  if (src.startsWith("data:")) return src;
  const blob = await (await fetch(src)).blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not download print"));
    r.readAsDataURL(blob);
  });
}

async function cropDataUrl(
  src: string,
  box: { x: number; y: number; w: number; h: number },
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("crop"));
    el.src = src;
  });
  const x = Math.round(box.x * img.naturalWidth);
  const y = Math.round(box.y * img.naturalHeight);
  const w = Math.max(8, Math.round(box.w * img.naturalWidth));
  const h = Math.max(8, Math.round(box.h * img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")?.drawImage(img, x, y, w, h, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.88);
}

const PAPER = { r: 244, g: 239, b: 230 };

/** Imagine left the page blank — do not commit an invented extra. */
async function isBlankPaper(src: string): Promise<boolean> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("blank"));
      el.src = src;
    });
    const w = 80;
    const h = 100;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const dr = Math.abs(data[i]! - PAPER.r);
      const dg = Math.abs(data[i + 1]! - PAPER.g);
      const db = Math.abs(data[i + 2]! - PAPER.b);
      if (dr + dg + db >= 28) n++;
    }
    return n < w * h * 0.04;
  } catch {
    return false;
  }
}

async function shrinkDataUrl(src: string, max: number, q = 0.82): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("resize"));
    el.src = src;
  });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")?.drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", q);
}
