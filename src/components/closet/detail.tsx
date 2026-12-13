import { useEffect, useRef, useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { BodyPortal } from "@/components/closet/body-portal";
import { GarmentImg } from "@/components/closet/gimg";
import { OnMePanel } from "@/components/closet/on-me";
import { OutlineJacket } from "@/components/closet/outline";
import { Button } from "@/components/ui/button";
import { describeCover, readAiStatus, recolorCover } from "@/lib/ai";
import { findRealPhoto, makePlate } from "@/lib/plate-pass";
import { maySearchOfficial } from "@/lib/packshot";
import {
  coverIsOriginal,
  cutoutCheckCaption,
  hasCutout,
  needsReprintTile,
  REPRINT_CAPTION,
} from "@/lib/plate";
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
import { costPerWear, money } from "@/lib/look";
import { NOT_NAMED_YET, NO_OUTFIT_NOTE, PICK_CATEGORY_NUDGE } from "@/lib/dress";
import { looksWithLabel } from "@/lib/lookbook";
import { displayName } from "@/lib/piece-label";
import { PALETTE, nameWithColor } from "@/lib/color";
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
import { CATEGORIES, SEASONS, type Category, type Garment } from "@/lib/types";
import { seasonsOf } from "@/lib/season";
import { findThisHref } from "@/lib/scan";
import { FIT_CHIP_CATEGORIES, FIT_CHIPS, shownFit } from "@/lib/fit-tag";
import { oversizedOf } from "@/lib/stylist/oversized";
import { guessTuck } from "@/lib/tuck";
import { fetchCloudBlob } from "@/lib/cloud/blobs";
import { useCloset } from "@/lib/store";
import { bindClosetPiece } from "@/lib/stylist-page";
import { useImageSrc } from "@/lib/use-image";
import { cn, todayISO } from "@/lib/utils";

const COLOR_CHIPS = PALETTE;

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
  const [noOutfit, setNoOutfit] = useState(false);
  const wearToday = useCloset((s) => s.wearToday);
  const removeGarment = useCloset((s) => s.removeGarment);
  const updateGarment = useCloset((s) => s.updateGarment);
  const worn = garment.wornOn.includes(todayISO());
  const [paid, setPaid] = useState(
    garment.paid != null ? String(garment.paid) : "",
  );
  const refPhoto = useCloset((s) => s.refPhoto);
  const [view, setView] = useState<"print" | "original" | "me">("print");
  const [name, setName] = useState(garment.name);
  const [nameFocused, setNameFocused] = useState(false);
  const [subtype, setSubtype] = useState(garment.subtype ?? "");
  const [subtypeFocused, setSubtypeFocused] = useState(false);
  /* A capture marker ("camera", "held") is not a style: the field starts blank instead. */
  const [notes, setNotes] = useState(styleNotes(garment.notes));
  const [notesFocused, setNotesFocused] = useState(false);
  const [nameOffer, setNameOffer] = useState<NameOffer | null>(() =>
    nameOfferFromNotes(garment, styleNotes(garment.notes)),
  );
  /* The name's colour leads: "Navy trousers" shows navy even when the pixels said light blue. */
  const [color, setColor] = useState(shownColors(garment)[0] ?? "");
  const [colorFocused, setColorFocused] = useState(false);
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
    setName(garment.name);
    setNameFocused(false);
    setSubtype(garment.subtype ?? "");
    setSubtypeFocused(false);
    setNotes(styleNotes(garment.notes));
    setNotesFocused(false);
    setColor(shownColors(garment)[0] ?? "");
    setColorFocused(false);
    setNameOffer(nameOfferFromNotes(garment, styleNotes(garment.notes)));
    setConfirmRemove(false);
    setSaveMsg(null);
    waitingSave.current = false;
    setCoverNote(null);
    setCoverError(null);
    // Reset only when a different piece opens. Field updates while it stays open go through shownField.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const write = (patch: Partial<Garment>) => {
    updateGarment(garment.id, patch);
    noteSaved();
  };

  const shownName = shownField(garment.name, name, nameFocused);
  const shownSubtype = shownField(garment.subtype ?? "", subtype, subtypeFocused);
  const shownNotes = shownField(styleNotes(garment.notes), notes, notesFocused);
  const shownColor = shownField(shownColors(garment)[0] ?? "", color, colorFocused);

  const commitPaid = () => {
    const n = parseFloat(paid);
    const next = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
    if (next !== garment.paid) write({ paid: next });
    setPaid(next != null ? String(next) : "");
  };

  const commitName = () => {
    const next = name.trim();
    if (next && next !== garment.name) {
      /* A renamed colour ("Navy trousers") carries its colour tag along. */
      const colors = colorsForName(next, garment.colors);
      const sameColors = colors.length === garment.colors.length && colors.every((c, i) => c === garment.colors[i]);
      write({
        name: next,
        ...(sameColors ? {} : { colors }),
        ...(garment.needsCategory && next !== NEW_PIECE_NAME ? { needsCategory: false } : {}),
      });
      if (!sameColors) setColor(colors[0] ?? "");
    } else setName(garment.name);
  };

  const commitSubtype = () => {
    const next = subtype.trim();
    if (next !== (garment.subtype ?? "")) {
      write({
        subtype: next,
        ...(garment.needsCategory && garment.name.trim() !== NEW_PIECE_NAME ? { needsCategory: false } : {}),
      });
    }
  };

  const commitNotes = () => {
    const patch = patchFromNotes(garment, notes);
    if (patch.subtype != null) setSubtype(patch.subtype);
    if (patch.name) setName(patch.name);
    const sameNotes = (patch.notes ?? "") === styleNotes(garment.notes);
    const sameSub = (patch.subtype ?? garment.subtype) === garment.subtype;
    const sameName = !patch.name || patch.name === garment.name;
    const sameCat = !patch.category || patch.category === garment.category;
    if (/untuck|\btucked\b|\btuck in\b/.test(notes.toLowerCase())) {
      patch.tuck = guessTuck({
        name: garment.name,
        subtype: patch.subtype ?? garment.subtype,
        notes,
      });
    }
    const offer = nameOfferFromNotes(garment, notes);
    const unchanged = sameNotes && sameSub && sameName && sameCat && !patch.tuck;
    const plan = notesBlurPlan({
      fresh: isFreshPiece(garment),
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
      void matchCover();
      return;
    }
    if (!unchanged) write(patch);
    setNameOffer(offer);
  };

  const commitColor = (raw: string) => {
    const next = raw.trim().toLowerCase();
    setColor(next);
    const named = next ? nameWithColor(garment.name, next) : garment.name;
    const patch: Partial<Garment> = {
      colors: next ? [next] : [],
    };
    if (named !== garment.name) {
      patch.name = named;
      setName(named);
    }
    if (
      (garment.colors[0] ?? "") !== next ||
      (patch.name && patch.name !== garment.name)
    ) {
      write(patch);
    }
  };

  const acceptNameOffer = () => {
    if (!nameOffer) return;
    write({
      name: nameOffer.name,
      category: nameOffer.category,
      subtype: nameOffer.subtype,
      ...(garment.needsCategory ? { needsCategory: false } : {}),
    });
    setName(nameOffer.name);
    setSubtype(nameOffer.subtype);
    setNameFocused(false);
    setSubtypeFocused(false);
    setNameOffer(null);
  };

  const updateCover = async () => {
    const next = color.trim().toLowerCase() || garment.colors[0] || "";
    if (!next) {
      setCoverError("Pick a color first.");
      return;
    }
    setRecoloring(true);
    setCoverError(null);
    setCoverNote(null);
    try {
      const image = await coverDataUrl(garment.cutoutSrc || garment.imageSrc);
      if (!image) throw new Error("Could not read the cover.");
      const res = await recolorCover({ data: { image, color: next } });
      if (!res.ok) throw new Error(res.error);
      const key = imageKey(garment.id, "c");
      await putImage(key, dataUrlToBlob(res.image));
      void putThumb(garment.id, res.image).catch(() => {});
      const named = nameWithColor(garment.name, next);
      write({
        cutoutSrc: key,
        colors: [next],
        ...(named !== garment.name ? { name: named } : {}),
      });
      if (named !== garment.name) setName(named);
      setView("print");
      setCoverNote("Cover updated — original photo unchanged.");
    } catch (e) {
      setCoverError(e instanceof Error ? e.message : "Could not recolor that cover.");
    } finally {
      setRecoloring(false);
    }
  };

  const matchCover = async () => {
    const patch = patchFromNotes(garment, notes);
    if (patch.subtype != null) setSubtype(patch.subtype);
    if (patch.name) setName(patch.name);
    write(patch);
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
          {view === "me" ? (
            <OnMePanel pieces={[garment]} onUsePaper={() => setView("print")} />
          ) : (
            <div
              className="bg-paper-deep aspect-page"
              style={{ viewTransitionName: `piece-${garment.id}` }}
            >
              {view === "print" && needsReprintTile(garment) ? (
                <div className="flex h-full w-full flex-col items-center justify-center bg-paper-deep px-6 text-center">
                  <p className="font-editorial text-2xl tracking-tight">{displayName(garment)}</p>
                  <p className="micro mt-3 text-ink-soft">{REPRINT_CAPTION}</p>
                </div>
              ) : view === "print" ? (
                <GarmentImg
                  key={`cover-${garment.id}-${coverTick}`}
                  garment={garment}
                  thumb={false}
                  eager
                  separate
                  className="h-full w-full object-contain p-[8%]"
                />
              ) : originalSrc ? (
                <img
                  src={originalSrc}
                  alt={garment.name}
                  className="h-full w-full object-contain p-[8%]"
                />
              ) : (
                <div className="h-full w-full" aria-hidden />
              )}
            </div>
          )}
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

        </div>
        <div className="p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Category"
              data-category-select
              value={garment.category}
              onChange={(e) => write(categoryWrite(e.target.value as Category, garment.needsCategory))}
              className="micro border border-hairline bg-card px-2 py-1 text-ink-soft"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {garment.category === "other" && derivedCategory(garment) !== garment.category && (
              <button
                type="button"
                onClick={() => write(categoryWrite(derivedCategory(garment), garment.needsCategory))}
                className="micro border border-hairline px-2 py-1 text-ink-soft"
              >
                Looks like: {derivedCategory(garment)} — tap to set
              </button>
            )}
          </div>
          {garment.needsCategory && (
            <p className="text-sm text-ink-soft">{NOT_NAMED_YET}</p>
          )}
          <label className="block">
            <span className="micro text-ink-soft inline-flex items-center gap-1">
              <Pencil className="size-3" aria-hidden="true" />
              Name
            </span>
            <input
              value={shownName}
              onChange={(e) => setName(e.target.value)}
              onFocus={(e) => {
                setNameFocused(true);
                setName(garment.name);
                e.currentTarget.select();
              }}
              onBlur={() => {
                setNameFocused(false);
                commitName();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              autoFocus={garment.name === NEW_PIECE_NAME}
              aria-label="Name"
              className="mt-1 font-editorial text-3xl tracking-tight bg-transparent border border-hairline px-2 py-1 focus:border-hairline-strong focus:outline-none w-full"
            />
          </label>
          {saveMsg && (
            <p className={saveMsg === "Saved" ? "micro text-ink-soft" : "text-sm text-accent"} data-save-line>
              {saveMsg}
            </p>
          )}
          <a
            href={findThisHref(garment.brand, shownName)}
            target="_blank"
            rel="noreferrer noopener"
            className="micro self-start text-ink-soft underline underline-offset-2"
          >
            Find this
          </a>
          {garment.demo && (
            <p className="text-sm text-ink-soft">
              Sample piece — not from your closet. Add a photo of the real thing
              to replace this look.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="micro text-ink-soft">Subtype</dt>
              <dd>
                <input
                  value={shownSubtype}
                  onChange={(e) => setSubtype(e.target.value)}
                  onFocus={() => {
                    setSubtypeFocused(true);
                    setSubtype(garment.subtype ?? "");
                  }}
                  onBlur={() => {
                    setSubtypeFocused(false);
                    commitSubtype();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  aria-label="Subtype"
                  placeholder="gurkha"
                  className="mt-1 h-9 w-full border border-hairline bg-card px-2 text-sm"
                />
              </dd>
            </div>
            <div className="col-span-2">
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
                          "micro border px-2 py-1",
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
            {(garment.category === "top" || garment.category === "outerwear") && (
              <div className="col-span-2" data-oversized-row>
                <dt className="micro text-ink-soft">Oversized</dt>
                <dd className="mt-1">
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        [true, "On"],
                        [false, "Off"],
                      ] as const
                    ).map(([value, label]) => {
                      const on = oversizedOf(garment) === value;
                      return (
                        <button
                          key={label}
                          type="button"
                          data-oversized-value={value ? "on" : "off"}
                          aria-pressed={on}
                          onClick={() => write({ oversized: value })}
                          className={cn(
                            "micro min-h-11 min-w-11 border px-3 py-2",
                            on
                              ? "border-ink bg-ink text-paper"
                              : "border-hairline text-ink-soft",
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </dd>
              </div>
            )}
            <div className="col-span-2">
              <dt className="micro text-ink-soft">Season</dt>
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
                          "micro border px-2 py-1",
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
            <div>
              <dt className="micro text-ink-soft">Material</dt>
              <dd>{garment.material || "—"}</dd>
            </div>
            <div className="col-span-2">
              <dt className="micro text-ink-soft">Style / make</dt>
              <dd className="mt-1 space-y-2">
                <textarea
                  value={shownNotes}
                  onChange={(e) => setNotes(e.target.value)}
                  onFocus={() => {
                    setNotesFocused(true);
                    setNotes(styleNotes(garment.notes));
                  }}
                  onBlur={() => {
                    setNotesFocused(false);
                    commitNotes();
                  }}
                  rows={3}
                  aria-label="Style / make"
                  placeholder="Gurkha. Extended waistband, side buckle, no belt, not a drawstring."
                  className="w-full border border-hairline bg-card px-2 py-2 text-sm leading-relaxed"
                />
                {nameOffer && (
                  <button
                    type="button"
                    onClick={acceptNameOffer}
                    className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
                  >
                    Use as name?
                  </button>
                )}
                {canPrint && (
                  <button
                    type="button"
                    disabled={matching || recoloring}
                    onClick={() => void matchCover()}
                    className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40 inline-flex items-center gap-2"
                  >
                    {matching && <Loader2 className="size-3 animate-spin" />}
                    {matching ? "Matching…" : "Match cover to this"}
                  </button>
                )}
                <p className="text-sm text-ink-soft">
                  Cover follows the description. Original photo stays.
                </p>
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="micro text-ink-soft">Color</dt>
              <dd className="mt-1 space-y-2">
                <div className="flex flex-wrap gap-1">
                  {COLOR_CHIPS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => commitColor(c)}
                      className={cn(
                        "micro border px-2 py-1",
                        shownColor === c
                          ? "border-ink bg-ink text-paper"
                          : "border-hairline text-ink-soft",
                      )}
                    >
                      {c}
                    </button>
                  ))}
                </div>
                <input
                  value={shownColor}
                  onChange={(e) => setColor(e.target.value)}
                  onFocus={() => {
                    setColorFocused(true);
                    setColor(shownColors(garment)[0] ?? "");
                  }}
                  onBlur={() => {
                    setColorFocused(false);
                    commitColor(color);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  aria-label="Color"
                  placeholder="maroon"
                  className="h-9 w-40 border border-hairline bg-card px-2 text-sm"
                />
                {canPrint && (
                  <button
                    type="button"
                    disabled={recoloring}
                    onClick={() => void updateCover()}
                    className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong disabled:opacity-40 inline-flex items-center gap-2"
                  >
                    {recoloring && <Loader2 className="size-3 animate-spin" />}
                    {recoloring ? "Recoloring…" : "Update cover"}
                  </button>
                )}
                {coverNote && (
                  <p className="text-sm text-ink-soft">{coverNote}</p>
                )}
                {coverError && (
                  <p className="text-sm text-accent">{coverError}</p>
                )}
              </dd>
            </div>
            {FIT_CHIP_CATEGORIES.has(garment.category) && (
              <div className="col-span-2" data-fit-row>
                <dt className="micro text-ink-soft">Fit</dt>
                <dd className="mt-1">
                  <div className="flex flex-wrap gap-1">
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
                            "micro min-h-11 border px-3 py-2",
                            on ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </dd>
              </div>
            )}
            <div>
              <dt className="micro text-ink-soft">Worn</dt>
              <dd>
                {garment.wornOn.length} times
                {garment.wornOn.length === 0
                  ? " · never"
                  : ` · last ${daysIdle(garment)}d ago`}
              </dd>
            </div>
          </dl>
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
