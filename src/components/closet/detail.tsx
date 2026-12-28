import { useCallback, useEffect, useRef, useState } from "react";
import { BodyPortal } from "@/components/closet/body-portal";
import { ColorField, MakeField, NameField, PiecePhoto, TypeTiles } from "@/components/closet/detail-fields";
import { BrandConfirmChip, ShownBrandLine } from "@/components/closet/brand-confirm";
import { SnapLabelSource } from "@/components/closet/snap-label-source";
import { CleanUpControl } from "@/components/closet/clean-up-panel";
import { OutlineJacket } from "@/components/closet/outline";
import { Button } from "@/components/ui/button";
import { describeCover, readAiStatus, recolorCover } from "@/lib/ai";
import { findRealPhoto, makePlate } from "@/lib/plate-pass";
import { maySearchOfficial } from "@/lib/packshot";
import { coverIsOriginal, cutoutCheckCaption, hasCutout, REPRINT_CAPTION } from "@/lib/plate";
import { useCoverByteRev } from "@/lib/use-clean-cover";
import {
  coversSameSilhouette,
  notesWantGurkha,
  patchFromNotes,
  stillLooksLikeDrawstring,
} from "@/lib/describe";
import {
  blobToDataUrl,
  dataUrlToBlob,
  getImage,
  imageKey,
  isIdbKey,
  notifyImage,
  putImage,
  putThumb,
} from "@/lib/images";
import { readAsImageSrc } from "@/lib/matte";
import { fitLensPhoto } from "@/lib/lens-photo";
import { snapLabelBrand } from "@/lib/snap-label";
import { costPerWear, money } from "@/lib/look";
import { NOT_NAMED_YET, NO_OUTFIT_NOTE, PICK_CATEGORY_NUDGE } from "@/lib/dress";
import { looksWithLabel } from "@/lib/lookbook";
import { nameWithColor } from "@/lib/color";
import { derivedCategory } from "@/lib/garment-category";
import { colorsForName, shownColors } from "@/lib/garment-color";
import { styleNotes } from "@/lib/garment-notes";
import { daysIdle, isUnslottedLock } from "@/lib/style";
import { NEW_PIECE_NAME } from "@/lib/ingest";
import { isAccountSignedIn } from "@/lib/cloud/account";
import { onPushSettled } from "@/lib/cloud/edit";
import {
  categoryWrite,
  isFreshPiece,
  nameOfferFromNotes,
  notesBlurPlan,
  removeTap,
  shownField,
  type NameOffer,
} from "@/lib/piece-sheet";
import { stampUserPatch } from "@/lib/manual-fields";
import { subtypeIsTile } from "@/lib/type-tiles";
import { SEASONS, type Category, type Garment } from "@/lib/types";
import { seasonsOf } from "@/lib/season";
import { findThisHref } from "@/lib/scan";
import { FIT_CHIP_CATEGORIES, FIT_CHIPS, shownFit } from "@/lib/fit-tag";
import { cutChipOptions, cutFieldsApply, stampCutManual } from "@/lib/cut-read";
import { rereadFitAndCut } from "@/lib/cut-reread";
import { guessTuck } from "@/lib/tuck";
import { fetchCloudBlob } from "@/lib/cloud/blobs";
import { noteSheetRender } from "@/lib/sheet-profile";
import { useCloset } from "@/lib/store";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";
import { bindClosetPiece } from "@/lib/stylist-page";
import { useImageSrc } from "@/lib/use-image";
import { cn, todayISO } from "@/lib/utils";

async function coverDataUrl(src: string): Promise<string | null> {
  try {
    if (src.startsWith("data:")) return src;
    if (isIdbKey(src)) {
      const blob = await getImage(src);
      return blob ? blobToDataUrl(blob) : null;
    }
    const res = await fetch(src);
    if (!res.ok) return null;
    return blobToDataUrl(await res.blob());
  } catch {
    return null;
  }
}

/** md+ centered card. Phone stays a bottom sheet. */
export function sheetPanelClass(md: boolean, extra?: string) {
  return cn(
    "relative z-10 overflow-auto bg-paper border border-hairline",
    md
      ? "fixed left-1/2 top-1/2 w-[min(100%-2rem,42rem)] max-w-2xl max-h-[90dvh] -translate-x-1/2 -translate-y-1/2"
      : "w-full max-h-[92dvh]",
    extra,
  );
}

export function useMdUp() {
  const [md, setMd] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );
  useEffect(() => {
    const mql = window.matchMedia("(min-width: 768px)");
    const onChange = () => setMd(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return md;
}

/** Prefer next to the tile. If it won't fit, dead-center. Never below the fold. */
export function placeBesideTile(tile: DOMRect): {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
} {
  const pad = 12;
  const gap = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(720, Math.max(320, tile.width * 2 + 16), vw - pad * 2);
  const maxHeight = Math.min(vh - pad * 2, Math.round(vh * 0.9));

  const roomRight = tile.right + gap + width <= vw - pad;
  const roomLeft = tile.left - gap - width >= pad;
  if (roomRight || roomLeft) {
    let top = tile.top;
    if (top + maxHeight > vh - pad) top = vh - pad - maxHeight;
    if (top < pad) top = pad;
    return {
      top,
      left: roomRight ? tile.right + gap : tile.left - gap - width,
      width,
      maxHeight,
    };
  }
  return {
    top: Math.max(pad, (vh - maxHeight) / 2),
    left: Math.max(pad, (vw - width) / 2),
    width,
    maxHeight,
  };
}

export function GarmentDetail(props: {
  garment: Garment;
  onClose: () => void;
  getTile?: () => HTMLElement | null;
  /** Opens the "N looks with this" sheet; shown only when looksCount is above zero. */
  onLooks?: () => void;
  /** The real count of looks the piece leads (looksForHero), for the button's label. */
  looksCount?: number;
  /** Dresses the piece; false when no occasion holds a look, and the sheet says so. */
  onOutfit?: () => boolean;
  /** Closet owns Escape for its piece/list/look stack and passes false. */
  closeOnEscape?: boolean;
}) {
  return (
    <BodyPortal>
      <GarmentDetailSheet {...props} />
    </BodyPortal>
  );
}

export function GarmentDetailSheet({
  garment,
  onClose,
  getTile,
  onLooks,
  looksCount,
  onOutfit,
  closeOnEscape = true,
}: {
  garment: Garment;
  onClose: () => void;
  getTile?: () => HTMLElement | null;
  onLooks?: () => void;
  looksCount?: number;
  onOutfit?: () => boolean;
  closeOnEscape?: boolean;
}) {
  noteSheetRender("sheet");
  const wardrobe = useCurrentWardrobeMode();
  const [noOutfit, setNoOutfit] = useState(false);
  const wearToday = useCloset((s) => s.wearToday);
  const removeGarment = useCloset((s) => s.removeGarment);
  const updateStored = useCloset((s) => s.updateGarment);
  const garmentRef = useRef(garment);
  garmentRef.current = garment;
  const worn = garment.wornOn.includes(todayISO());
  const [paid, setPaid] = useState(
    garment.paid != null ? String(garment.paid) : "",
  );
  const refPhoto = useCloset((s) => s.refPhoto);
  const [view, setView] = useState<"print" | "original" | "me">("print");
  const [nameOffer, setNameOffer] = useState<NameOffer | null>(() =>
    nameOfferFromNotes(garment, styleNotes(garment.notes)),
  );
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const waitingSave = useRef(false);
  const [canPrint, setCanPrint] = useState(false);
  const [recoloring, setRecoloring] = useState(false);
  const [matching, setMatching] = useState(false);
  const [coverTick, setCoverTick] = useState(0);
  const [coverNote, setCoverNote] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [plating, setPlating] = useState(false);
  const [finding, setFinding] = useState(false);
  const [rereading, setRereading] = useState(false);
  /* "Redo cut-out": the outline box-crop on the original, then the single-garment check. */
  const [redo, setRedo] = useState(false);
  useCoverByteRev();
  const originalSrc = useImageSrc(garment.imageSrc);

  const cpw = costPerWear(garment);
  const md = useMdUp();
  void getTile;

  useEffect(() => {
    void fetchCloudBlob(garment.id, "c", undefined, garment.cutoutSrc);
    void fetchCloudBlob(garment.id, "o", undefined, garment.imageSrc);
  }, [garment.id, garment.cutoutSrc, garment.imageSrc]);

  useEffect(() => {
    if (!closeOnEscape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, closeOnEscape]);

  useEffect(() => bindClosetPiece(garment.id), [garment.id]);

  useEffect(() => {
    readAiStatus()
      .then((s) => setCanPrint(s.print))
      .catch(() => setCanPrint(false));
  }, []);

  useEffect(() => {
    const current = garmentRef.current;
    setNameOffer(nameOfferFromNotes(current, styleNotes(current.notes)));
    setConfirmRemove(false);
    setSaveMsg(null);
    waitingSave.current = false;
    setCoverNote(null);
    setCoverError(null);
    setPaid(current.paid != null ? String(current.paid) : "");
  }, [garment.id]);

  useEffect(
    () =>
      onPushSettled((result) => {
        if (!waitingSave.current) return;
        waitingSave.current = false;
        setSaveMsg(result.ok ? "Saved" : result.message);
      }),
    [],
  );

  const noteSaved = () => {
    if (!isAccountSignedIn() || typeof window === "undefined") {
      waitingSave.current = false;
      setSaveMsg("Saved");
      return;
    }
    waitingSave.current = true;
    setSaveMsg(null);
  };

  const updateGarment = (id: string, patch: Partial<Garment>, opts?: { quiet?: boolean }) => {
    const row = useCloset.getState().garments.find((item) => item.id === id) ?? garmentRef.current;
    updateStored(id, row.id === id ? stampUserPatch(row, patch) : patch, opts);
  };

  const write = (patch: Partial<Garment>) => {
    updateGarment(garment.id, patch);
    noteSaved();
  };
  const writeRef = useRef(write);
  writeRef.current = write;

  const commitPaid = () => {
    const n = parseFloat(paid);
    const next = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
    if (next !== garment.paid) write({ paid: next });
    setPaid(next != null ? String(next) : "");
  };

  const commitName = useCallback((raw: string) => {
    const current = garmentRef.current;
    const next = raw.trim();
    if (!next || next === current.name) return;
    /* A renamed colour ("Navy trousers") carries its colour tag along. */
    const colors = colorsForName(next, current.colors);
    const sameColors = colors.length === current.colors.length && colors.every((c, i) => c === current.colors[i]);
    writeRef.current({
      name: next,
      ...(sameColors ? {} : { colors }),
      ...(current.needsCategory && next !== NEW_PIECE_NAME ? { needsCategory: false } : {}),
    });
  }, []);

  const commitSubtype = useCallback((raw: string) => {
    const current = garmentRef.current;
    const next = raw.trim();
    if (next === (current.subtype ?? "")) return;
    writeRef.current({
      subtype: next,
      ...(current.needsCategory && current.name.trim() !== NEW_PIECE_NAME ? { needsCategory: false } : {}),
    });
  }, []);

  const onCategory = useCallback((category: Category) => {
    const current = garmentRef.current;
    const patch = categoryWrite(category, current.needsCategory);
    const keep = subtypeIsTile(category, current.subtype ?? "");
    writeRef.current(keep ? patch : { ...patch, subtype: "" });
  }, []);

  const onSubtype = useCallback((subtype: string) => {
    const current = garmentRef.current;
    writeRef.current({
      ...categoryWrite(current.category, current.needsCategory),
      subtype,
    });
  }, []);

  const matchCoverRef = useRef<(notes: string) => void>(() => {});

  const commitNotes = useCallback((notes: string) => {
    const current = garmentRef.current;
    const patch = patchFromNotes(current, notes);
    const sameNotes = (patch.notes ?? "") === styleNotes(current.notes);
    const sameSub = (patch.subtype ?? current.subtype) === current.subtype;
    const sameName = !patch.name || patch.name === current.name;
    const sameCat = !patch.category || patch.category === current.category;
    if (/untuck|\btucked\b|\btuck in\b/.test(notes.toLowerCase())) {
      patch.tuck = guessTuck({
        name: current.name,
        subtype: patch.subtype ?? current.subtype,
        notes,
      });
    }
    const offer = nameOfferFromNotes(current, notes);
    const unchanged = sameNotes && sameSub && sameName && sameCat && !patch.tuck;
    const plan = notesBlurPlan({
      fresh: isFreshPiece(current),
      canPrint,
      notes,
      unchanged,
      offer: offer !== null,
    });
    if (plan === "idle") {
      setNameOffer(null);
      return;
    }
    if (plan === "match") {
      setNameOffer(null);
      matchCoverRef.current(notes);
      return;
    }
    if (!unchanged) writeRef.current(patch);
    setNameOffer(offer);
  }, [canPrint]);

  const commitColor = useCallback((raw: string) => {
    const current = garmentRef.current;
    const next = raw.trim().toLowerCase();
    const named = next ? nameWithColor(current.name, next) : current.name;
    const patch: Partial<Garment> = {
      colors: next ? [next] : [],
    };
    if (named !== current.name) patch.name = named;
    if ((current.colors[0] ?? "") !== next || (patch.name && patch.name !== current.name)) {
      writeRef.current(patch);
    }
  }, []);

  const acceptNameOffer = () => {
    if (!nameOffer) return;
    const current = garmentRef.current;
    write({
      name: nameOffer.name,
      category: nameOffer.category,
      subtype: nameOffer.subtype,
      ...(current.needsCategory ? { needsCategory: false } : {}),
    });
    setNameOffer(null);
  };

  const updateCover = async (color: string) => {
    const current = garmentRef.current;
    const next = color.trim().toLowerCase() || current.colors[0] || "";
    if (!next) {
      setCoverError("Pick a color first.");
      return;
    }
    setRecoloring(true);
    setCoverError(null);
    setCoverNote(null);
    try {
      const image = await coverDataUrl(current.cutoutSrc || current.imageSrc);
      if (!image) throw new Error("Could not read the cover.");
      const res = await recolorCover({ data: { image, color: next } });
      if (!res.ok) throw new Error(res.error);
      const key = imageKey(current.id, "c");
      await putImage(key, dataUrlToBlob(res.image));
      void putThumb(current.id, res.image).catch(() => {});
      const named = nameWithColor(current.name, next);
      writeRef.current({
        cutoutSrc: key,
        colors: [next],
        ...(named !== current.name ? { name: named } : {}),
      });
      setView("print");
      setCoverNote("Cover updated — original photo unchanged.");
    } catch (e) {
      setCoverError(e instanceof Error ? e.message : "Could not recolor that cover.");
    } finally {
      setRecoloring(false);
    }
  };

  const matchCover = async (notes: string) => {
    const current = garmentRef.current;
    const patch = patchFromNotes(current, notes);
    writeRef.current(patch);
    if (!(patch.notes ?? "").trim()) {
      setCoverError("Describe the make first.");
      return;
    }
    setMatching(true);
    setCoverError(null);
    setCoverNote(null);
    try {
      const origKey = imageKey(garment.id, "o");
      const original =
        (await coverDataUrl(origKey)) || (await coverDataUrl(garment.imageSrc));
      if (!original) throw new Error("Could not read the original photo.");
      const prevCover = await coverDataUrl(garment.cutoutSrc || garment.imageSrc);
      const res = await describeCover({
        data: { image: original, notes: patch.notes ?? notes },
      });
      if (!res.ok) throw new Error(res.error);
      const gurkha = notesWantGurkha(patch.notes ?? notes);
      if (gurkha) {
        if (await stillLooksLikeDrawstring(original, res.image)) {
          throw new Error("Cover still looks like a drawstring — try again.");
        }
      } else {
        const stillOriginal = await coversSameSilhouette(original, res.image);
        const stillPrev = prevCover
          ? await coversSameSilhouette(prevCover, res.image)
          : false;
        if (stillOriginal || stillPrev) {
          throw new Error("Cover came back the same silhouette. Sharpen the make.");
        }
      }
      const key = imageKey(garment.id, "c");
      await putImage(key, dataUrlToBlob(res.image));
      await putThumb(garment.id, res.image);
      notifyImage(key);
      notifyImage(imageKey(garment.id, "t"));
      write({
        ...patch,
        cutoutSrc: key,
      });
      setCoverTick((n) => n + 1);
      setView("print");
      setCoverNote("Cover updated — original photo unchanged.");
    } catch (e) {
      setCoverError(e instanceof Error ? e.message : "Could not match that cover.");
    } finally {
      setMatching(false);
    }
  };
  matchCoverRef.current = matchCover;

  const profileOn = (() => {
    if (typeof window === "undefined") return false;
    try {
      return new URLSearchParams(window.location.search).get("profile") === "1";
    } catch {
      return false;
    }
  })();

  return (
    <div
      data-piece-detail
      className={cn("fixed inset-0 z-50", !md && "flex items-end")}
    >
      <button
        type="button"
        className={cn(
          "absolute inset-0",
          md ? "bg-ink/10" : "bg-ink/30",
        )}
        aria-label="Close"
        onClick={onClose}
      />
      <div className={sheetPanelClass(md, md ? "md:grid md:grid-cols-2" : undefined)}>
        <div>
          <PiecePhoto
            garment={garment}
            view={view}
            coverTick={coverTick}
            originalSrc={originalSrc}
          />
          <div className="flex border-t border-hairline">
            {(["print", "original"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={cn(
                  "micro flex-1 py-2",
                  view === v ? "bg-ink text-paper" : "text-ink-soft",
                )}
              >
                {v === "print" ? "Cover" : "Original"}
              </button>
            ))}
            {refPhoto && (
              <button
                type="button"
                onClick={() => setView("me")}
                className={cn(
                  "micro flex-1 py-2",
                  view === "me" ? "bg-ink text-paper" : "text-ink-soft",
                )}
              >
                On me
              </button>
            )}
          </div>
          {view !== "me" && cutoutCheckCaption(garment) ? (
            <p className="micro px-4 py-2 text-ink-soft border-t border-hairline">
              {cutoutCheckCaption(garment)}
            </p>
          ) : null}
          {(coverIsOriginal(garment) || hasCutout(garment)) &&
            view !== "me" &&
            maySearchOfficial(garment.id, garment.brand) && (
            <button
              type="button"
              disabled={finding || plating}
              onClick={() => {
                setFinding(true);
                setCoverError(null);
                void findRealPhoto(garment.id, { recolor: true })
                  .then(() => {
                    const next = useCloset.getState().garments.find((item) => item.id === garment.id);
                    if (next?.reprint) setCoverError(REPRINT_CAPTION);
                    else setCoverNote("Cover updated — original photo unchanged.");
                    setCoverTick((n) => n + 1);
                    setView("print");
                  })
                  .finally(() => setFinding(false));
              }}
              className="micro w-full py-2 text-ink border-t border-hairline hover:text-ink disabled:text-ink-soft"
            >
              {finding ? "Finding the real photo…" : "Find the real photo"}
            </button>
          )}
          {coverIsOriginal(garment) && view !== "me" && (
            <button
              type="button"
              disabled={plating || finding}
              onClick={() => {
                setPlating(true);
                setCoverError(null);
                void makePlate(garment.id, { recolor: true })
                  .then(() => {
                    const next = useCloset.getState().garments.find((item) => item.id === garment.id);
                    if (next?.reprint) setCoverError(REPRINT_CAPTION);
                    else setCoverNote("Cover updated — original photo unchanged.");
                    setCoverTick((n) => n + 1);
                    setView("print");
                  })
                  .finally(() => setPlating(false));
              }}
              className="micro w-full py-2 text-ink border-t border-hairline hover:text-ink disabled:text-ink-soft"
            >
              {plating ? "Making a plate…" : "Make a plate"}
            </button>
          )}
          {hasCutout(garment) && view !== "me" && (
            <button
              type="button"
              data-redo-cutout
              disabled={plating || finding}
              onClick={() => {
                setCoverError(null);
                setRedo(true);
              }}
              className="micro w-full py-2 text-ink border-t border-hairline hover:text-ink disabled:text-ink-soft"
            >
              Redo cut-out
            </button>
          )}
          {redo && (
            <OutlineJacket
              garment={garment}
              onClose={() => {
                setRedo(false);
                const next = useCloset.getState().garments.find((item) => item.id === garment.id);
                if (next?.reprint) setCoverError(REPRINT_CAPTION);
                else if (next && next.cutoutCheck?.at !== garment.cutoutCheck?.at) {
                  setCoverNote("Cover updated — original photo unchanged.");
                }
                setCoverTick((n) => n + 1);
                setView("print");
              }}
            />
          )}
          {!garment.demo && view !== "me" && (
            <CleanUpControl garment={garment} originalSrc={originalSrc} />
          )}

        </div>
        <div className="p-6 flex flex-col gap-4">
          {profileOn ? (
            <p data-profile-note className="text-xs text-ink-soft">
              Typing profile
            </p>
          ) : null}
          <NameField
            name={garment.name}
            garmentId={garment.id}
            autoFocus={garment.name === NEW_PIECE_NAME}
            onCommit={commitName}
          />
          <ShownBrandLine garment={garment} />
          <BrandConfirmChip garment={garment} />
          {!garment.demo && (
            <SnapLabelSource
              onFile={(file) => {
                void (async () => {
                  const src = await fitLensPhoto(await readAsImageSrc(file));
                  await snapLabelBrand(garment.id, src);
                })();
              }}
            />
          )}
          {saveMsg && (
            <p className={saveMsg === "Saved" ? "text-xs text-ink-soft" : "text-sm text-accent"} data-save-line>
              {saveMsg}
            </p>
          )}
          {garment.needsCategory && <p className="text-sm text-ink-soft">{NOT_NAMED_YET}</p>}
          {garment.demo && (
            <p className="text-sm text-ink-soft">
              Sample piece — not from your closet. Add a photo of the real thing to replace this look.
            </p>
          )}
          <TypeTiles
            category={garment.category}
            subtype={garment.subtype ?? ""}
            garmentId={garment.id}
            onCategory={onCategory}
            onSubtype={onSubtype}
            onSubtypeText={commitSubtype}
          />
          {garment.category === "other" && derivedCategory(garment) !== garment.category && (
            <button
              type="button"
              onClick={() => write(categoryWrite(derivedCategory(garment), garment.needsCategory))}
              className="min-h-11 self-start border border-hairline px-3 py-2 text-xs text-ink-soft"
            >
              Looks like: {derivedCategory(garment)} — tap to set
            </button>
          )}
          {FIT_CHIP_CATEGORIES.has(garment.category) && (
            <div data-fit-row>
              <p className="text-xs text-ink-soft">Fit</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {FIT_CHIPS.map(({ value, label }) => {
                  const on = shownFit(garment) === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      data-fit-value={value}
                      aria-pressed={on}
                      onClick={() =>
                        write({
                          fit: value,
                          fitSource: "manual",
                          ...(garment.category === "top" || garment.category === "outerwear"
                            ? { oversized: value === "oversized" }
                            : {}),
                        })
                      }
                      className={cn(
                        "min-h-11 border px-3 py-2 text-xs",
                        on ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {cutFieldsApply(garment.category) && (
            <div data-cut-row>
              {(
                [
                  ["cutLength", "Length"],
                  ["cutFit", "Cut"],
                  ["legCut", "Leg"],
                  ["knitWeight", "Knit"],
                ] as const
              ).map(([field, title]) => {
                const chips = cutChipOptions(garment.category, {
                  wardrobe,
                  subtype: garment.subtype,
                  name: garment.name,
                }).filter((c) => c.field === field);
                if (!chips.length) return null;
                return (
                  <div key={field} className="mt-2">
                    <p className="text-xs text-ink-soft">{title}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {chips.map(({ value, label }) => {
                        const on = garment[field] === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            data-cut-field={field}
                            data-cut-value={value}
                            aria-pressed={on}
                            onClick={() => write(stampCutManual({ [field]: value }))}
                            className={cn(
                              "min-h-11 border px-3 py-2 text-xs",
                              on ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                            )}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {!garment.demo && (
            <button
              type="button"
              data-reread-fit
              disabled={rereading}
              onClick={() => {
                setRereading(true);
                void rereadFitAndCut(garment.id).finally(() => setRereading(false));
              }}
              className="min-h-11 self-start border border-hairline px-3 py-2 text-xs text-ink-soft"
            >
              {rereading ? "Reading fit and cut…" : "Re-read fit & cut"}
            </button>
          )}
          <div>
            <p className="text-xs text-ink-soft">Material</p>
            <p className="mt-1 text-sm">{garment.material || "—"}</p>
          </div>
          <MakeField
            notes={garment.notes}
            garmentId={garment.id}
            nameOffer={nameOffer}
            canPrint={canPrint}
            matching={matching}
            onCommit={commitNotes}
            onMatch={(notes) => void matchCover(notes)}
            onAcceptOffer={acceptNameOffer}
          />
          <div>
              <dt className="micro text-ink-soft">Tuck</dt>
              <dd className="mt-1 space-y-2">
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ["in", "Tucked"],
                      ["out", "Untucked"],
                      ["either", "Either"],
                    ] as const
                  ).map(([id, label]) => {
                    const saved = garment.tuck === id;
                    const guess = garment.tuck == null && guessTuck(garment) === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => write({ tuck: id })}
                        className={cn(
                          "min-h-11 border px-3 py-2 text-xs",
                          saved
                            ? "border-ink bg-ink text-paper"
                            : guess
                              ? "border-ink text-ink"
                              : "border-hairline text-ink-soft",
                        )}
                      >
                        {label}
                        {guess ? " (guess)" : ""}
                      </button>
                    );
                  })}
                </div>
                <p className="text-sm text-ink-soft">
                  An oxford tucks in. A camp collar stays out.
                </p>
              </dd>
            </div>
            <div>
              <p className="text-xs text-ink-soft">Season</p>
              <dd className="mt-1 space-y-2">
                <div className="flex flex-wrap gap-1">
                  {SEASONS.map((s) => {
                    const on = seasonsOf(garment).includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          const cur = new Set(seasonsOf(garment));
                          if (cur.has(s.id)) cur.delete(s.id);
                          else cur.add(s.id);
                          write({ seasons: [...cur] });
                        }}
                        className={cn(
                          "min-h-11 border px-3 py-2 text-xs",
                          on
                            ? "border-ink bg-ink text-paper"
                            : "border-hairline text-ink-soft",
                        )}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </dd>
            </div>
            <ColorField
              color={shownColors(garment)[0] ?? ""}
              garmentId={garment.id}
              canPrint={canPrint}
              recoloring={recoloring}
              coverNote={coverNote}
              coverError={coverError}
              onCommit={commitColor}
              onUpdateCover={(color) => void updateCover(color)}
            />
            <div>
              <p className="text-xs text-ink-soft">Worn</p>
              <p className="mt-1 text-sm">
                {garment.wornOn.length} times
                {garment.wornOn.length === 0 ? " · never" : ` · last ${daysIdle(garment)}d ago`}
              </p>
            </div>
          <div>
            <label className="block">
              <span className="micro text-ink-soft">What you paid</span>
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="—"
                className="mt-1 h-10 w-32 border border-hairline bg-card px-3 text-sm"
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
                onBlur={commitPaid}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            </label>
            {cpw != null && (
              <p className="mt-1 text-sm text-ink-soft">
                {garment.wornOn.length === 0
                  ? `first wear ${money(garment.paid ?? 0)}`
                  : `cost per wear ${money(cpw)}`}
              </p>
            )}
          </div>
          <a
            href={findThisHref(garment.brand, shownField(garment.name, garment.name, false))}
            target="_blank"
            rel="noreferrer noopener"
            className="self-start text-xs text-ink-soft underline underline-offset-2"
          >
            Find this
          </a>
          {noOutfit && (
            <div data-outfit-note className="mt-4">
              <p className="text-sm text-ink-soft">{NO_OUTFIT_NOTE}</p>
              {(garment.needsCategory || isUnslottedLock(garment)) && (
                <p className="text-sm text-ink-soft">{PICK_CATEGORY_NUDGE}</p>
              )}
            </div>
          )}
          <div className="mt-auto flex flex-wrap gap-2 pt-4" data-sheet-actions>
            {onOutfit && (
              <Button
                onClick={() => {
                  if (!onOutfit()) setNoOutfit(true);
                }}
              >
                Outfit with this
              </Button>
            )}
            {onLooks && (looksCount ?? 0) > 0 && (
              <Button variant="ghost" onClick={onLooks}>
                {looksWithLabel(looksCount ?? 0)}
              </Button>
            )}
            <Button onClick={() => wearToday([garment.id])} disabled={worn}>
              {worn ? "Worn today" : "I wore this"}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
          <div className="pt-3" data-remove-piece>
            {confirmRemove ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-ink-soft">Remove this piece?</p>
                <Button
                  variant="danger"
                  onClick={() => {
                    const step = removeTap(true);
                    if (!step.remove) return;
                    removeGarment(garment.id);
                    onClose();
                  }}
                >
                  Remove
                </Button>
                <Button variant="ghost" onClick={() => setConfirmRemove(false)}>
                  Keep
                </Button>
              </div>
            ) : (
              <Button
                variant="danger"
                onClick={() => {
                  const step = removeTap(false);
                  if (step.confirm) setConfirmRemove(true);
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
